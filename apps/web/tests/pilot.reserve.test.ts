import { expect,it } from 'vitest'
import { reserveChoices } from '../src/storage/gearReserve'
import { runStudy } from '../src/storage/localStudy'
import profiles from '../src/data/jointProfiles.json'
import fixtures from './fixtures/transfer-regressions.json'
import { createDefaultFormulaConfig,gearIssue,gearKey,reviewRotation,withGear,obeysLocks,studyMember,
  REVELATION_MAP,type ReviewInput,type StudyRequest,type JointProfile } from '@sp-lab/engine'

const setup=(r:typeof fixtures[number]):StudyRequest=>({
  slot:r.slot,driverSlot:r.slot,scope:'theory',input:structuredClone(r.input) as ReviewInput,
  config:createDefaultFormulaConfig(),family:'archive',ceiling:4,profiles:profiles as JointProfile[],
})
const worst=fixtures.reduce((a,b)=>a.exact-a.fast>b.exact-b.fast?a:b)

// These are six formerly missed public lineups. Assertions apply to a driver at
// fixed timestamps with their motive, enchantments and three teammates locked.
it.each(fixtures)('replays a legal winner from the matrix for driver $actor on $id', row=>{
  const q=setup(row)
  const m=q.input.team[q.slot]
  expect(m.characterId).toBe(row.actor)
  const choices=reserveChoices({...q,locks:{note:true,motivation:true}})
  const keys=new Set<string>()
  const totals=choices.map(c=>{
    const saved=JSON.parse(JSON.stringify(c))
    expect(gearIssue(q,saved)).toBeUndefined()
    const team=withGear(q.input.team,q.slot,saved)
    const actor=team[q.slot]
    keys.add(gearKey(actor))
    expect(actor.motiveId).toBe(m.motiveId)
    expect(actor.gearRefinements).toEqual(m.gearRefinements)
    expect(actor.revelationResearch).toEqual(m.revelationResearch)
    expect(actor.revelationStudyLevels).toEqual(m.revelationStudyLevels)
    expect(REVELATION_MAP.get(actor.revelationId!)?.rarity).toBe(5)
    return reviewRotation({...q.input,team},q.config).summary?.totalDamage??-1
  })
  expect(keys.size).toBe(choices.length)
  expect(Math.max(...totals)).toBe(row.exact)
  expect(q.input).toEqual(row.input)
})
it('honors inventory, budget, level, native data and member-specific locks',()=>{
  const q=setup(worst)
  expect(reserveChoices({...q,scope:'owned'})).toEqual([])
  expect(reserveChoices({...q,family:'native'})).toEqual([])
  expect(reserveChoices({...q,depth:'exact'})).toEqual([])
  expect(reserveChoices({...q,locks:{book:true,gear:[true,true,true,true]}})).toEqual([])
  for(const [slot,m]of q.input.team.entries()){
    const open=reserveChoices({...q,slot,depth:'ally'})
    expect(open.length).toBeGreaterThan(0)
    for(const locks of [{gear:[true,false,false,false]},{book:true},{note:true,motivation:true}]){
      const opts={...q,slot,sameLevel:true,locks}
      const expected=open.filter(c=>obeysLocks(m,{...m,...c.patch},opts))
      expect(reserveChoices(opts)).toEqual(expected)
    }
  }
})
it('also uses the corrected frontier in a fresh browser request without editing the original',()=>{
  const q=setup(worst)
  const initial=studyMember(q)
  expect(initial.cross.score?.damage).toBe(worst.fast)
  const source={...q,contract:'reserve-regression',all:false,thorough:false,budget:8,seed:103}
  const study=runStudy({source})
  const personal=study.personal.find(x=>x.slot===q.slot)!
  expect(personal.cross.score?.damage).toBe(worst.exact)
  expect(personal.winner.score!.damage).toBeGreaterThanOrEqual(worst.exact)
  expect(study.team.score.damage).toBeGreaterThanOrEqual(personal.winner.score!.damage)
  expect(q.input).toEqual(worst.input)
},120000)
