import {join}from'node:path'
import {existsSync}from'node:fs'
import {createDefaultFormulaConfig,describeWindow,ENEMY_MAP,byDamage,byEase,searchBattleWindow,inputKey,type WindowPlan,type RotationStep,type ReviewInput}from'@sp-lab/engine'
import {canonical,keyMaterial}from'../apps/web/src/storage/teamReview'
import {checkWindow,migrateWindow,qualifies}from'../packages/engine/src/migrateWindow'
import {catalog,read,save,sourceBlock,hash,bake}from'./joint-io'

const [root,base,manifestPath,...range]=process.argv.slice(2)
const m=read(manifestPath)
if(catalog!==m.catalog||hashFile()!==m.axisEngine)throw Error('wrong axis build')
import {readFileSync}from'node:fs'
function hashFile(){return hash(readFileSync(process.argv[1]))}
const cfg=createDefaultFormulaConfig(),seed=m.seed
const summary=(r:ReturnType<typeof searchBattleWindow>)=>({calls:r.calls,legal:r.legal,eligible:r.eligible,damage:r.best?.score.totalDamage,dps:r.best?.score.dps,error:r.error})
function solve(item:any,group:number,opening:0|100){
 const p=item.plans[0],input:ReviewInput=p.file.input,driver:number=p.file.driver
 const real=group<68,quota=real?m.offline:m.reference
 const q={team:input.team,enemy:ENEMY_MAP.get(input.enemyId)!,config:cfg,battleTicks:600,startResources:input.rotationSettings.startResources,driverSlot:driver,budget:quota,seed,requireAll:true}
 const options=new Map<string,WindowPlan&{method:string}>(),starts:RotationStep[][]=[]
 function offer(plan:WindowPlan|undefined,method:string,start=false){
  if(!plan||!qualifies(plan,driver))return
  const k=inputKey(plan.steps)
  if(options.has(k))return
  options.set(k,{...plan,method})
  if(start)starts.push(plan.steps)
 }
 const exact=[],repairs=[]
 let attempts=0
 for(const v of item.plans){
   const f=v.file
   if(f.rules!==m.oldRules||hash(keyMaterial(f.rules,driver,f.input))!==f.key||f.key!==v.row.key||
     canonical(f.input.team)!==canonical(input.team)||f.input.enemyId!==input.enemyId||
     canonical(f.input.rotationSettings)!==canonical(input.rotationSettings))throw Error('old score identity '+item.id)
   const r=checkWindow(f.input,cfg,true)
   const plan=r.summary&&{steps:f.input.steps,score:describeWindow(r.timeline)}
   exact.push({old:v.row.damage,damage:r.summary?.totalDamage,issue:r.issue,eligible:plan?qualifies(plan,driver):false,key:f.key})
   if(plan)offer(plan,'原时点重放',true)
 }
 const first=input.steps
 const firtho=first.some(st=>st.actionId.startsWith('1003_10032'))
 const proposals:RotationStep[][]=item.plans.map((p:any)=>p.file.input.steps)
 if(firtho&&real){
   for(const actionId of ['1003_10032011_short_SelfSkill','1003_10032011_SelfSkill']){
     const alt=first.map(s=>s.actionId.startsWith('1003_10032')?{...s,actionId}:s)
     if(!proposals.some(p=>inputKey(p)===inputKey(alt)))proposals.push(alt)
   }
 }
 let prefix:RotationStep[]=[]
 for(const [j,steps]of proposals.entries()){
   if(attempts>=m.repairBudget)break
   const repaired=migrateWindow({...input,steps},cfg,driver,Math.min(m.repairBudget-attempts,real?48:24))
   attempts+=repaired.calls
   const ok=!!repaired.plan&&qualifies(repaired.plan,driver)
   const label=j<item.plans.length?'重建衔接':steps.some(s=>s.actionId.includes('_short_'))?'法索短蓄重建':'法索满蓄重建'
   repairs.push({method:label,calls:repaired.calls,edits:repaired.edits.length,damage:ok?repaired.plan!.score.totalDamage:undefined})
   offer(repaired.plan,label,true)
   if(!ok&&repaired.prefix.length>prefix.length)prefix=repaired.prefix
 }
 if(!starts.length&&prefix.length)starts.push(prefix.slice(0,Math.max(1,Math.floor(prefix.length*.85))))
 const cold=searchBattleWindow(q)
 for(const a of [...cold.top,cold.regular])offer(a,'独立搜索')
 const warm=searchBattleWindow({...q,warmStarts:starts,
  ...(!starts.length||!options.size?{actionHints:first}:{} )})
 for(const a of [...warm.top,warm.regular])offer(a,'续排搜索')
 let fallback
 if(!options.size){
   // Diagnose only. Never rank an incomplete run or a score obtained by discarding the driver condition.
   fallback=searchBattleWindow({...q,budget:quota*3,actionHints:first,seed:seed+1})
   for(const a of [...fallback.top,fallback.regular])offer(a,'保底修复')
 }
 if(!options.size)throw Error('no eligible axis '+group+' '+item.id)
 if(cold.calls!==quota||warm.calls!==quota)throw Error('incomplete search '+item.id+' '+cold.calls+' '+warm.calls)
 const sorted=[...options.values()].sort(byDamage),best=sorted[0]
 const normal=best.score.overlap?sorted.filter(t=>t.score.totalDamage>=best.score.totalDamage*.99).sort(byEase)[0]:best
 const picks=normal.score.totalDamage===best.score.totalDamage?[normal]:[normal,best]
 const plans=picks.map((p,k)=>bake({...input,steps:p.steps},driver,opening,k?'advanced':'regular',p.method,m.rules,
     real?'三副属性 · 原装重算':'研究 · 原生对照',p.score.totalDamage))
 return {id:item.id,plans,exact,repairs,cold:summary(cold),warm:summary(warm),calls:cold.calls+warm.calls,budget:quota,
    ...(fallback&&{fallback:summary(fallback)})}
}
const start=Date.now()
for(const idx of range){
 const task=m.blocks[+idx],dst=join(root,'axes',m.axisEngine,task.key+'.gz')
 if(existsSync(dst)){
  const cache=read(dst)
  if(cache.version!==m.version||cache.key!==task.key)throw Error('stale '+idx)
  continue
 }
 const old=sourceBlock(base,task.key,m.oldVersion)
 const rows=[]
 const t=Date.now()
 for(const r of old.rows)rows.push(solve(r,task.group,task.opening))
 const ms=Date.now()-t
 save(dst,{key:task.key,version:m.version,ms,rows})
 console.log(idx,task.group,ms,rows.length,Date.now()-start,rows.filter(j=>j.fallback).length)
}