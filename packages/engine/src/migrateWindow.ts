import { ACTION_MAP, ACTIONS_BY_CHAR, ENEMY_MAP } from './catalog'
import { MORGANE_RETURN } from './morganeActions'
import { reviewRotation, type ReviewInput } from './rotationReview'
import { configForRotation } from './rotationModes'
import { getAllowedForegroundActionsFromTimeline } from './timeline'
import { alignCoaxialSwitches, appendVisualStep, buildVisualTimeline, calculationTickFromVisual, getDetachPointTicks, getEarliestVisualStart } from './timelineTiming'
import { describeWindow, type WindowPlan } from './windowMetrics'
import type { FormulaConfig, RotationStep } from './types'

export function checkWindow(input: ReviewInput, config: FormulaConfig, compactHud = false) {
  try {
    return reviewRotation(input,config,{compactHud})
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const i = /第 (\d+) 步/.exec(message)
    return {issue:{message,step:i?Number(i[1]):undefined},summary:null,timeline:undefined}
  }
}
export function qualifies(plan: WindowPlan, driver: number) {
  return plan.score.field[driver]===Math.max(...plan.score.field)&&plan.score.casts.every(Boolean)
}

/** A repair is a new proposal. The caller must preserve the original review and explicitly
 * compare the two. Never called by fixed-axis scoring, the editor or the share decoder. */
export function migrateWindow(input:ReviewInput, formula:FormulaConfig, driver:number, budget=36, mode:'tight'|'keep'='tight') {
  const config=configForRotation(formula,input.rotationSettings)
  const {team}=input,enemy=ENEMY_MAP.get(input.enemyId)!
  const cap=input.totalSeconds*10,first=team[0].slot
  let serial=0,calls=0,steps:RotationStep[]=[],plan:WindowPlan|undefined
  let prefix:RotationStep[]=[]
  const edits:string[]=[],retried=new Set<string>()
  let work=input.steps.map(s=>({...s,startTick:mode==='tight'?0:s.startTick}))
  for(const s of work) if(s.detachAtRelease&&getDetachPointTicks(ACTION_MAP.get(s.actionId),config,s)==null)delete s.detachAtRelease
  function generated(s:RotationStep,actionId:string):RotationStep{
    let id='repair-'+(++serial)
    while(input.steps.some(s=>s.id===id))id+='_'
    return {slot:s.slot,actionId,startTick:0,id,timeBasis:'display'}
  }
  function settle(){
    // Keep the original command order even if two neighboring casts share a tick.
    const layout=buildVisualTimeline([],config,first)
    let latest=0
    const next=work.map(s=>{
      latest=getEarliestVisualStart(layout,s.slot,Math.max(latest,s.startTick),true,ACTION_MAP.get(s.actionId))
      const v={...s,startTick:latest}
      appendVisualStep(layout,v,config)
      return v
    })
    return alignCoaxialSwitches(next,config,first).steps
  }
  while(work.length&&calls<budget){
    steps=settle()
    const r=checkWindow({...input,steps},config,true)
    calls++
    if(!r.issue&&r.timeline){
      plan={steps,score:describeWindow(r.timeline,first)}
      if(!qualifies(plan,driver))prefix=steps.slice(0,Math.floor(steps.length*0.55))
      break
    }
    const i=(r.issue?.step??0)-1
    if(i<0||!steps[i])break
    if(steps.length!==work.length)work=steps.map(s=>({...s,startTick:0}))
    const s=steps[i],reason=r.issue!.message
    const action=ACTION_MAP.get(s.actionId)
    prefix=steps.slice(0,i)
    if(reason.includes('固定战斗窗口内')||reason.includes('有动作未结算')){
      work.splice(i)
      edits.push('截止 '+(i+1));continue
    }
    const once=(tag:string)=>{const k=s.id+'/'+tag;if(retried.has(k))return false;retried.add(k);return true}
    const log=(op:string)=>edits.push((i+1)+' '+s.actionId+' '+op)
    const wait=reason.match(/剩\s*([\d.]+)\s*s/)
    if(wait&&+wait[1]<=2.5&&once('wait')){
      work[i].startTick=s.startTick+Math.max(1,Math.round(Number(wait[1])*10))
      log('等 '+wait[1]);continue
    }
    if(reason.includes('须先发动')&&once('insert')){
      const id=reason.includes('切回引爆')?MORGANE_RETURN:ACTIONS_BY_CHAR.get(team[s.slot].characterId!)?.find(a=>a.skillType==='ChainSkill'&&!a.combatUnavailableReason)?.id
      if(id&&id!==s.actionId){
        work.splice(i,0,generated(s,id));log('前插 '+id);continue
      }
    }
    if(reason.includes('挪到')&&once('move')){
      const t=reason.match(/([\d.]+) 秒/)
      if(t){work[i].startTick=Math.round(10*Number(t[1]));log('后移');continue}
    }
    if((reason.includes('不足')||reason.includes('需电能')||reason.includes('要求低于'))&&once('pause')&&
       /\d+\.\d/.test(reason)&&action?.skillType!=='ChainSkill'&&!action?.enforceCombo){
      work[i].startTick=s.startTick+2;log('等 0.2');continue
    }
    const needed=action?.skillType!=='Execution'&&!reason.includes('当前已在前台')&&
      !reason.includes('前置动作')&&action&&once('alternate')&&!s.id.startsWith('repair-')
    if(needed&&i>0&&calls<budget){
      const p=checkWindow({...input,steps:prefix},config)
      calls++
      if(p.timeline){
        const layout=buildVisualTimeline(prefix,config,first)
        const v=getEarliestVisualStart(layout,s.slot,steps[i-1].startTick,true,action)
        const tick=calculationTickFromVisual(v,layout.intervals)
        const allowed=tick>=cap?[]:getAllowedForegroundActionsFromTimeline(team,p.timeline,enemy,config,s.slot,tick,v)
          .filter(x=>x.allowed&&x.action.id!==s.actionId&&!x.action.requiresEnemyAttack&&!x.action.combatUnavailableReason&&
            !['Parry','Dodge'].includes(x.action.skillType))
        const rank=(a:typeof allowed[number])=>(a.action.skillType===action.skillType?40:0)+(a.isComboFollowUp?10:0)+
          (a.action.skillType==='Ultimate'?18:a.action.skillType==='SelfSkill'?10:0)+(a.action.hitCount?5:0)-a.durationTicks/20
        const best=allowed.sort((a,b)=>rank(b)-rank(a))[0]
        if(best){
          work[i]=generated(s,best.action.id);log('改 '+best.action.id);continue
        }
      }
    }
    log('删 '+reason);work.splice(i,1)
  }
  return {plan,prefix,edits,calls}
}