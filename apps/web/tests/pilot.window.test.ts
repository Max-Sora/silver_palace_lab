import { describe, expect, test } from 'vitest'
import { ACTIONS_BY_CHAR, ENEMY_MAP, calculationTickFromVisual, replayRotation, reviewRotation, searchBattleWindow,
  visualEndTickForBattleDuration } from '@sp-lab/engine'
import { config, example } from './pilot.fixture'

function sequence(handoff = 6) {
  const input = example()
  const a2 = ACTIONS_BY_CHAR.get(input.team[0].characterId!)!.find(a => a.shortName === 'A2')!
  input.steps.push({ ...input.steps[0], id: 'second', startTick: handoff, actionId: a2.id })
  return input
}
function at(ticks: number) {
  const input = sequence()
  input.totalSeconds = ticks / 10
  input.rotationSettings.battleWindowTicks = ticks
  return reviewRotation(input, config)
}

describe('battle-clock cutoff', () => {
  test('rejects starts at and after the cutoff, allows a legal tail beyond it', () => {
    for (const end of [4, 5, 6]) {
      expect(at(end).summary).toBeNull()
      expect(at(end).issue).toMatchObject({ step: 2, message: expect.stringMatching(/窗口/) })
    }
    // The updated display window still locks the Detective at tick 5.
    expect(reviewRotation(sequence(5),config).issue).toMatchObject({step:2,message:expect.stringMatching(/动作尚未结束/)})
    const { timeline, summary } = at(7)
    expect(summary?.steps).toBe(2)
    expect(timeline.events[1].endTick).toBeGreaterThan(7)
    expect(timeline.snapshots.at(-1)?.tick).toBe(7)
    expect(timeline.totalTicks).toBe(7)
  })

  test('counts hits one tick before and on the boundary, defers later hits, preserves original offsets', () => {
    const full = at(12).timeline.events[1].directHits!
    expect(full.length).toBeGreaterThanOrEqual(2)
    const finalHit = full.at(-1)!
    for (const delta of [-1, 0, 1]) {
      const ticks = finalHit.tick + delta
      const { timeline } = at(ticks)
      expect(timeline.events[1].directHits?.map(h => h.tick)).toEqual(full.filter(h => h.tick <= ticks).map(h => h.tick))
      expect(timeline.totalTicks).toBe(ticks)
      expect(timeline.dps).toBe(Math.round(timeline.totalDamage / (ticks / 10)))
    }
    expect(at(finalHit.tick).timeline.directDamage - at(finalHit.tick - 1).timeline.directDamage).toBe(finalHit.damage)
  })

  test('settles an idle ending to a fixed denominator, without applying repeatability or kill rules', () => {
    const { team, steps, enemyId } = sequence()
    const enemy = ENEMY_MAP.get(enemyId)!
    for (const ticks of [275, 600]) {
      const fixed = replayRotation(team, steps, enemy, config, 0, { mode: 'single', battleWindowTicks: ticks })
      const native = replayRotation(team, steps, enemy, config, ticks, { mode: 'single' })
      expect(fixed).toEqual(native)
      expect(fixed.rotationBalance).toBeUndefined()
      expect(fixed.enemyKill).toBeUndefined()
    }
    expect(() => replayRotation(team, steps, enemy, config, 0, { mode: 'repeatable', battleWindowTicks: 100 })).toThrow()
    expect(() => replayRotation(team, steps, enemy, config, 0, { mode: 'single', stopAtKill: true, battleWindowTicks: 100 })).toThrow()
  })

  test('requires the slide handoff before idling but still expands that prefix', () => {
    const input = example()
    Object.assign(input.team[0], { characterId: '1004', motiveId: null })
    const slide = '1004_10044001_switch_SelfSkill'
    input.steps[0].actionId = slide
    const fixed = (ticks: number) => reviewRotation({ ...input, totalSeconds: ticks / 10,
      rotationSettings: { ...input.rotationSettings, battleWindowTicks: ticks } }, config)
    expect(fixed(3).summary?.totalDamage).toBeGreaterThan(0)
    for (const ticks of [4, 5, 100]) {
      expect(fixed(ticks).issue).toMatchObject({ step: 1, message: expect.stringContaining('须衔接队友') })
      expect(fixed(ticks).summary).toBeNull()
    }
    const a1 = ACTIONS_BY_CHAR.get(input.team[1].characterId!)!.find(a => a.shortName === 'A1')!.id
    const result = searchBattleWindow({ team: input.team, enemy: ENEMY_MAP.get(input.enemyId)!, config,
      locked: input.steps, warmStarts: [input.steps], battleTicks: 10, budget: 20, maxSteps: 2,
      grid: { actions: [a1], waits: [0, 1, 2], exhaustive: true } })
    expect(result.rejectedSeeds[0]).toMatch(/须衔接队友/)
    expect(result.top.map(p => p.steps.at(-1)?.startTick).sort()).toEqual([3, 4])
    for (const p of result.top) expect(p.steps.map(s => s.slot)).toEqual([0, 1])
    input.steps.push({ ...input.steps[0], slot: 1, id: 'late', actionId: a1, startTick: 5 })
    expect(fixed(10).issue?.message).toContain('已错过')
  })

  test('a leap shortened for another leap cannot be scored as a natural landing', () => {
    const input = example()
    Object.assign(input.team[0], { characterId: '1505', motiveId: null })
    input.rotationSettings.battleWindowTicks = 100
    input.steps[0].actionId = '1505_15052010_continue_SelfSkill'
    expect(reviewRotation(input, config).issue?.message).toContain('跃击续接')
    input.steps.push({ ...input.steps[0], id: 'land', startTick: 16, actionId: '1505_15052010_highlight_SelfSkill' })
    expect(reviewRotation(input, config).issue).toBeUndefined()
  })

  test('does not use visual ticks as the battle cutoff', () => {
    const input = example()
    const ult = ACTIONS_BY_CHAR.get(input.team[1].characterId!)!.find(a => a.skillType === 'Ultimate')!
    // A zero-duration ultimate alone does not pause the battle clock. Cover another actor's tail.
    input.steps.push({ ...input.steps[0], slot: 1, id: 'cover', startTick: 2, actionId: ult.id })
    input.rotationSettings.battleWindowTicks = 100
    const result = reviewRotation(input, config)
    expect(result.issue).toBeUndefined()
    const display = visualEndTickForBattleDuration(input.steps, config, 100)
    expect(result.timeline.visualTotalTicks).toBe(display)
    expect(display).toBeGreaterThan(100)
    expect(calculationTickFromVisual(display, result.timeline.timeStopIntervals)).toBe(100)
  })
})
