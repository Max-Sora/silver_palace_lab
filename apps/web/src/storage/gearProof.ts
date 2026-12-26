import { REVELATION_MAP, computeTeamStats, ENEMY_MAP, reviewRotation, gearIssue, choiceFrom, withGear,
 type FormulaConfig, type ReviewInput, type TimelineResult, type Patch } from '@sp-lab/engine'
import { decimal, signed } from './gearDisplay'

export function panelStats(input:ReviewInput,slot:number){
 return computeTeamStats(input.team,ENEMY_MAP.get(input.enemyId)!).members.get(slot)
}
/** Test the one equipped copy. A second wearer of the same book keeps its passive.
 * Run synchronously and never modify the shared book object or a persisted loadout. */
export function isolateBook(input:ReviewInput,config:FormulaConfig,slot:number,t:TimelineResult){
 const member=input.team[slot],b=REVELATION_MAP.get(member.revelationId??'')
 if(!b)return
 const alias='__passive_check_'+b.id+'_'+slot
 if(REVELATION_MAP.has(alias))return
 const clone={...b,id:alias,affixId:0,passiveBonuses:{}}
 REVELATION_MAP.set(alias,clone)
 try {
  const x={...input,team:input.team.map(m=>m.slot===slot?{...m,revelationId:alias}:m)}
  const r=reviewRotation(x,config,{compactHud:true})
  const match=b.affixId===9131?'flattery_and_sincerity':b.affixId===9091?'pessimism':''
  const spans=t.buffSpans.filter(v=>v.sourceSlot===slot&&(match?v.id===match:v.name===b.name))
  const first=spans[0]?.startTick
  const ticks=new Set<number>()
  for(const s of spans)for(let i=s.startTick;i<Math.min(s.endTick,t.totalTicks);i++)ticks.add(i)
  const damage=r.summary?t.totalDamage-r.summary.totalDamage:undefined
  const hits=t.events.flatMap(x=>(x.directHits??[]).filter(h=>(h.sourceSlot??x.slot)===slot&&ticks.has(h.tick)&&h.damage>0))
  const title=damage===undefined?'关闭效果后断轴':damage!==0?'本轴被动 '+signed(damage/input.totalSeconds)+' DPS':
     match&&!spans.length?'本轴未触发'+(b.affixId===9131?'燃烧增益':'悲观'):
     match?'已触发，本轴没有有效增伤':'本轴未测出净变化'
  const why=damage===0&&b.affixId===9131?'燃烧增伤为 0，保留主副属性和附记。':
    damage===0&&!match&&!spans.length?'未记录独立触发，常驻效果、条件未满足或机制未建模均可能。':''
  return {title,why,first,spans,damage,hits:hits.length,ticks:ticks.size,
    without:r.summary?.totalDamage,issue:r.issue?.message,desc:r.summary?'仅关本角色被动，同轴团队 '+decimal(r.summary.totalDamage/input.totalSeconds)+' DPS。':''}
 }finally{REVELATION_MAP.delete(alias)}
}
export function patchInput(input:ReviewInput,slot:number,patch:Patch,config:FormulaConfig) {
 const c=choiceFrom(patch)
 const issue=gearIssue({input,slot,config,scope:'theory'},c)
 if(issue)throw Error(issue)
 return {...input,team:withGear(input.team,slot,c)}
}
export function traceDelta(base:TimelineResult,next:TimelineResult){
 const changes=base.events.flatMap((e,i)=>{
   const other=next.events[i]
   if(!other)return []
   const d=other.breakdown.expectedDamage-e.breakdown.expectedDamage
   const r=(t:TimelineResult,id:string)=>t.resonances.filter(x=>x.stepId===id).reduce((n,x)=>n+x.damage,0)
   const rd=r(next,other.stepId)-r(base,e.stepId)
   return [{i,e,other,d,rd,net:d+rd}]
 })
 const first=changes.find(x=>x.d||x.rd||x.e.actionId!==x.other.actionId||x.e.startTick!==x.other.startTick||
  x.e.reactorBefore!==x.other.reactorBefore||x.e.ultBefore!==x.other.ultBefore)
 return {changes,first}
}
