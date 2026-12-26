/** Public, synthetic probes for single-commit differentials. Works with archived upstream trees.
 * Never used as a frontend formula or as a source of ranking points. */
import * as engine from '@sp-lab/engine'
import { writeFileSync } from 'node:fs'
const api:Record<string,any>=engine
const {ACTION_MAP,ENEMY_MAP,createDefaultMemberBuild,simulateTimeline,createDefaultFormulaConfig,getHudStateAtTick}=api
const cfg={...createDefaultFormulaConfig(),captureActionDetails:true}
const control=ENEMY_MAP.get('standard_boss_80')
const def=ENEMY_MAP.get('dummy_zero_def')
const mk=(ids:string[])=>ids.map((id,i)=>({...createDefaultMemberBuild(i,id),level:70,breakStage:6,motiveId:null,gearIds:[],suitId:null,revelationId:null,catalystIds:[],enableTalents:false}))
const cast=(actionId:string,startTick=0,slot=0,display=true)=>({id:'s'+slot+'-'+actionId+'-'+startTick,slot,startTick,actionId,...(display?{timeBasis:'display'}:{})})
const out:Record<string,any>={}
function probe(id:string,t:any[],steps:any[],config:any=cfg,enemy=control,options:any={},end=610){
 if(!enemy){out[id]={missing:'target'};return}
 try{
  const missing=steps.find(s=>!ACTION_MAP.has(s.actionId))
  if(missing){out[id]={missing:missing.actionId,tick:missing.startTick};return}
  const v=simulateTimeline(t,steps,enemy,config,end,false,options)
  const points=Array.from(new Set([0,2,4,5,6,7,8,9,10,15,16,17,18,20,22,23,33,34,35,46,58,100,599,600,601]))
  const key=(a:any)=>a?.map((n:number)=>Math.round(n*1e5)/1e5)
  out[id]={total:v.totalDamage,bonus:v.resonanceDamage,direct:v.directDamage,charges:v.resonanceCount,
   enemy:[enemy.id,enemy.resonanceThreshold,enemy.targetCount,enemy.maxStun,enemy.maxHp],
   warnings:v.warnings.map((w:any)=>[w.tick,w.stepId,w.message]),
   events:v.events.map((e:any)=>({id:e.actionId,slot:e.slot,clock:[e.startTick,e.endTick],reactor:[e.reactorBefore,e.reactorAfter],ult:[e.ultBefore,e.ultAfter],
    damage:e.damage,resumed:e.resumedComboFrom,hits:e.directHits?.map((h:any)=>[h.tick,h.visualTick,h.damage]),res:e.resonanceBuildup?.hits.map((h:any)=>[h.visualTick,h.gain,h.after]),
    active:e.activeBuffs?.map((b:any)=>[b.id,b.stackCount]),cost:e.healthChanges?.map((b:any)=>[b.tick,b.kind,b.amount,b.targetSlot])})),
   buff:v.buffSpans.map((b:any)=>[b.id,b.sourceSlot,b.targetSlot,b.startTick,b.endTick,b.summary]),
   hud:points.map(tick=>{const p=getHudStateAtTick(v,tick);return [tick,key(p?.slotReactor),key(p?.slotResource),key(p?.slotSecondaryResource),key(p?.slotUltimate)]})}
 }catch(e){out[id]={issue:String(e).slice(0,180)}}
}
for(const [key,action]of Object.entries({short:'1003_10032011_short_SelfSkill',full:'1003_10032011_SelfSkill',tap:'1003_10032010_SelfSkill'})){
 probe('firtho-'+key,mk(['1003']),[cast(action)],cfg,{...def,maxStun:100000})
}
const firtho='1003_10032011_short_SelfSkill'
for(const n of [8,9,10]){
 const team=mk(['1003','1004'])
 const opening={...cfg,initialRotationResources:{'1003':{ultimate:100}}}
 probe('short-cancel-'+n,team,[{...cast(firtho),detachAtRelease:true},cast('1003_10033001_Ultimate',n),cast('1004_10042011_ChainSkill',n+5,1)],opening)
 probe('short-handoff-'+n,team,[cast(firtho),cast('1004_10041011_BasicAttack',n,1)],opening)
}
const rex=mk(['1001','1503'])
probe('rex-chain',rex,[cast('1503_15032101_ChainSkill',0,1,false)],{...cfg,initialRotationResources:{'1001':{reactor:100},'1503':{primary:0,secondary:0}}})
probe('rex-batons',mk(['1503']),['1503_15034011_SelfSkill','1503_15034012_BasicAttack','1503_15034013_BasicAttack','1503_15032002_ChargeAttack'].map((id,i)=>cast(id,[0,12,23,35][i],0,false)))
const pause={...cfg,initialRotationResources:{'1507':{primary:150},'1003':{ultimate:100}}}
probe('morgane',mk(['1507','1003']),[cast('1507_15074001_SelfSkill'),cast('1003_10033001_Ultimate',19,1),cast('1507_15071071_pain_ChargeAttack',33)],pause)
const normals=['15011011','15011021','15011031','15011041','15011051'].map((id,i)=>cast('1501_'+id+'_BasicAttack',i*20))
probe('ashley-normal',mk(['1501','1001']),[...normals,cast('1501_15014001_SelfSkill',91)],{...cfg,initialRotationResources:{'1501':{auxiliary:25}}})
const alf={...createDefaultMemberBuild(0,'1004'),motiveId:null,revelationId:null,gearIds:[],catalystIds:[],constellation:0,enableTalents:true,skillLevels:{basic:8,skill:10,ultimate:10,chain:4}}
const slide=['10042011_ChainSkill','10044001_flash_SelfSkill','10044001_SelfSkill','10044002_Ultimate'].map((id,i)=>cast('1004_'+id,[0,25,35,55][i],0,false))
for(const eid of ['brainstorm_6_upper','boss_clam_treasury_74001','thought_exp_max','standard_boss_80']){
 const enemy=ENEMY_MAP.get(eid)
 if(!enemy)out['alf-'+eid]={missing:eid}
 else probe('alf-'+eid,[alf],slide,{...cfg,initialReactorEnergy:100},enemy)
}
for(const [key,basic,revelationResearch]of [['natural-8',8,[]],['from-note',5,[{id:'allSkillLevels',level:3}]],['natural-5',5,[]]]as const){
 const b={...alf,skillLevels:{...alf.skillLevels,basic},revelationId:'72500018',revelationResearch}
 probe('execute-'+key,[b],[cast('1004_10045001_Execution',0,0,false)],cfg,control,{startInStun:true})
}
for(const tick of [7,65])probe('det-gap-'+tick,mk(['1001','1003']),[cast('1001_10011011_BasicAttack'),cast('1001_10011021_BasicAttack',tick)])
for(const n of [13,14,66]){
 const p=[cast('1001_10011011_BasicAttack'),cast('1001_10011021_BasicAttack',6)]
 const team=mk(['1001','1003'])
 for(const follow of ['1001_10011031_BasicAttack','1001_10011051_BasicAttack']){
   probe('detective-'+follow+'-'+n,team,[...p,cast(follow,n)])
   probe('return-'+follow+'-'+n,team,[...p,cast('1003_10031011_BasicAttack',8,1),cast(follow,n)])
 }
}
const first=cast('1003_10031011_BasicAttack',0,0,false),party=mk(['1003','1501'])
const end=simulateTimeline(party,[first],control,cfg).events[0].endTick
probe('timeout',party,[first,cast('1003_10031021_BasicAttack',end+1,0,false)])
const policies=api['getRevelationProtectionTerms']
out.protection=policies?Object.fromEntries([201,401].map(p=>[p,policies([p]).map((x:any)=>x.id)])):{missing:'protection data'}
writeFileSync(process.argv[2],JSON.stringify(out))
