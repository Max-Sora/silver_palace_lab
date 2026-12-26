/** Independent second pass: full, noncompact replays on the JSON that will be served.
 * A receipt binds both immutable blocks, the verifier and the public scoring rules.
 * No reuse if either input, the verifier, or the rule version changes.
 */
import { createDefaultFormulaConfig,reviewRotation,describeWindow,getEquippedGear,GEAR_SLOTS,
  MOTIVE_MAP,REVELATION_MAP,type ReviewInput,type TeamMemberBuild,withTeamStudy,trialScore } from '@sp-lab/engine'
import {chosenEdits}from'../apps/web/src/storage/finishGear'
import { qualifies } from '../packages/engine/src/migrateWindow'
import {keyMaterial}from'../apps/web/src/storage/teamReview'
import {hash,catalog,read,atomic} from './joint-io'
import assert from 'node:assert/strict'
import {readFileSync,existsSync}from'node:fs'
import {join}from'node:path'

const [root,job,rules,...tasks]=process.argv.slice(2)
const m=read(readFileSync(join(root,job+'.path'),'utf8').trim())
const code=hash(readFileSync(process.argv[1]))
assert(job==='gear'||job==='extra');assert.equal(m.rules,rules);assert.equal(m.catalog,catalog)
const bindingPath=join(root,'versioning/basis-change.json')
const binding=existsSync(bindingPath)?read(bindingPath):undefined
if(binding){
 assert.equal(binding.rules,rules)
 assert.equal(binding.benchmark.id,'standard_boss_80')
 assert.equal(binding.publish,readFileSync(join(root,'live.txt'),'utf8').trim())
}
const releaseRules=binding?.publish??rules
const config=createDefaultFormulaConfig()
const target=join(root,'verified',code,m.version)
function membership(before:TeamMemberBuild[],after:TeamMemberBuild[],group:number){
 for(const [i,b]of after.entries()){
  const a=before[i],cap=group===68||group===69?5:4
  assert.equal(a.characterId,b.characterId)
  assert.equal(a.motiveRefinement,b.motiveRefinement)
  if(b.motiveId!==a.motiveId)assert(MOTIVE_MAP.get(b.motiveId!)!.rarity<=cap)
  assert.equal(a.motiveLevel,b.motiveLevel)
  assert.equal(a.constellation,b.constellation)
  assert.deepEqual(a.skillLevels,b.skillLevels);assert.deepEqual(a.catalystIds,b.catalystIds)
  assert.deepEqual(a.revelationStudyLevels,b.revelationStudyLevels)
  for(let n=0;n<4;n++)assert.equal(a.revelationResearch?.[n]?.level??null,b.revelationResearch?.[n]?.level??null)
  for(const s of GEAR_SLOTS)assert.equal(a.gearRefinements?.[s]??0,b.gearRefinements?.[s]??0)
  const aa=getEquippedGear(a),bb=getEquippedGear(b)
  assert.equal(aa.length,bb.length)
  for(const x of aa){
    const y=bb.find(t=>t.slot===x.slot)!
    assert(y&&x.rarity===y.rarity&&x.refinement===y.refinement&&x.level===y.level)
  }
  if(b.revelationId!==a.revelationId){
   const book=REVELATION_MAP.get(b.revelationId!)!
   assert.equal(book.rarity,5);assert.equal(book.substats.length===3,job==='gear')
  }
 }
}
function check(i:number){
 const task=m.blocks[i],k=task.key,t=performance.now()
 const a=join(root,'axes',m.axisEngine,k+'.gz'),b=join(root,job,m[job+'Engine'],k+'.gz')
 const dst=join(target,k+'.json')
 assert(task.opening===100||task.opening===0)
 const ax=hash(readFileSync(a)),joint=hash(readFileSync(b))
 if(existsSync(dst)){
    const r=read(dst)
    if(r.ax===ax&&r.joint===joint&&r.rules===rules&&r.live===releaseRules&&r.code===code&&r.source===k)return
    throw Error('changed blocks in immutable audit '+k)
 }
 const data=read(a),j=read(b)
 const rebased:Record<string,string>={}
 assert.equal(data.key,k);assert.equal(j.key,k);assert.equal(data.version,m.axisVersion);assert.equal(j.version,m.version)
 let replays=0,planned=0,regular=0,advanced=0,edits=0,unique=0
 const deltas:Record<string,number>={}
 const count=(s:string,n=1)=>deltas[s]=(deltas[s]??0)+n
 assert.equal(data.rows.length,24)
 const map=new Map<string,any>(j.rows.map((r:any)=>[r.id,r.plans]))
 assert.equal(map.size,24)
 for(const row of data.rows){
    const joins=map.get(row.id)
    assert.equal(joins.length,row.plans.length)
    assert(row.plans.length===1||row.plans.length===2)
    for(const [r,p]of row.plans.entries()){
      try{
        const {input,key,driver}=p.file as {input:ReviewInput;key:string;driver:number}
        const proof=joins[r],expected=proof.paired
        assert.equal(key,hash(keyMaterial(rules,driver,input)))
        assert.equal(input.enemyId,'standard_boss_80')
        if(binding)rebased[key]=hash(keyMaterial(releaseRules,driver,input))
        assert.equal(p.file.rules,rules);assert.equal(p.row.key,key);assert.equal(proof.key,key)
        assert.equal(input.totalSeconds,60);assert.equal(input.rotationSettings.battleWindowTicks,600)
        assert.equal(p.row.opening,task.opening);assert.equal(p.row.driver,driver)
        assert.equal(p.row.route,r?'advanced':'regular')
        assert.equal(expected.seed,m.seed);assert.equal(expected.budget,m.replan)
        assert.deepEqual(expected.steps[0],input.steps)
        if(binding?.switchScope){
          assert.equal(binding.switchScope.manualSwitch.length,0)
          for(const sequence of expected.steps)assert(!sequence.some((s:any)=>s.actionId==='manual_switch'))
        }
        assert.equal(proof.personal.length,4);assert.equal(new Set(proof.personal.map((x:any)=>x.slot)).size,4)
        assert.equal(expected.runs.length,2)
        const request={input,config,slot:driver,scope:'theory' as const}
        const team=withTeamStudy(request,proof.team.edits)
        if(m.primary){
           assert(proof.finish && m.postRules===releaseRules)
           const f=proof.finish
           assert(f.fixedBefore<=proof.team.score.damage && f.checks>=f.valid)
           assert.equal(f.reason.length,expected.steps.length)
           count('controlChecks',f.checks);count('controlValid',f.valid)
           count('controlFixed',Number(f.fixedBefore<proof.team.score.damage))
           count('controlFixedDamage',proof.team.score.damage-f.fixedBefore)
        }
        membership(input.team,team,task.group)
        for(const [slot,mb]of team.entries()){
           const old=input.team[slot]
           const pre='slot-'+mb.characterId+'-'
           count(pre+'seats')
           count(pre+'motive',Number(mb.motiveId!==old.motiveId))
           count(pre+'notes',Number(JSON.stringify(mb.revelationResearch)!==JSON.stringify(old.revelationResearch)))
           count(pre+'gear',Number(JSON.stringify(mb.gearIds)!==JSON.stringify(old.gearIds)))
           count(pre+'book',Number(mb.revelationId!==old.revelationId))
           count(pre+'lead',Number(slot===driver))
           count(pre+'signed',Number((MOTIVE_MAP.get(mb.motiveId??'')?.rarity??0)>4))
           count(pre+'epic',Number(REVELATION_MAP.get(mb.revelationId??'')?.rarity===5))
        }
        if(r)advanced++;else regular++
        edits+=Object.keys(proof.team.edits).length
        const scores=expected.runs.map((run:any,side:number)=>{
           assert.equal(run.calls,m.replan)
           const approved=run.grid[run.selected].score.damage
           assert.equal(approved,Math.max(...run.grid.map((c:any)=>c.score?.damage??-1)))
           planned+=run.calls
           for(const n of new Set<number>([0,run.selected])){
              const steps=expected.steps[n]
              const final=side?withTeamStudy(request,chosenEdits(proof,n)):input.team
              if(side&&n!==0)membership(input.team,final,task.group)
              if(side&&n===0)assert.deepEqual(final,team)
              const current={...input,team:final,steps}
              const result=reviewRotation(current,config)
              replays++
              assert(result.summary,result.issue?.message)
              assert.equal(result.timeline.totalTicks,600)
              const score=describeWindow(result.timeline)
              assert(qualifies({steps,score},driver))
              assert.deepEqual(trialScore(result.timeline),run.grid[n].score)
              if(n===0){
                if(!side){
                  assert.equal(p.row.damage,result.summary.totalDamage)
                  assert.equal(p.row.steps,steps.length)
                  assert.equal(p.overlap,score.overlap)
                  if(r)assert(score.overlap>0&&p.row.damage>row.plans[0].row.damage)
                }else assert.deepEqual(trialScore(result.timeline),proof.team.score)
              }
           }
           return approved
        })
        assert(Math.max(...scores)===scores[proof.pick] && scores[1]>=proof.team.score.damage)
        if(m.primary){
          const current=scores[proof.pick]
          const f=proof.finish
          assert(current>=f.bestBefore && scores[1]>=f.pairedBefore)
          count('controlPaired',Number(current>f.bestBefore))
          count('controlPairedDamage',current-f.bestBefore)
          count('differentEdits',Number(proof.pick===1&&!!f.byAxis[expected.runs[1].selected]))
        }
        assert(proof.team.score.damage>=p.row.damage)
        for(const s of proof.personal)assert(s.winner.score.damage<=proof.team.score.damage)
        unique+=proof.team.tests+proof.personal.reduce((n:number,d:any)=>n+d.tested,0)
        count('stockReGain',scores[0]-p.row.damage)
        count('pairedGain',Math.max(...scores)-p.row.damage)
        count('stockRetained',Number(proof.pick===0))
        count('withTeam',proof.team.score.damage-p.row.damage)
        count('nonDriverGain',proof.team.score.damage-proof.personal[driver].winner.score.damage)
      }catch(e){
       console.error('replay mismatch',i,k,row.id,r)
       throw e
      }
    }
 }
 atomic(dst,JSON.stringify({version:m.version,source:k,ax,joint,code,rules,live:releaseRules,rebased,group:task.group,part:task.part,regular,advanced,replays,edits,planned,deltas,unique,ms:Math.round(performance.now()-t)}))
 console.log(i,task.group,replays,regular+advanced,Math.round(performance.now()-t))
}
for(const i of tasks)check(+i)
