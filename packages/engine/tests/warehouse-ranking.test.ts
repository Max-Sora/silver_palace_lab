import { expect, it } from 'vitest'
import { createStarterPlayerBox, createDefaultFormulaConfig, getDefaultEnemy, simulateTimeline, visualEndTickForBattleDuration } from '../src'
import { runSearch } from './searchWorker'

it('optimizes Top-K teams & strategies from local player box in pure JS', async () => {
  const box = createStarterPlayerBox()
  const res = await runSearch('optimizeFromPlayerBox', {
    box,
    enemyId: 'thought_exp_max',
    lockedCharacterIds: ['1001'],
    bannedCharacterIds: [],
    targetDurationSec: 40,
    enforceUniqueGear: true,
    rotationPolicy: 'break',
    topK: 4,
    formulaConfig: createDefaultFormulaConfig(),
  })

  expect(res.candidates.length).toBeGreaterThan(0)
  expect(res.candidates.length).toBeLessThanOrEqual(4)
  // Locked character 1001 must appear in every candidate
  for (const c of res.candidates) {
    expect(c.team.some((m) => m.characterId === '1001')).toBe(true)
    expect(c.team.every(({ level }) => level === 60)).toBe(true)
    expect(c.strategy.id).toMatch(/^search_break(?:_|$)/)
    expect(c.timeline.totalSeconds).toBe(40)
    // The budget must survive promotion to a carry-field variant, including
    // optional ultimate insertions and the final replay with fitted gear.
    const config = createDefaultFormulaConfig()
    const replay = simulateTimeline(c.team, c.steps, getDefaultEnemy(), config,
      visualEndTickForBattleDuration(c.steps, config, 400))
    expect(replay.warnings).toEqual([])
    expect(replay.totalTicks).toBe(400)
    expect(replay.totalDamage).toBe(c.timeline.totalDamage)
    expect(c.stunCycleCompleted).toBeUndefined()
  }
  // Candidates are sorted by DPS descending
  for (let i = 1; i < res.candidates.length; i++) {
    expect(res.candidates[i - 1].timeline.dps).toBeGreaterThanOrEqual(res.candidates[i].timeline.dps)
  }
}, 540_000)
