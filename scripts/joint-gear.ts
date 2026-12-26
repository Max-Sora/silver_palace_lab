import {existsSync,readFileSync}from'node:fs'
import {join}from'node:path'
import {canonical}from'../apps/web/src/storage/teamReview'
import archive from'../apps/web/src/data/jointProfiles.json'
import native from'../apps/web/src/data/nativeProfiles.json'
import { createDefaultFormulaConfig, reviewRotation, type ReviewInput, gearIssue,withGear,inputKey }from'@sp-lab/engine'
import {combineStudies,studyMember,trialScore,withTeamStudy, type PersonalStudy}from'../packages/engine/src/jointStudy'
import {choiceFrom, type JointProfile}from'../packages/engine/src/jointCandidates'
import {equalReplan} from'../packages/engine/src/equalReplan'
import {hash,catalog,save,read}from'./joint-io'
import assert from'node:assert/strict'
const [root,base,path,...jobs]=process.argv.slice(2),m=read(path)
assert.equal(catalog,m.catalog)
const reference=!!m.extraEngine,kind=reference?'extra':'gear',engine=m[kind+'Engine']
assert.equal(hash(readFileSync(process.argv[1])),engine)
const config=createDefaultFormulaConfig()
function solve(p:any,group:number){
 const profiles=reference?native:archive
 const {input,driver}=p.file as {input:ReviewInput;driver:number}
 const q={slot:driver,scope:'theory' as const,input,driverSlot:driver,config,family:reference?'native' as const:'archive' as const,
   profiles:profiles as JointProfile[],ceiling:group===68||group===69?5:4}
 assert.equal(p.file.rules,m.rules)
 // Four active loadouts with the same recorded investment. Non-signatures may replace
 // a signature, but a different paid signature cannot appear as a "free" alternative.
 const studies=input.team.map((_,slot)=>studyMember({...q,slot,depth:reference?'reference':slot===driver?'driver':'ally'}))
 const teamStudy=combineStudies(q,studies,driver)
 const team=withTeamStudy(q,JSON.parse(JSON.stringify(teamStudy.edits)))
 const paired=equalReplan(input,team,config,driver,m.replan,m.seed)
 const personal=studies.map((s:PersonalStudy)=>{
   const rows=new Set([s.winner,s.cross,s.a,s.b,s.complete,s.mixed,s.simple,s.motivation,s.note])
   const verified=new Set<string>()
   for(const c of rows){
     if(!c?.score)continue
     const key=JSON.stringify(c.patch)
     if(verified.has(key))continue
     const v=choiceFrom(JSON.parse(key))
     assert.equal(gearIssue({...q,slot:s.slot},v),undefined)
     const actual=reviewRotation({...input,team:withGear(input.team,s.slot,v)},config)
     assert(actual.summary,actual.issue?.message)
     assert.deepEqual(trialScore(actual.timeline),c.score)
     verified.add(key)
   }
   const {options,...info}=s
   return {...info,verified:verified.size}
 })
 const [stock,up]=paired.runs
 assert.equal(stock.grid[0].score!.damage,p.row.damage)
 assert.deepEqual(up.grid[0].score,teamStudy.score)
 assert.equal(stock.calls,m.replan);assert.equal(up.calls,m.replan)
 assert(studies.every(s=>s.winner.score!.damage<=teamStudy.score.damage))
 const scores=paired.runs.map(r=>r.grid[r.selected].score!.damage)
 const pick=scores[1]>scores[0]?1:0
 assert(scores[pick]>=Math.max(p.row.damage,teamStudy.score.damage))
 return {key:p.file.key,personal,team:teamStudy,paired,pick}
}
for(const job of jobs){
 const t=Date.now(),b=m.blocks[Number(job)],dst=join(root,kind,engine,b.key+'.gz')
 if(existsSync(dst)){const v=read(dst);if(v.key!==b.key||v.version!==m.version)throw Error('stale cache');continue}
 const src=read(join(root,'axes',m.axisEngine,b.key+'.gz'))
 if(src.version!==m.axisVersion||src.key!==b.key||(b.group>=68)!==reference)throw Error('wrong axis or scope')
 let tests=0,plans=0,legal=0,validated=0,blocked=0
 const seen=new Map<string,ReturnType<typeof solve>>()
 const rows=src.rows.map((item:any)=>({id:item.id,plans:item.plans.map((p:any)=>{
   const k=p.file.key
   if(seen.has(k))return seen.get(k)
   const a=solve(p,b.group)
   plans++;seen.set(k,a)
   tests+=a.team.tests;legal+=a.team.legal
   for(const data of a.personal){tests+=data.tested;legal+=data.legal;blocked+=data.blocked;validated+=data.verified}
   return a
 })}))
 const stats={tests,legal,plans,validated,blocked,ms:Date.now()-t,unique:seen.size,replan:2*m.replan*plans}
 save(dst,{key:b.key,version:m.version,stats,rows})
 console.log(job,b.group,stats.ms,plans,tests,legal,validated)
}