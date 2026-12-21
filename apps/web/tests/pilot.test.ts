import { describe, expect, test } from 'vitest'
import { ACTIONS_BY_CHAR, CHARACTER_MAP, checkReviewTeam, reviewRotation } from '@sp-lab/engine'
import { example, config } from './pilot.fixture'

describe('four-slot transport', () => {
  test('scores only the supplied input, including explicit zero; leaves the formula alone', () => {
    const input = example()
    const actor = input.team[0].characterId!
    const max = CHARACTER_MAP.get(actor)!.ultMax
    const formula = structuredClone(config)
    for (const ultimate of [0, max]) {
      input.rotationSettings.startResources = { [actor]: { ultimate, reactor: 0 } }
      const result = reviewRotation(input, config)
      expect(result.timeline.snapshots[0].slotUlt[0]).toBe(ultimate)
      expect(result.summary?.totalTicks).toBe(100)
      expect(result.issue).toBeUndefined()
    }
    expect(config).toEqual(formula)
  })

  test('rejects reordered members, phantom nodes and illegal resource values', () => {
    const input = example()
    expect(() => checkReviewTeam([...input.team].reverse(), config)).toThrow()
    input.rotationSettings.startResources = { [input.team[0].characterId!]: { reactor: 101 } }
    expect(() => reviewRotation(input, config)).toThrow(/资源/)
    input.team[0].talentNodeIds = [99999]
    expect(() => checkReviewTeam(input.team, config)).toThrow(/天赋/)
  })

  test('never returns a score for an invalid suffix or silently retimes it', () => {
    const input = example()
    const ult = ACTIONS_BY_CHAR.get(input.team[0].characterId!)!.find(a => a.skillType === 'Ultimate')!
    input.rotationSettings.startResources = { [input.team[0].characterId!]: { ultimate: 0 } }
    input.steps.push({ ...input.steps[0], id: 'second', startTick: 20, actionId: ult.id })
    const before = structuredClone(input)
    const result = reviewRotation(input, config)
    expect(result.summary).toBeNull()
    expect(result.issue?.step).toBe(2)
    expect(input).toEqual(before)
    input.steps[0].durationTicksOverride = 1
    expect(() => reviewRotation(input, config)).toThrow(/第 1 步/)
  })
})

test('does not turn mixed gear into a complete set or allow excess refinement', () => {
  const team = example().team
  const b = team[0]
  b.suitPieceCount = 4
  b.gearIds = []
  expect(() => checkReviewTeam(team, config)).toThrow(/行装/)
  b.gearIds = undefined
  b.gearRefinements = { '项链': 6 }
  expect(() => checkReviewTeam(team, config)).toThrow(/精炼/)
  const m = example().team
  const wearer = m.find(a => CHARACTER_MAP.get(a.characterId!)?.profession === '凶手')!
  wearer.motiveId = '12044008'
  wearer.motiveRefinement = 1
  expect(() => checkReviewTeam(m, config)).not.toThrow()
  wearer.motiveRefinement = 2
  expect(() => checkReviewTeam(m, config)).toThrow(/动机/)
})
