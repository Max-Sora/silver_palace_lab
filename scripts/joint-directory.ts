/** Rebuild the public example directory from a previously approved public package only.
 * Never publish a user box, saved private team or an unreviewed incoming submission.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createDefaultFormulaConfig, describeWindow, ENEMY_MAP, searchBattleWindow, type ReviewInput, type WindowPlan } from '@sp-lab/engine'
import { keyMaterial, inspectPlan, type TeamFile, type PublicTeam } from '../apps/web/src/storage/teamReview'
import { checkWindow, migrateWindow, qualifies } from '../packages/engine/src/migrateWindow'
import { hash, read, atomic, catalog } from './joint-io'

const [root, base, mf, reviewedRules] = process.argv.slice(2)
const m=read(mf), idx=read(join(base,'index.json')), dest=join(root,'release',m.rules,'presets')
const receipts=join(root,'receipts',m.rules), cache=join(receipts,'directory-'+hash(readFileSync(process.argv[1])).slice(0,12))
const cfg=createDefaultFormulaConfig()
assert.equal(m.rules,reviewedRules)
assert.equal(idx.rules,m.oldRules)
assert.equal(idx.board.version,m.oldVersion)
assert.equal(m.catalog,catalog)
const sources=idx.entries as Array<{id:string;kind:string;archive?:string;group:string;form:string;row:PublicTeam;note:string}>
const mapped=new Map<string,any>()
const changes:any[]=[], entries:any[]=[]
function migrate(f:TeamFile){
 const {input,driver}=f
 const tested=checkWindow(input,cfg,true)
 const legal=tested.summary && {steps:input.steps,score:describeWindow(tested.timeline)}
 if(legal&&qualifies(legal,driver))return {phase:'原时点通过',steps:input.steps,overlap:legal.score.overlap}
 const first=tested.issue??{message:'主控站场或全员出手约束改变'}
 const valid:WindowPlan[]=[]
 const repaired=migrateWindow(input,cfg,driver,48,'keep')
 if(repaired.plan&&qualifies(repaired.plan,driver)){
   return {phase:'时点与输入修复',first,steps:repaired.plan.steps,overlap:repaired.plan.score.overlap,edits:repaired.edits}
 }
 const tight=migrateWindow(input,cfg,driver,48)
 if(tight.plan&&qualifies(tight.plan,driver)){
   return {phase:'重新衔接',first,steps:tight.plan.steps,overlap:tight.plan.score.overlap,edits:tight.edits}
 }
 const q={team:input.team,driverSlot:driver,config:cfg,battleTicks:input.rotationSettings.battleWindowTicks!,
   startResources:input.rotationSettings.startResources,enemy:ENEMY_MAP.get(input.enemyId)!,requireAll:true,seed:m.seed,budget:m.reference}
 for (const [attempt,opts] of [{actionHints:input.steps},{seed:m.seed+1,budget:m.reference*3}].entries()){
   const result=searchBattleWindow({...q,...opts})
   if(result.best&&qualifies(result.best,driver))valid.push(result.best)
   if(valid.length)return {phase:'同队重搜',first,steps:valid[0].steps,overlap:valid[0].score.overlap,attempt}
 }
 throw Error('unresolved preset '+f.key+': '+first.message)
}
for(const e of sources){
 if(e.archive){
   const raw=readFileSync(join(base,'original',e.archive+'.json'))
   assert.equal(hash(raw),e.archive)
   atomic(join(dest,'original',e.archive+'.json'),raw)
 }
 assert.equal(e.kind,'fixed')
 const key=e.row.key
 const f=read(join(base,'team',key+'.json')) as TeamFile
 assert.equal(f.rules,m.oldRules);assert.equal(f.driver,e.row.driver);assert.equal(f.key,key)
 assert.equal(hash(keyMaterial(f.rules,f.driver,f.input)),key)
 assert.equal(f.summary.totalDamage,e.row.damage)
 const receipt=join(cache,key+'.json')
 if(!mapped.has(key)){
   const res=existsSync(receipt)?read(receipt):migrate(f)
   if(!existsSync(receipt))atomic(receipt,JSON.stringify(res))
   mapped.set(key,res)
 }
 const {phase,first,steps,edits,overlap}=mapped.get(key)
 const input:ReviewInput={...f.input,steps}
 const newKey=hash(keyMaterial(m.rules,f.driver,input))
 const route=e.row.route==='advanced'&&overlap>0?'advanced':'regular'
 const label={opening:e.row.opening,driver:e.row.driver,route,source:e.row.source,
   method:phase==='原时点通过'?phase+' · '+e.row.method:phase,plans:1} as const
 const rebuilt=inspectPlan(input,label,newKey)
 const file:TeamFile={rules:m.rules,key:newKey,driver:f.driver,input,summary:rebuilt.summary}
 assert.equal(input.totalSeconds,e.row.seconds)
 atomic(join(dest,'team',newKey+'.json'),JSON.stringify(file))
 const prior={version:m.oldVersion,key,phase,first,changed:edits?.length,damage:e.row.damage}
 entries.push({...e,form:e.form==='advanced'?route:e.form,row:rebuilt.row,prior,
  note:e.note+' · 新版'+phase+(first?'，原时点未通过，不沿用旧分。':'。')})
 changes.push({id:e.id,...prior,newKey,total:rebuilt.summary.totalDamage,edits})
 if(entries.length%100===0)console.log(entries.length,'/',sources.length,mapped.size)
}
const {findings,...basic}=idx
const updated={...basic,rules:m.rules,entries,board:{...idx.board,rules:m.rules,version:m.version,archiveVersion:m.version,groups:[],recommend:{},partial:true}}
atomic(join(receipts,'directory.json'),JSON.stringify(updated))
atomic(join(receipts,'directory-audit.json'),JSON.stringify(changes))
atomic(join(receipts,'reference-ids.json'),JSON.stringify(Object.fromEntries(Object.entries(findings).map(([role,items]:any)=>[role,items.map((s:any)=>s.id)]))))
console.log('public directory',entries.length,mapped.size,changes.filter(x=>x.first).length)
