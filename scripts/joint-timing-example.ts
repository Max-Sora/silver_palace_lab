/** Compare the same D21 input, then the same commands after retiming.
 * Invoke once per engine. The two engines and their public catalogs stay isolated. */
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import {readFileSync} from 'node:fs'
import {ACTION_MAP,createDefaultFormulaConfig,getEffectiveDurationTicks,reviewRotation} from '@sp-lab/engine'
import {archiveBooks} from '../apps/web/src/storage/legacyEquipment'
import {read,hash} from './joint-io'
const [base,changed,active]=process.argv.slice(2)
const spec=read('scripts/joint-inputs.json').sample[1]
assert.equal(Object.keys(archiveBooks).length,29)
function plan(root:string){
 const m=read(readFileSync(join(root,'axes.path'),'utf8').trim())
 const file=read(join(root,'axes',m.axisEngine,spec.block+'.gz'))
 assert.equal(file.version,m.version)
 const row=file.rows.find((r:any)=>r.id===spec.id)
 const p=row.plans.find((q:any)=>q.row.route==='regular')
 assert.equal(p.file.input.steps.length,54)
 return p
}
const src=plan(base),next=plan(changed)
const cfg=createDefaultFormulaConfig()
const held='1001_10014001_SelfSkill'
const act=ACTION_MAP.get(held)!
assert.deepEqual(src.file.input.team,next.file.input.team)
assert.deepEqual(src.file.input.rotationSettings,next.file.input.rotationSettings)
assert.equal(src.file.input.enemyId,next.file.input.enemyId)
const shifted=[]
for(const [i,s]of src.file.input.steps.entries()){
 const alt=next.file.input.steps[i]
 assert.deepEqual({...alt,startTick:s.startTick},s)
 if(alt.startTick!==s.startTick)shifted.push({step:i+1,id:s.actionId,at:s.startTick,revised:alt.startTick})
}
function score(p:any){
 const v=reviewRotation(p.file.input,cfg)
 if(!v.summary)return {error:v.issue}
 const events=v.timeline.events.filter(e=>e.actionId===held)
 return {damage:v.summary.totalDamage,inputs:hash(JSON.stringify(p.file.input.steps)),events:events.map(e=>({
  start:e.startTick,end:e.endTick,damage:e.damage,hits:e.directHits?.map(h=>h.tick),
 }))}
}
const original=score(src)
assert.equal(original.damage,src.row.damage)
const rebuilt=active==='next'?score(next):undefined
if(rebuilt)assert.equal(rebuilt.damage,next.row.damage)
console.log(JSON.stringify({id:spec.id,action:held,duration:getEffectiveDurationTicks(act,cfg),original,rebuilt,shifted}))
