/**
 * Controlled native note budget for every driver, including the two drivers whose
 * public native snapshots have no notes. Separated from all official scores.
 * Rank pattern comes from the archive. Terms are rematched to each native pool.
 */
import {join} from 'node:path'
import {readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import profiles from '../apps/web/src/data/nativeProfiles.json'
import {createDefaultFormulaConfig,gearIssue,withGear,reviewRotation,CHARACTER_MAP,REVELATION_MAP,MOTIVE_MAP,
  describeWindow,type ReviewInput}from'@sp-lab/engine'
import {combineStudies,studyMember,withTeamStudy,trialScore,type Proposal}from'../packages/engine/src/jointStudy'
import {candidateBooks,choiceFrom,researchPatches,motivePatches,gearKey,type JointProfile,type Patch}from'../packages/engine/src/jointCandidates'
import {equalReplan}from'../packages/engine/src/equalReplan'
import {qualifies,migrateWindow}from'../packages/engine/src/migrateWindow'
import {getRevelationResearchEffects}from'../packages/engine/src/revelationResearch'
import {keyMaterial}from'../apps/web/src/storage/teamReview'
import {read,hash,save,catalog}from'./joint-io'
const [root,base,rule,...flags]=process.argv.slice(2)
const manifest=read(readFileSync(join(root,'axes.path'),'utf8').trim())
const index=read(join(base,'home.json'))
const config=createDefaultFormulaConfig()
const code=hash(readFileSync(process.argv[1]))
assert.equal(manifest.rules,rule)
assert.equal(index.version,manifest.oldVersion)
assert.equal(catalog,manifest.catalog)
const samples=read(join(root,'native-profile/basis.json'))
const old=read(join(root,'samples.json')).find((s:any)=>s.slug==='restored/latest/D21')
const template=old.p.file.input.team[old.p.file.driver].revelationResearch
assert.deepEqual(template.map((n:any)=>n.level),[0,0,0,1])
const target=join(root,'funded',manifest.version,code)
const cfg={seed:manifest.seed,budget:28}
function study(source:any){
 const {input:original,driver}=source.file as {input:ReviewInput;driver:number}
 assert.equal(hash(keyMaterial(rule,driver,original)),source.file.key)
 const actor=original.team[driver].characterId!
 const input:ReviewInput=JSON.parse(JSON.stringify(original))
 const first=reviewRotation(original,config)
 assert.equal(first.summary?.totalDamage,source.row.damage)
 for(const member of input.team){
   assert(!member.revelationResearch?.some(Boolean))
   assert.equal(REVELATION_MAP.get(member.revelationId!)?.rarity,5)
   const notes=researchPatches({...member,revelationResearch:template},member.revelationId,1)[0]?.revelationResearch
   assert.deepEqual(notes?.map(n=>n?.level),[0,0,0,1])
   member.revelationResearch=notes
 }
 const initial=reviewRotation(input,config)
 let fix
 if(!initial.summary||!qualifies({steps:input.steps,score:describeWindow(initial.timeline)},driver)){
   fix=migrateWindow(input,config,driver,manifest.repairBudget)
   if(!fix.plan||!qualifies(fix.plan,driver))return {actor,invalid:initial.issue??{message:'主控或全员出场约束'},fix}
   input.steps=fix.plan.steps
 }
 const stock=reviewRotation(input,config)
 assert(stock.summary)
 const q={slot:driver,scope:'theory' as const,input,config,driverSlot:driver,profiles:profiles as JointProfile[],family:'native' as const,ceiling:5 as const}
 const studies=input.team.map((b,slot)=>{
   const req={...q,slot,depth:'driver' as const,expanded:true}
   const proposals=new Map<string,Proposal>()
   const res=studyMember({...req,onResult:(key,p)=>proposals.set(key,p)})
   const suits=[res.cross,res.mixed,res.complete,res.winner].filter(Boolean) as Proposal[]
   const motives=motivePatches(b,req)
   let runs=0,hits=0
   const alt=new Map<string,Proposal>()
   for(const item of suits){
     const terms=researchPatches(b,item.patch.revelationId,4096)
     assert(terms.length>1)
     for(const note of terms){
       for(const mot of [{motiveId:b.motiveId,motiveRefinement:b.motiveRefinement},...motives]){
         const patch={...item.patch,...note,...mot},key=gearKey(patch)
         if(alt.has(key))continue
         const prev=proposals.get(key)
         if(prev){alt.set(key,prev);hits++;continue}
         const c=choiceFrom(JSON.parse(JSON.stringify(patch)))
         const issue=gearIssue(req,c)
         if(issue){alt.set(key,{patch,route:'动机×附记',failure:{message:issue}});continue}
         const rp=reviewRotation({...input,team:withGear(input.team,slot,c)},config,{compactHud:true})
         alt.set(key,{patch,route:'动机×附记',...(rp.summary?{score:trialScore(rp.timeline)}:{failure:rp.issue})})
         runs++
       }
     }
   }
   const sorted=[...alt.values()].filter(p=>p.score).sort((a,b)=>b.score!.damage-a.score!.damage)
   const old=res.winner
   if(sorted[0]?.score&&sorted[0].score.damage>old.score!.damage)res.winner=sorted[0]
   const winner=res.winner,choice=choiceFrom(winner.patch)
   assert(!gearIssue(req,choice))
   const trial=reviewRotation({...input,team:withGear(input.team,slot,choice)},config)
   assert(trial.summary)
   assert.deepEqual(trialScore(trial.timeline),winner.score)
   res.options=[...new Set([winner,...sorted.slice(0,4),...res.options])]
   const failures=new Map<string,number>()
   for(const c of alt.values())if(!c.score){const k=c.failure?.message||'未计分';failures.set(k,1+(failures.get(k)||0))}
   return {...res,check:{runs,hits,distinct:alt.size,legal:sorted.length,oldScore:old.score!.damage,failures:Object.fromEntries(failures),
      bookCount:candidateBooks(req,req).length,motives:motives.length+1,notes:new Set([...alt.values()].map(t=>JSON.stringify(t.patch.revelationResearch))).size}}
 })
 const selected=combineStudies(q,studies,driver)
 const team=withTeamStudy(q,JSON.parse(JSON.stringify(selected.edits)))
 const paired=equalReplan(input,team,config,driver,cfg.budget,cfg.seed)
 const winning=paired.runs.map((r,i)=>{
   assert.equal(r.calls,cfg.budget)
   assert(r.selected>=0)
   const check=reviewRotation({...input,team:i?team:input.team,steps:paired.steps[r.selected]},config)
   assert(check.summary)
   assert.deepEqual(trialScore(check.timeline),r.grid[r.selected].score)
   return check.summary.totalDamage
 })
 assert(selected.score.damage>=stock.summary.totalDamage&&winning[1]>=selected.score.damage)
 const describe=(b:typeof input.team[number])=>({
   id:b.characterId,name:CHARACTER_MAP.get(b.characterId!)!.name,book:REVELATION_MAP.get(b.revelationId!)!.name,
   motive:MOTIVE_MAP.get(b.motiveId!)?.name,terms:getRevelationResearchEffects(b.revelationResearch).map(n=>n.label)})
 return {actor,input,driver,oldDamage:source.row.damage,oldIssue:initial.issue,repairs:fix?.edits,template:old.id,
   original:trialScore(stock.timeline),funded:input.team.map(describe),final:team.map(describe),
   studies:studies.map(({options,...s})=>s),selected,paired,winning}
}
let count=0,invalid=0
for(const i of [68,69]){
 const group=index.groups[i],path=join(base,'roster',group.index+'.json')
 assert.equal(hash(readFileSync(path)),group.index)
 const rows=new Map(read(path).rows.map((r:any)=>[r[1]+'/'+r[2],r])) as Map<string,any>
 for(const s of samples){
    const actor=s.p.row.members[s.p.row.driver].id
    const row=rows.get(s.p.row.members.map((m:any)=>m.id).join('')+'/'+s.p.row.driver)
    assert(row)
    const block=join(root,'axes',manifest.axisEngine,row[5]+'.gz')
    if(!existsSync(block))continue
    const dst=join(target,group.opening+'-'+actor+'.gz')
    if(!existsSync(dst)){
     const chunk=read(block)
     assert.equal(chunk.version,manifest.version)
     const source=chunk.rows.find((r:any)=>r.id===row[0]).plans.at(-1)
     const r=study(source)
     assert.equal(actor,r.actor)
     save(dst,{id:row[0],key:source.file.key,rule,code,config:cfg,opening:group.opening,...r})
    }
    const file=read(dst)
    assert(file.rule===rule&&file.code===code&&file.actor===actor&&file.id===row[0])
    count++;if(file.invalid)invalid++
    console.log(count,group.opening,actor,file.invalid?.message??file.selected.score.damage)
 }
}
console.log('tested',count,'invalid',invalid,'folder',target)
if(flags.includes('--complete'))assert.equal(count,42)
