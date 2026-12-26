// Can be bundled against both exact sources. Never loads local player data.
import {createDefaultMemberBuild,createDefaultFormulaConfig, ENEMY_MAP, ACTION_MAP,simulateTimeline,getDetachPointTicks,getHudStateAtTick} from '@sp-lab/engine'
import {writeFileSync} from 'node:fs'
const member=(slot:number,id:string)=>({...createDefaultMemberBuild(slot,id),level:70,breakStage:6,enableTalents:false,motiveId:null,suitId:null,revelationId:null,gearIds:[]})
const team=['1507','1011','1003','1004'].map((id,i)=>member(i,id))
const config={...createDefaultFormulaConfig(),captureActionDetails:true}
const enemy={...ENEMY_MAP.get('dummy_zero_def')!,maxStun:100_000}
const cast=(slot:number,startTick:number,actionId:string)=>({id:'s'+slot,slot,startTick,actionId,timeBasis:'display' as const})
const e1=cast(0,0,'1507_15074001_SelfSkill'),e2=cast(1,5,'1011_10114001_SelfSkill')
const rows:any[]=[]
for(const id of ['1003_10032010_SelfSkill','1003_10032011_short_SelfSkill','1003_10032011_SelfSkill']){
 const a=ACTION_MAP.get(id)
 if(!a)continue
 for(const [overlap,prefix] of [[],[e1],[e1,e2]].entries())for(const potential of [0,2,4]){
  const start=prefix.length?10:0
  const step=cast(2,start,id)
  const r=simulateTimeline(team.map(b=>b.slot===2?{...b,constellation:potential}:b),[...prefix,step],enemy,config,610)
  const c=r.events.at(-1)!
  const at=(t:number)=>getHudStateAtTick(r,start+t)?.slotReactor[2]
  const hit=c.directHits?.[0]?.tick!-start
  const row={id,overlap,potential,warnings:r.warnings,duration:c.durationTicks,detach:getDetachPointTicks(a,config,step),hit,reactor:[at(0),at(hit-1),at(hit),at(hit+1)],cost:c.healthChanges?.filter(x=>x.kind==='cost').map(x=>x.tick-start),heal:c.healthChanges?.filter(x=>x.kind==='heal'&&x.targetSlot===2).map(x=>x.tick-start),buffs:r.buffSpans.filter(x=>x.id==='firtho_needle_team_atk').map(x=>[x.startTick-start,x.endTick-start,x.summary]),direct:c.directHits}
  rows.push(row)
  if(!overlap&&!potential)console.log(row.id,'duration',row.duration,'detach',row.detach,'hit',hit,'reactor',row.reactor, 'costs',row.cost?.length,'warnings',row.warnings.length)
 }
}
writeFileSync(process.argv[2],JSON.stringify(rows))
