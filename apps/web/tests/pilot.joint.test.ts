import { expect,it } from 'vitest'
import {controlReplays} from '../src/storage/gearAttribution'
import { pairParams,readPairView } from '../src/storage/pairedTeams'

it('keeps a matched-comparison link portable without including local roster filters',()=>{
 const view=readPairView(new URLSearchParams('compare=C01-D21&stage=fixed&route=regular&partner=1003&result=flips&must=1501&driver=1501'),['1003'])
 expect(pairParams(view,0).toString()).toBe('compare=C01-D21&opening=0&route=regular&stage=fixed&partner=1003&result=flips')
 expect(readPairView(pairParams(view,0),['1003'])).toEqual(view)
 expect(readPairView(new URLSearchParams('stage=stock&partner=1501&result=flips&compare=unknown&route=unknown'),['1501']))
   .toEqual({compare:'P0',stage:'stock',partner:'',result:'all',route:'best'})
 expect(readPairView(new URLSearchParams(),[],'restored/latest/D21').compare).toBe('C01-D21')
})
import fixture from './fixtures/d21-public-54.json'
import {archiveBooks} from '../src/storage/legacyEquipment'
import profiles from '../src/data/jointProfiles.json'
import {createDefaultFormulaConfig,reviewRotation,gearIssue,withGear,studyMember,combineStudies,equalReplan,withTeamStudy,
 gearKey,getEquippedGear,choiceFrom,obeysLocks,publicOutfits,equivalentPieces,inventoryIssue,GEAR_SLOTS,REVELATION_MAP,
 type ReviewInput,type GearChoice,type PlayerBoxSnapshot,type StudyRequest,type JointProfile} from '@sp-lab/engine'
import {equipCatalysts,checkLocked,jointNoteCandidates,runStudy,type LocalOptions} from '../src/storage/localStudy'
import {singleAura}from '../src/storage/stackProof'
import {isolateBook} from '../src/storage/gearProof'
import {decodeShareCode,encodeShareCode}from '../src/storage/shareCode'
const cfg=createDefaultFormulaConfig()
const slot=fixture.driver
const original=()=>structuredClone(fixture.input) as ReviewInput
const query=(input=original()):StudyRequest=>({slot,input,driverSlot:slot,scope:'theory',config:cfg,family:'archive',ceiling:4,profiles:profiles as JointProfile[]})
const change=(gear:string[],book:string):GearChoice=>{
 const m=original().team[slot]
 return choiceFrom({gearIds:gear,suitId:null,suitPieceCount:0,gearRefinements:m.gearRefinements,
   revelationId:book,revelationStudyLevels:m.revelationStudyLevels,revelationResearch:m.revelationResearch})
}
const critical=['71705011','71705012','71705013','71705064']
it('deep-searches all legal skill rolls on eligible motives without adding a slot or borrowing from an owned box',()=>{
 const input=original()
 const q:LocalOptions={...query(input),budget:8,seed:103,thorough:true,all:false,contract:'deep-notes',
   locks:{gear:[true,true,true,true],book:true}}
 const study=studyMember(q)
 const choices=jointNoteCandidates(q,study)
 const keys=new Set(choices.map(c=>gearKey(c.patch)))
 expect(keys.size).toEqual(choices.length)
 const weapons=new Set(choices.map(c=>c.patch.motiveId))
 const old=input.team[slot]
 const both=choices.find(c=>c.patch.motiveId!==old.motiveId&&JSON.stringify(c.patch.revelationResearch)!==JSON.stringify(old.revelationResearch))!
 expect(both).toBeDefined()
 const target={...input,team:withGear(input.team,slot,both)}
 const frozen=JSON.stringify(target)
 const controls=controlReplays(q,target)
 expect(controls.map(v=>v.key)).toEqual(['motive','notes','both'])
 for(const c of controls){
    const team=structuredClone(target.team),b=team[slot]
    if(c.key!=='notes'){b.motiveId=old.motiveId;b.motiveRefinement=old.motiveRefinement}
    if(c.key!=='motive')b.revelationResearch=old.revelationResearch
    const expected=reviewRotation({...target,team},cfg)
    expect(expected.summary).toBeDefined()
    expect(c.damage).toBe(expected.summary!.totalDamage)
    expect(c.slots).toEqual([slot])
 }
 expect(controlReplays(q,input)).toEqual([])
 expect(controlReplays({...q,scope:'owned',box:undefined},target).every(c=>!!c.blocked&&c.damage===undefined)).toBe(true)
 expect(JSON.stringify(target)).toBe(frozen)
 expect(weapons.size).toBeGreaterThan(1)
 expect(choices.length).toBe(weapons.size*5)
 for(const c of choices){
   expect(gearIssue(q,c)).toBeUndefined()
   expect(c.patch.revelationResearch?.map(n=>n?.level)).toEqual([0,0,0,1])
   expect(c.patch.revelationId).toBe(input.team[slot].revelationId)
   expect(c.patch.gearIds).toEqual(input.team[slot].gearIds)
 }
 expect(jointNoteCandidates({...q,scope:'owned'},study)).toHaveLength(0)
 expect(jointNoteCandidates({...q,locks:{note:true}},study)).toHaveLength(0)
 expect(jointNoteCandidates({...q,locks:{motivation:true}},study)).toHaveLength(0)
 const runs=runStudy({source:q})
 expect(runs.finish?.reason).toHaveLength(runs.paired.steps.length)
 expect(runs.finish?.fixedBefore).toBeLessThanOrEqual(runs.team.score.damage)
 expect(runs.finish?.valid).toBeLessThanOrEqual(runs.finish!.checks)
 const values=choices.map(c=>reviewRotation({...input,team:withGear(input.team,slot,c)},cfg).summary?.totalDamage??0)
 expect(runs.team.score.damage).toBe(Math.max(...values))
 expect(runs.team.score.damage).toBeGreaterThanOrEqual(study.winner.score!.damage)
},30000)
it('keeps the broken old input separate from the repaired public 54-step fixture',()=>{
 const input=original()
 expect(Object.keys(archiveBooks)).toHaveLength(29)
 const old=reviewRotation({...input,steps:fixture.archivedSteps as ReviewInput['steps']},cfg)
 expect(old.summary).toBeNull()
 expect(old.issue?.step).toBe(6)
 const fresh=reviewRotation(input,cfg)
 expect(fresh.summary).toMatchObject({totalTicks:600,totalDamage:1102061,steps:54})
 expect(isolateBook(input,cfg,slot,fresh.timeline)?.damage).toBe(0)
})
it('finds a joint win when both single swaps lose, validates the two accessories and an equal replan',()=>{
 const q=query(), s=studyMember(q)
 expect(s.a.score!.damage).toBeLessThan(1102061)
 expect(s.b.score!.damage).toBeLessThan(1102061)
 expect(s.cross.score?.damage).toBe(1161594)
 expect(s.cross.patch.revelationId).toBe('72605095')
 expect(s.cross.patch.suitId).toBeNull()
 expect(s.cross.patch.suitPieceCount).toBe(0)
 expect(s.winner.score!.damage).toBeGreaterThanOrEqual(s.cross.score!.damage)
 const before=JSON.stringify(q.input)
 const n=REVELATION_MAP.size
 const group=publicOutfits(q.input.team[slot]).find(r=>r.patch.gearIds?.join()===s.cross.patch.gearIds?.join())!
 expect(equivalentPieces(group)[3].map(x=>x.id)).toEqual(expect.arrayContaining(['71705064','71705134']))
 for(const id of ['71705064','71705134']){
  const c=JSON.parse(JSON.stringify(change([...critical.slice(0,3),id],'72605095')))
  expect(gearIssue(q,c)).toBeUndefined()
  const changed={...q.input,team:withGear(q.input.team,slot,c)}
  const r=reviewRotation(changed,cfg)
  expect(r.summary!.totalDamage).toBe(1161594)
  expect(isolateBook(changed,cfg,slot,r.timeline)?.without).toBeLessThan(1102061)
  expect(REVELATION_MAP.size).toBe(n)
 }
 const t=combineStudies(q,[s],slot),team=withTeamStudy(q,JSON.parse(JSON.stringify(t.edits)))
 const results=equalReplan(q.input,team,cfg,slot,8,103)
 expect(results.runs.map(r=>r.calls)).toEqual([8,8])
 expect(results.runs[0].grid[0].score!.damage).toEqual(1102061)
 expect(results.runs[1].grid[0].score!.damage).toEqual(t.score.damage)
 expect(results.runs.every(r=>r.grid[r.selected].score!.damage>=r.grid[0].score!.damage)).toBe(true)
 expect(before).toBe(JSON.stringify(q.input))
},90000)
it('checks the highest single team aura without mutating research, passive definitions or the published result',()=>{
 const input=original()
 const old=REVELATION_MAP.size
 input.team=input.team.map(m=>m.slot===slot?m:{...m,revelationId:'72605115'})
 const before=structuredClone(input),full=reviewRotation(input,cfg)
 expect(full.summary).toBeDefined()
 const alt=singleAura(input,cfg)
 expect(alt?.effects[0].id).toBe(9151)
 expect(alt?.effects[0].slots.length).toBe(3)
 expect(alt?.damage).toBeGreaterThan(0)
 expect(alt?.damage).toBeLessThan(full.summary!.totalDamage)
 expect(REVELATION_MAP.size).toBe(old)
 expect(input).toEqual(before)
 expect(reviewRotation(input,cfg).summary).toEqual(full.summary)
 expect(singleAura(original(),cfg)).toBeUndefined()
})
it('keeps per-slot refinement and note levels identical across JSON, message cloning and share import',async()=>{
 const input=original(),m=input.team[slot],q=query(input)
 m.gearRefinements=Object.fromEntries(GEAR_SLOTS.map((s,i)=>[s,[1,3,2,5][i]]))
 const c=change(critical,'72605095')
 c.patch.gearRefinements=m.gearRefinements
 const raw=withGear(input.team,slot,c)
 const d=reviewRotation({...input,team:raw},cfg)
 expect(d.issue).toBeUndefined()
 for(const round of [c,structuredClone(c),JSON.parse(JSON.stringify(c))]){
   expect(gearIssue(q,round)).toBeUndefined()
   const team=withGear(input.team,slot,round)
   expect(getEquippedGear(team[slot]).map(g=>g.refinement)).toEqual([1,3,2,5])
   const share=await encodeShareCode({...input,team,title:'公开配装复核',description:'',presetDriver:m.characterId!},'')
   const check=await decodeShareCode(share,cfg)
   expect(check.totalDamage).toEqual(d.summary!.totalDamage)
   expect(check.steps).toEqual(input.steps)
   expect(gearKey(check.team[slot])).toBe(gearKey(raw[slot]))
 }
})
it('never manufactures extra notes, substitutes a disallowed book or ignores locked slots for manual candidates',()=>{
 const q=query(),m=q.input.team[slot]
 const c=change(critical,'72605095')
 const b=withGear(q.input.team,slot,c)[slot]
 expect(obeysLocks(m,b,{family:'native'})).toBe(false)
 expect(obeysLocks(m,b,{locks:{gear:[false,false,false,true]}})).toBe(false)
 expect(obeysLocks(m,b,{locks:{book:true}})).toBe(false)
 expect(obeysLocks(m,{...b,motiveId:'12051003'},{ceiling:4})).toBe(false)
 expect(obeysLocks(m,{...b,motiveId:'12051003'},{excludeMotive:'12051003'})).toBe(false)
 const stripped=structuredClone(c)
 delete stripped.patch.revelationResearch
 expect(gearIssue(q,stripped)).toBeTruthy()
 const out=studyMember({...q,manual:[c],locks:{gear:GEAR_SLOTS.map(()=>true),note:true,motivation:true,book:true}})
 expect(gearKey(out.winner.patch)).toBe(gearKey(m))
 expect(out.winner.score!.damage).toBe(1102061)
})
it('applies a catalyst proposal atomically and rejects duplicate IDs, missing prerequisites or a locked change',()=>{
 const q:LocalOptions={...query(),locks:{catalyst:true},seed:103,budget:4,all:true,thorough:false,contract:'test'}
 expect(()=>equipCatalysts(q,[[],[]])).toThrow(/不匹配/)
 expect(()=>equipCatalysts(q,[['21501028'],[],['21501028'],[]])).toThrow(/重复/)
 expect(()=>equipCatalysts(q,[[],['21501029'],[],[]])).toThrow(/前置/)
 const changed=equipCatalysts(q,[[],['21501028'],[],[]])
 expect(()=>checkLocked(q,changed)).toThrow(/锁定/)
 expect(changed[1].catalystIds).toEqual(['21501028'])
 expect(q.input.team.some(b=>b.catalystIds?.length)).toBe(false)
})
it('keeps public, custom and catalyst-control scores separate with locked slots',()=>{
 const source:LocalOptions={...query(),locks:{motivation:true,gear:GEAR_SLOTS.map(()=>true),book:true,note:true,catalyst:false},
  seed:103,budget:8,all:true,thorough:false,contract:'test'}
 const report=runStudy({source})
 expect(report.catalysts?.baseline).toBe(1102061)
 expect(report.finish?.checks).toBe(0)
 expect(report.finish?.fixedBefore).toBe(report.team.score.damage)
 const team=report.catalysts?.ids?equipCatalysts(source,report.catalysts.ids):source.input.team
 const actual=reviewRotation({...source.input,team},cfg)
 expect(actual.summary?.totalDamage).toBe(report.team.score.damage)
 expect(report.team.score.damage).toBeGreaterThanOrEqual(1102061)
 expect(report.paired.runs[0].grid[0].score!.damage).toBe(1102061)
 expect(report.paired.runs[1].grid[0].score!.damage).toBe(report.team.score.damage)
 expect(source.input.team).toEqual(original().team)
},180000)
it('accounts for each occupied exact piece at its actual refinement',()=>{
 const input=original(),team=input.team
 const box:PlayerBoxSnapshot={id:'test',name:'sample',updatedAt:'',schemaVersion:1,mode:'exact',importSource:'manual',
   characters:team.map(b=>({characterId:b.characterId!,level:b.level,constellation:b.constellation,skillLevel:10})),
   motives:team.map(b=>({uid:'m'+b.slot,motiveId:b.motiveId!,refinement:b.motiveRefinement})),
   revelations:team.map(b=>({uid:'r'+b.slot,revelationId:b.revelationId!,studyLevels:b.revelationStudyLevels,research:b.revelationResearch})),
   availableSuitIds:[],exactGears:team.flatMap(b=>getEquippedGear(b).map(g=>({uid:'g'+b.slot+g.id,gearId:g.id,refinement:g.refinement})))}
 expect(inventoryIssue(team,box)).toBeUndefined()
 const spare=structuredClone(box)
 spare.exactGears[0].uid=spare.exactGears[1].uid
 expect(inventoryIssue(team,spare)).toMatch(/行装/)
 box.exactGears[2].refinement=5
 expect(inventoryIssue(team,box)).toMatch(/行装/)
})
