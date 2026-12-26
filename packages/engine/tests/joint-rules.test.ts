import { expect,it } from 'vitest'
import {ACTION_MAP,createDefaultFormulaConfig,createDefaultMemberBuild,ENEMY_MAP,getHudStateAtTick,simulateTimeline,
  computeTeamStats,equipGear,getStandardSuitGear,REVELATION_MAP,reconcileThunder,thunderRage,legalResearchTerms,
  type RuntimeBuff,type RotationStep, type StatMap}from'../src'
import {createReleaseEquipmentEffects} from '../src/releaseEquipmentEffects'
import {publicOutfits,equivalentPieces}from'../src/jointOutfits'

const enemy={...ENEMY_MAP.get('dummy_zero_def')!,maxStun:100000}
const config={...createDefaultFormulaConfig(),captureActionDetails:true}
const member=(slot:number,id:string)=>({...createDefaultMemberBuild(slot,id),level:70,breakStage:6,enableTalents:false,motiveId:null,suitId:null,revelationId:null,gearIds:[]})
const cast=(actionId:string,startTick=0,slot=0):RotationStep=>({slot,startTick,actionId,id:actionId+'-'+startTick,timeBasis:'display'})
const tap='1003_10032010_SelfSkill',short='1003_10032011_short_SelfSkill',held='1003_10032011_SelfSkill'

it.each([[tap,8,3,0,13.5,0],[short,26,7,20.05,40.1,2],[held,32,18,20.05,40.1,8]] as const)('preserves cast vs impact of %s',(id,duration,hit,before,after,charges)=>{
 const team=[member(0,'1003'),member(1,'1001')]
 for(const potential of [0,2,4]){
   team[0].constellation=potential
   const r=simulateTimeline(team,[cast(id)],enemy,config,550)
   const e=r.events[0]
   expect(r.warnings).toEqual([])
   expect(e.durationTicks).toBe(duration)
   expect(e.directHits?.[0].tick).toBe(hit)
   for(const t of [0,hit-1,hit,hit+1]) expect(getHudStateAtTick(r,t)!.slotReactor[0]).toBeCloseTo(t<hit?before:after,8)
   expect((e.healthChanges??[]).filter(x=>x.kind==='cost').map(x=>x.tick)).toEqual(Array.from({length:charges},(_,i)=>2*i+2))
   if(charges){
    const span=r.buffSpans.filter(b=>b.id==='firtho_needle_team_atk').at(-1)!
    expect(span.endTick).toBe(charges*2+500)
    expect(span.summary).toContain(charges===2?'+3%':'+12%')
    expect(span.summary.includes('谐振暴击')).toBe(potential>=2)
    expect(e.healthChanges?.find(c=>c.kind==='heal')?.tick).toBe(id===short?9:32)
   }
 }
})
it('forbids start at the deadline, allows impact there and clips later packets',()=>{
 const team=[member(0,'1003')]
 for(const tick of [596,597,598,599,600,601]){
   const r=simulateTimeline(team,[cast(tap,tick)],enemy,config,0,false,{battleWindowTicks:600})
   expect(r.totalTicks).toBe(600)
   expect(r.warnings.length>0).toBe(tick>=600)
   expect(r.directDamage>0).toBe(tick<=597)
 }
})
it('uses a single live trigger for the 2-set ID and 9211, including a temporary crossing and healing',()=>{
 const b={...member(0,'1001'),revelationId:'72500021'}
 equipGear(b,getStandardSuitGear('2',4,5,70))
 const members=computeTeamStats([b],enemy).members
 const owner=members.get(0)!
 const effects=createReleaseEquipmentEffects([b],[],()=>{},members)
 const a=ACTION_MAP.get('1001_10011011_BasicAttack')!
 expect(REVELATION_MAP.get(b.revelationId)?.passiveBonuses).toEqual({atkPct:0.12})
 for(const sheet of [false,true]) for(const rate of [.4999,.5,.5001,.4999]){
  const stats={...owner.stats,hp:20000,ampRate:rate,ampMult:1+(sheet?.288:0)}
  reconcileThunder({...owner,suitThresholdMet:sheet},stats)
  expect(stats.ampMult).toBeCloseTo(rate>=.5?1.288:1,10)
  expect(thunderRage('2',rate)).toBe(rate>=.5)
  for(const ratio of [1,.9,.3,1]){
    const mod=effects.hitModifiers(b,a,0,stats,ratio,members)
    expect(mod.extraGeneralDmgPct).toBeCloseTo(rate>=.5?.12:Math.min(.12,(1-ratio)*.24),10)
  }
 }
 equipGear(b,[...getStandardSuitGear('2',3,5,70),getStandardSuitGear('1',4,5,70)[3]])
 const mix=computeTeamStats([b],enemy).members
 expect(mix.get(0)?.activeSuitId).toBeFalsy()
 expect(effects.hitModifiers(b,a,0,{...owner.stats,ampRate:.6},1,mix).extraGeneralDmgPct).toBe(0)
})
it('does not confuse a protection subset with the full note pool or add new slots',()=>{
 expect(legalResearchTerms([201]).has('ampRate')).toBe(false)
 expect(legalResearchTerms([301]).has('ampRate')).toBe(true)
 expect(legalResearchTerms([101]).has('critRate')).toBe(true)
 expect(legalResearchTerms([]).size).toBe(0)
})
function harness(id:string){
 const build={...member(0,'1001'),revelationId:id}
 const computed=computeTeamStats([build],enemy).members.get(0)!
 const buffs:RuntimeBuff[]=[]
 const effects=createReleaseEquipmentEffects([build],buffs,b=>{
   const last=buffs.find(t=>t.id===b.id&&t.endTick>b.startTick)
   if(last)last.endTick=b.startTick
   buffs.push(b)
 })
 const e=(tick:number,skillType:string,frontSlot=0,starter=true)=>({build,tick,frontSlot,computed,stats:computed.stats as StatMap,action:{...ACTION_MAP.get('1001_10011011_BasicAttack')!,skillType:skillType as 'SelfSkill',isComboStarter:starter,ultCost:120}})
 return {buffs,e,effects}
}
it('9091 starts on skill impact and refreshes for its holder only during an open off-field window',()=>{
 const {buffs,e,effects}=harness('72500009')
 effects.onHit(e(0,'BasicAttack',1),1)
 expect(buffs.length).toBe(0)
 effects.onHit(e(53,'SelfSkill'),1)
 expect(buffs[0]).toMatchObject({startTick:53,endTick:133,sourceSlot:0,targetSlot:0,effects:{critDmg:.576}})
 effects.onHit(e(65,'BasicAttack'),1)
 expect(buffs.length).toBe(1)
 effects.onHit(e(132,'BasicAttack',1),1)
 expect(buffs.at(-1)!.endTick).toBe(212)
 for(const tick of [212,213])effects.onHit(e(tick,'BasicAttack',1),1)
 expect(buffs.length).toBe(2)
})
it('9191 credits chain and every third cast, not every hit or follow-up, for five seconds',()=>{
 const {buffs,e,effects}=harness('72500019')
 effects.onCast(e(0,'ChainSkill'))
 effects.onCast(e(1,'SelfSkill',0,false))
 effects.onHit(e(2,'SelfSkill'),8)
 for(let i=0;i<6;i++)effects.onCast(e(4+i,'SelfSkill'))
 expect(buffs.filter(b=>b.id==='red_mask').map(b=>[b.startTick,b.stackCount])).toEqual([[6,1],[9,2]])
 effects.onCast(e(10,'Ultimate'))
 expect(buffs.at(-1)!.effects.ultDmg).toBeCloseTo(.15)
 expect(buffs.at(-1)!.endTick).toBe(60)
 effects.onCast(e(160,'Ultimate'))
 expect(buffs.at(-1)!.effects.ultDmg).toBeCloseTo(.1)
 effects.onCast(e(169,'Ultimate'))
 expect(buffs.at(-1)!.startTick).toBe(160)
})
it('retains each complete suit and stat-equivalent accessories without carrying a set',()=>{
 const b=member(0,'1001');equipGear(b,getStandardSuitGear('2',4,5,70))
 const groups=publicOutfits(b)
 expect(groups).toHaveLength(178)
 expect(groups.filter(g=>g.patch.suitId)).toHaveLength(16)
 expect(groups.reduce((n,g)=>n+g.count,0)).toBe(65536)
 const group=groups.find(g=>g.patch.gearIds?.join('/')==='71705011/71705012/71705013/71705064')!
 expect(equivalentPieces(group)[3].map(p=>p.id)).toContain('71705134')
 expect(group.patch.suitPieceCount).toBe(0)
})
