import {expect,it} from 'vitest'
import {createDefaultFormulaConfig,reviewRotation,withTeamStudy,type ReviewInput} from '@sp-lab/engine'
import '../src/storage/legacyEquipment'
import {controlReplays} from '../src/storage/gearAttribution'
import {chosenEdits,finishGear} from '../src/storage/finishGear'
import type {JointSnapshot} from '../src/storage/rosterBoard'
import fixture from './fixtures/d21-restore-on-replan.json'

it('keeps the fixed-axis motives but restores the original pair on the faster D21 replay',()=>{
  const input=structuredClone(fixture.input) as ReviewInput
  const config=createDefaultFormulaConfig(),slot=fixture.driver
  const q={input,config,slot,scope:'theory' as const}
  const frozen={...structuredClone(fixture.raw),personal:[]} as JointSnapshot
  const initial=withTeamStudy(q,frozen.team.edits)
  const stock=frozen.paired.runs[0],after=frozen.paired.runs[1]
  const winning={...input,team:initial,steps:frozen.paired.steps[after.selected]}
  const before=reviewRotation(winning,config).summary!
  expect(before.totalDamage).toBe(after.grid[after.selected].score!.damage)
  const reverse=controlReplays(q,winning).find(c=>c.key==='motive')!
  expect(reverse.damage!).toBeGreaterThan(before.totalDamage)
  const result=finishGear(q,structuredClone(frozen))
  expect(result.paired.steps).toEqual(frozen.paired.steps)
  expect(result.paired.runs[0]).toEqual(stock)
  expect(result.paired.runs[1].calls).toBe(after.calls)
  expect(result.team).toEqual(frozen.team)
  expect(result.pick).toBe(1)
  const published=JSON.parse(JSON.stringify(result)) as JointSnapshot
  const team=withTeamStudy(q,chosenEdits(published))
  const candidate={...winning,team}
  const actual=reviewRotation(candidate,config)
  expect(team.map(v=>v.motiveId)).toEqual(input.team.map(v=>v.motiveId))
  expect(actual.summary?.totalDamage).toBe(reverse.damage)
  expect(actual.summary!.totalDamage-before.totalDamage).toBe(2187)
  for(const c of controlReplays(q,candidate)) if(c.damage!=null) expect(c.damage).toBeLessThanOrEqual(actual.summary!.totalDamage)
  expect(verifiedDamage(q,result,0)).toBe(frozen.team.score.damage)
  expect(()=>finishGear(q,result)).toThrow('已完成同轴复查')
})

function verifiedDamage(q:{input:ReviewInput;config:ReturnType<typeof createDefaultFormulaConfig>;slot:number;scope:'theory'}, j:JointSnapshot, n:number) {
  const team=withTeamStudy(q,chosenEdits(j,n))
  return reviewRotation({...q.input,team,steps:j.paired.steps[n]},q.config).summary?.totalDamage
}
