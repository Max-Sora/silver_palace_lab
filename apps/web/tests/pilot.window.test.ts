import { describe, expect, test } from 'vitest'
import { ACTIONS_BY_CHAR, ENEMY_MAP, calculationTickFromVisual, replayRotation, reviewRotation,
  visualEndTickForBattleDuration } from '@sp-lab/engine'
import { config, example } from './pilot.fixture'

function sequence() {
  const input = example()
  const a2 = ACTIONS_BY_CHAR.get(input.team[0].characterId!)!.find(a => a.shortName === 'A2')!
  input.steps.push({ ...input.steps[0], id: 'second', startTick: 5, actionId: a2.id })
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
    for (const end of [4, 5]) {
      expect(at(end).summary).toBeNull()
      expect(at(end).issue).toMatchObject({ step: 2, message: expect.stringMatching(/窗口/) })
    }
    const { timeline, summary } = at(6)
    expect(summary?.steps).toBe(2)
    expect(timeline.events[1].endTick).toBeGreaterThan(6)
    expect(timeline.snapshots.at(-1)?.tick).toBe(6)
    expect(timeline.totalTicks).toBe(6)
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
