import { archiveBooks }from '../apps/web/src/storage/legacyEquipment'
import profiles from '../apps/web/src/data/jointProfiles.json'
import {createDefaultFormulaConfig,reviewRotation,gearIssue,withGear} from '@sp-lab/engine'
import {studyMember,combineStudies,withTeamStudy} from '../packages/engine/src/jointStudy'
import {choiceFrom,type JointProfile}from '../packages/engine/src/jointCandidates'
import {equalReplan}from '../packages/engine/src/equalReplan'
import {readFileSync,writeFileSync}from'node:fs'
import assert from 'node:assert/strict'
const [dir,amount='24',use='fast']=process.argv.slice(2)
const read=(p:string)=>JSON.parse(readFileSync(dir+'/'+p,'utf8'))
const samples=read('basis.json'),ablation=read('ablation.json')
const cfg=createDefaultFormulaConfig()
const reports:any[]=[]
console.log(Object.keys(archiveBooks).length,profiles.length)
for(const [i,s]of samples.slice(0,Number(amount)).entries()){
 const {driver:slot,input}=s.p.file
 const q={slot,driverSlot:slot,input,config:cfg,profiles:profiles as JointProfile[],family:'archive' as const,scope:'theory' as const}
 const start=performance.now()
 const driver=studyMember(q)
 const ms=performance.now()-start
 const row=driver.cross,c=JSON.parse(JSON.stringify(choiceFrom(row.patch)))
 assert(!gearIssue(q,c))
 const exact=ablation[i].best
 const r=reviewRotation({...input,team:withGear(input.team,slot,c)},cfg)
 assert.equal(r.summary?.totalDamage,row.score?.damage)
 const others=[0,1,2,3].filter(n=>n!==slot).map(a=>studyMember({...q,depth:'ally',slot:a}))
 const out=combineStudies(q,[driver,...others],slot)
 const candidate=withTeamStudy(q,JSON.parse(JSON.stringify(out.edits)))
 const f=reviewRotation({...input,team:candidate},cfg)
 assert.equal(f.summary!.totalDamage,out.score.damage)
 assert(out.score.damage>=driver.winner.score!.damage&&driver.winner.score!.damage>=row.score!.damage)
 const time=performance.now()
 const planned=equalReplan(input,candidate,cfg,slot,28)
 const total=performance.now()-start
 const scores=planned.runs.map(t=>t.grid[t.selected].score!.damage)
 const count=driver.tested+others.reduce((n,p)=>n+p.tested,0)+out.tests
 console.log(i,ms.toFixed(),count,Math.round(time-start),Math.round(total),s.valid,exact,row.score?.damage,driver.winner.score?.damage,out.score.damage,scores)
 reports.push({id:s.id,i,driver,others,out,planned,ms,total,exact,count})
 writeFileSync(dir+'/'+use+'-report.json',JSON.stringify(reports))
}
