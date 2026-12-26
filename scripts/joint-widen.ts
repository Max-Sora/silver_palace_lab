/** Second, independent screening pass. The initial score and inputs are read-only.
 * Additional candidates are inferred from matrix misses, never lineup ids or DPS.
 * All public four-slot setups get the same challenge. Only teams with better fixed
 * gear need a fresh pair of same-budget searches. Both sides receive all old columns. */
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readFileSync} from 'node:fs'
import {createDefaultFormulaConfig, reviewRotation, type ReviewInput, studyMember, type StudyRequest, type JointProfile, type JointTeam, type PersonalStudy,
 withTeamStudy, choiceFrom, trialScore, gearKey, gearPatch, equalReplan, inputKey} from '@sp-lab/engine'
import {reserveChoices} from '../apps/web/src/storage/gearReserve'
import {chosenEdits,finishGear} from '../apps/web/src/storage/finishGear'
import type {JointSnapshot} from '../apps/web/src/storage/rosterBoard'
import profiles from '../apps/web/src/data/jointProfiles.json'
import {hash,catalog,save,read} from './joint-io'
const [root,target,job,...tasks]=process.argv.slice(2)
assert.equal(job,'gear')
const manifest=(folder:string)=>read(readFileSync(join(folder,'gear.path'),'utf8').trim())
const m=manifest(target),old=manifest(root)
assert.equal(old.version,m.previous)
assert.equal(old.axisVersion,m.axisVersion)
assert.equal(m.catalog,catalog)
assert.equal(hash(readFileSync(process.argv[1])),m.gearEngine)
const config=createDefaultFormulaConfig()
type Proof=JointSnapshot & {reserve?:Record<string,number>}
function improve(input:ReviewInput,driver:number,prev:Proof){
 const prevRun=prev.paired.runs[prev.pick]
 const before=prev.team.score.damage,top=prevRun.grid[prevRun.selected].score!.damage
 const track={before,top,scans:0,valid:0,leaders:0,allies:0,studies:0,extraLegal:0,extraTests:0,reruns:0,retained:0}
 prev.reserve=track
 const req:StudyRequest={input,slot:driver,config,driverSlot:driver,scope:'theory',family:'archive',profiles:profiles as JointProfile[],ceiling:4}
 const prior=withTeamStudy(req,prev.team.edits)
 const combined:ReviewInput={...input,team:prior}
 const baseline=prev.team
 let best=baseline
 const changed:PersonalStudy[]=[]
 function replay(edits:JointTeam['edits']){
   const team=withTeamStudy(req,edits)
   const r=reviewRotation({...input,team},config,{compactHud:true})
   track.scans++
   if(!r.summary)return
   track.valid++
   const score=trialScore(r.timeline)
   if(score.damage>best.score.damage)best={...best,score,edits}
   return score
 }
 const personal=prev.personal.slice()
 for(const [slot,member]of input.team.entries()){
   const s=personal[slot]
   assert.equal(slot,s.slot)
   const q:StudyRequest={...req,slot,depth:slot===driver?'driver':'ally'}
   const choices=reserveChoices(q)
   const withTeam=reserveChoices({...q,input:combined})
   assert(choices.length>0 && withTeam.length>0)
   let improveCross=false
   for(const option of choices){
     const patch=gearPatch({...member,...option.patch})
     const score=replay({[slot]:patch})
     if(!score)continue
     const proposal={patch,route:'补充交叉',score}
     if(score.damage>s.cross.score!.damage)improveCross=true
     const key=patch.suitId?'complete':'mixed'
     if(score.damage>(s[key]?.score?.damage??-1))s[key]=proposal
   }
   for(const option of withTeam){
     const patch=gearPatch({...prior[slot],...option.patch})
     replay({...baseline.edits,[slot]:patch})
   }
   if(!improveCross)continue
   if(slot===driver)track.leaders++;else track.allies++
   // An altered frontier can change the reverse search, motive and note branches.
   const anchors=[s.winner,s.cross,s.complete,s.mixed,s.motivation,s.note,s.simple].flatMap(x=>x?.score?[choiceFrom(x.patch)]:[])
   const next=studyMember({...q,manual:[...choices,...anchors]})
   assert(next.cross.score!.damage>s.cross.score!.damage)
   assert(next.winner.score!.damage>=s.winner.score!.damage)
   let verified=0
   const done=new Set<string>()
   for(const item of [next.winner,next.cross,next.a,next.b,next.complete,next.mixed,next.simple,next.motivation,next.note]){
     if(!item?.score||done.has(gearKey(item.patch)))continue
     done.add(gearKey(item.patch))
     const team=withTeamStudy(req,JSON.parse(JSON.stringify({[slot]:item.patch})))
     const check=reviewRotation({...input,team},config)
     assert(check.summary)
     assert.deepEqual(trialScore(check.timeline),item.score)
     verified++
   }
   const {options,...visible}=next
   personal[slot]={...visible,verified}
   track.studies++
   track.extraTests+=next.tested
   track.extraLegal+=next.legal
   changed.push(next)
   replay({[slot]:next.winner.patch})
   for(const item of next.options)replay({...baseline.edits,[slot]:item.patch})
 }
 prev.personal=personal
 if(changed.length){
   const edits={...best.edits}
   for(const s of changed)edits[s.slot]=s.winner.patch
   replay(edits)
   if(changed.length>1)for(const s of changed)replay({...best.edits,[s.slot]:s.winner.patch})
 }
 if(best.score.damage<=before)return prev
 const selected=withTeamStudy(req,best.edits)
 const paired=equalReplan(input,selected,config,driver,m.replan,m.seed,prev.paired.steps.slice(1))
 assert(paired.runs.every(r=>r.calls===m.replan && r.selected>=0))
 assert.equal(paired.runs[1].grid[0].score?.damage,best.score.damage)
 track.reruns=2*m.replan
 const data=finishGear(req,{key:prev.key,team:best,personal,paired,pick:0},selected) as Proof
 // Keep the better legal configuration on each existing axis, including the
 // previous joint winner. The original scores on old inputs must not change.
 const f=data.finish!
 const [stock,trial]=paired.runs
 for(const [idx,steps] of prev.paired.steps.entries()){
   const col=paired.steps.findIndex(p=>inputKey(p)===inputKey(steps))
   assert(col>=0)
   assert.deepEqual(stock.grid[col].score,prev.paired.runs[0].grid[idx].score)
   const incumbent=prev.paired.runs[1].grid[idx]
   if(incumbent.score&&incumbent.score.damage>(trial.grid[col].score?.damage??-1)){
     assert(col!==0)
     trial.grid[col]=incumbent
     f.byAxis[col]=chosenEdits(prev,idx)
     f.reason[col]=''
     track.retained++
   }
 }
 trial.selected=trial.grid.reduce((key,c,j)=>(c.score?.damage??-1)>(trial.grid[key].score?.damage??-1)?j:key,0)
 data.pick=trial.grid[trial.selected].score!.damage>stock.grid[stock.selected].score!.damage?1:0
 data.reserve=track
 return data
}
for(const task of tasks){
 const b=m.blocks[Number(task)],k=b.key
 const start=Date.now(),src=join(root,'gear',old.gearEngine,k+'.gz')
 const axes=join(root,'axes',m.axisEngine,k+'.gz'),dst=join(target,'gear',m.gearEngine,k+'.gz')
 const origin=hash(readFileSync(src)),originAxis=hash(readFileSync(axes))
 if(existsSync(dst)){const v=read(dst);assert(v.version===m.version&&v.finish.origin===origin&&v.finish.originAxis===originAxis);continue}
 const prior=read(src),base=read(axes)
 assert.equal(prior.version,old.version);assert.equal(base.version,m.axisVersion)
 assert.equal(prior.key,k);assert.equal(base.key,k)
 const stats={origin,originAxis,checks:0,valid:0,fixed:0,paired:0,fixedGain:0,pairedGain:0,plans:0,ms:0}
 const a={plans:0,scans:0,valid:0,leaders:0,allies:0,studies:0,extraTests:0,extraLegal:0,reruns:0,retained:0,fixed:0,paired:0,checks:0,validChecks:0,ms:0}
 for(const [i,row]of prior.rows.entries()){
   assert.equal(row.id,base.rows[i].id)
   for(const [j,plan]of row.plans.entries()){
     const {input,driver,key}=base.rows[i].plans[j].file
     assert.equal(plan.key,key)
     const result=improve(input,driver,plan)
     row.plans[j]=result
     const work=result.reserve!,end=result.paired.runs[result.pick],score=end.grid[end.selected].score!.damage
     assert(result.team.score.damage>=work.before&&score>=work.top)
     assert(result.personal.every(p=>p.winner.score!.damage<=result.team.score.damage))
     const f=result.finish!
     stats.plans++
     stats.checks+=f.checks;stats.valid+=f.valid
     stats.fixed+=Number(result.team.score.damage>f.fixedBefore)
     stats.paired+=Number(score>f.bestBefore)
     stats.fixedGain+=result.team.score.damage-f.fixedBefore;stats.pairedGain+=score-f.bestBefore
     a.plans++
     for(const field of ['scans','valid','leaders','allies','studies','extraTests','extraLegal','reruns','retained'] as const)a[field]+=work[field]
     if(work.reruns){a.checks+=f.checks;a.validChecks+=f.valid}
     a.fixed+=Number(result.team.score.damage>work.before)
     a.paired+=Number(score>work.top)
   }
 }
 a.ms=Date.now()-start
 prior.screen=a
 prior.initial=prior.finish
 prior.finish={...stats,ms:a.ms}
 prior.version=m.version
 save(dst,prior)
 console.log(task,b.group,a.plans,a.scans,a.leaders,a.allies,a.fixed,a.paired,a.ms)
}