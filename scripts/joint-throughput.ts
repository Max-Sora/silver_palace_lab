import {archiveBooks}from'../apps/web/src/storage/legacyEquipment'
import {createDefaultFormulaConfig,reviewRotation,gearIssue,withGear,type GearChoice}from'@sp-lab/engine'
import {publicOutfits} from '../packages/engine/src/jointOutfits'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [dir,count,tag]=process.argv.slice(2)
const samples=JSON.parse(readFileSync(dir+'/seeds.json','utf8')).filter((s:any)=>s.valid)
const config=createDefaultFormulaConfig()
const books=Object.keys(archiveBooks)
const start=performance.now()
let ok=0,bad=0,sum=0,checked=0
for(let i=0;i<Number(count);i++){
 const k=Number(tag)+i
 const {input,driver:slot}=samples[k%samples.length].p.file
 const q={input,config,slot,scope:'theory' as const},m=input.team[slot]
 const revelationId=books[k%books.length],o=publicOutfits(m)
 const c:GearChoice={id:'benchmark',label:'benchmark',kind:'quick',patch:{...o[(k*79)%o.length].patch,revelationId,revelationStudyLevels:m.revelationStudyLevels,revelationResearch:m.revelationResearch}}
 assert.equal(gearIssue(q,c),undefined)
 const obj={...input,team:withGear(input.team,slot,c)}
 const compact=reviewRotation(obj,config,{compactHud:true})
 if(i%43===0){
   const normal=reviewRotation(JSON.parse(JSON.stringify(obj)),config)
   assert.deepEqual(compact.issue,normal.issue)
   assert.deepEqual(compact.summary,normal.summary)
   assert.deepEqual(compact.timeline.slotDamage,normal.timeline.slotDamage)
   checked++
 }
 if(compact.summary){ok++;sum+=compact.summary.totalDamage}else bad++
}
console.log(JSON.stringify({ok,bad,sum,checked,ms:performance.now()-start,rss:process.resourceUsage().maxRSS}))
