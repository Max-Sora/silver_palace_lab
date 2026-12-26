/** Apply the same final equipment checks to every saved column of the fair
 * warm/cold replay grid. Inputs are immutable. No operation edits an axis. */
import {createDefaultFormulaConfig,type ReviewInput}from '@sp-lab/engine'
import { finishGear } from '../apps/web/src/storage/finishGear'
import {read,hash,catalog,save} from './joint-io'
import {readFileSync,existsSync}from'node:fs'
import {join}from'node:path'
import assert from'node:assert/strict'
const [source,destination,job,...tasks]=process.argv.slice(2)
const manifest=(root:string)=>read(readFileSync(join(root,job+'.path'),'utf8').trim())
const raw=manifest(source),m=manifest(destination)
const code=hash(readFileSync(process.argv[1]))
assert(job==='gear'||job==='extra')
assert.equal(raw.version,m.primary)
assert.equal(m[job+'Engine'],code)
assert.equal(m.catalog,catalog);assert.equal(raw.catalog,catalog)
assert.equal(raw.axisVersion,m.axisVersion)
const config=createDefaultFormulaConfig()
for(const n of tasks){
 const start=Date.now(),b=raw.blocks[+n],k=b.key
 const path=join(destination,job,code,k+'.gz')
 const axes=join(source,'axes',raw.axisEngine,k+'.gz')
 const first=join(source,job,raw[job+'Engine'],k+'.gz')
 const origin=hash(readFileSync(first)),originAxis=hash(readFileSync(axes))
 if(existsSync(path)){
   const v=read(path)
   assert.equal(v.version,m.version)
   assert.equal(v.finish.origin,origin)
   assert.equal(v.finish.originAxis,originAxis)
   continue
 }
 const base=read(axes),result=read(first)
 assert.equal(base.version,m.axisVersion);assert.equal(result.version,m.primary)
 assert.equal(base.key,k);assert.equal(result.key,k)
 const map=new Map<string,any>(base.rows.map((r:any)=>[r.id,r.plans]))
 assert.equal(map.size,24)
 const stats={origin,originAxis,checks:0,valid:0,fixed:0,paired:0,edited:0,fixedGain:0,pairedGain:0,plans:0,ms:0}
 for(const row of result.rows){
   const inputPlans=map.get(row.id)
   assert.equal(inputPlans.length,row.plans.length)
   for(const [i,plan]of row.plans.entries()){
     const {driver,input,key}=inputPlans[i].file as {driver:number,input:ReviewInput,key:string}
     assert.equal(plan.key,key)
     assert.equal(input.enemyId,'standard_boss_80')
     const finalized=finishGear({input,config,slot:driver,driverSlot:driver,scope:'theory'},plan)
     const f=finalized.finish!,current=finalized.paired.runs[finalized.pick]
     const fixed=finalized.team.score.damage-f.fixedBefore
     const paired=current.grid[current.selected].score!.damage-f.bestBefore
     assert(fixed>=0 && paired>=0)
     stats.checks+=f.checks; stats.valid+=f.valid;stats.plans++
     stats.fixed+=Number(fixed>0);stats.paired+=Number(paired>0)
     stats.edited+=Number(f.reason.some(Boolean))
     stats.fixedGain+=fixed;stats.pairedGain+=paired
   }
 }
 stats.ms=Date.now()-start
 result.finish=stats
 result.version=m.version
 save(path,result)
 console.log(job,n,stats.ms,stats.plans,stats.checks,stats.fixed,stats.paired)
}
