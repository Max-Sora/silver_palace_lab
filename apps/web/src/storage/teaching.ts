import {ACTION_MAP,getDetachPointTicks, type TimelineResult, type TimelineEventResult,
 type FormulaConfig, type RotationStep} from '@sp-lab/engine'

export const clock=(n:number)=>(n/10).toFixed(1)+'s'
export const visual=(e:TimelineEventResult)=>e.visualStartTick??e.startTick

export function skillBuckets(t:TimelineResult,slot?:number){
 const labels:Record<string,string>={BasicAttack:'普攻',SelfSkill:'技能',ChargeAttack:'蓄力',Ultimate:'绝技',
  ChainSkill:'奇袭',Execution:'处决',AssistantAttack:'协同',Dodge:'闪避',Parry:'化解'}
 const result=new Map<string,number>()
 const add=(key:string,n:number)=>result.set(key,(result.get(key)??0)+n)
 for(const e of t.events){
  const name=labels[e.skillType]??'其他直伤'
  if(!e.directHits){
   if(slot===undefined||e.slot===slot)add(name,e.breakdown.expectedDamage)
  }else for(const h of e.directHits){
   const owner=h.sourceSlot??e.slot
   if(slot===undefined||owner===slot)add(owner===e.slot?name:'协同',h.damage)
  }
 }
 for(const r of t.resonances)if(slot===undefined||r.slot===slot)add('谐振',r.damage)
 return [...result].filter(([,n])=>n>0).map(([label,damage])=>({label,damage})).sort((a,b)=>b.damage-a.damage)
}

export function stepInfo(t:TimelineResult,steps:RotationStep[],config:FormulaConfig,i:number){
 const e=t.events[i]
 if(!e)return
 const action=ACTION_MAP.get(e.actionId)
 const step=steps.find(s=>s.id===e.stepId)
 const start=visual(e)
 const next=t.events[i+1]
 const firstHit=e.directHits?.find(h=>(h.sourceSlot??e.slot)===e.slot)
 const detach=action&&step?getDetachPointTicks(action,config,step):undefined
 const name=action?.inputKey??e.shortName
 const charge=action?.chargeTicks
 const paused=t.timeStopIntervals?.some(v=>v.stepId===e.stepId)
 const when=next?visual(next)-start:undefined
 const keys=charge?name+'，按住 '+clock(charge)+' 后松开':name
 const trigger=charge?e.startTick+charge:e.startTick
 const actual=t.buffSpans.filter(s=>s.sourceSlot===e.slot&&s.startTick>=e.startTick&&s.startTick<=Math.max(e.endTick,trigger))
 const needles=e.characterId==='1003'&&e.skillType==='SelfSkill'?actual.filter(s=>s.name.includes('针剂')).at(-1):undefined
 // Distinguish a legal simulated handoff from a theoretical cancel or a raw detached hit.
 return {e,start,next,keys,when,detach,paused,charge,first:firstHit?.visualTick,actual,needles,
   label:e.actionName===name?name:e.actionName+' · '+name,
   release:charge?e.startTick+charge:undefined,natural:action?.durationTicks,
   sameFrame:next&&visual(next)===start,
   early:next&&visual(next)<(e.visualEndTick??start+e.durationTicks),
   active:t.buffSpans.filter(s=>s.startTick<=e.startTick&&e.startTick<s.endTick&&(s.targetSlot==='team'||s.targetSlot===e.slot)),
   resonance:t.resonances.filter(r=>r.stepId===e.stepId)}
}

export function unionTicks(ranges:Array<{startTick:number;endTick:number}>,limit:number){
 const ordered=ranges.slice().sort((a,b)=>a.startTick-b.startTick)
 let total=0,last=0
 for(const s of ordered){
   const stop=Math.min(limit,s.endTick)
   total+=Math.max(0,stop-Math.max(last,s.startTick));last=Math.max(last,stop)
 }
 return total
}
