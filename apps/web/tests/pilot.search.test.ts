import { expect, test } from 'vitest'
import { ACTIONS_BY_CHAR, ENEMY_MAP, inputKey, reviewRotation, searchBattleWindow, switchInstructions } from '@sp-lab/engine'
import { example, config } from './pilot.fixture'

function query() {
  const { team, enemyId } = example()
  return { team, enemy: ENEMY_MAP.get(enemyId)!, config, battleTicks: 65, seed: 37, budget: 100, diagnostics: true }
}

test('keeps the same deterministic frontier and returns legal fixed-window finishes under a replay cap', () => {
  const q = query()
  const a = searchBattleWindow(q)
  const b = searchBattleWindow(q)
  expect(a.best).toBeDefined()
  expect(a.best).toEqual(b.best)
  expect(a.calls).toBeLessThanOrEqual(q.budget)
  expect(a.calls).toBe(a.statistics.simulated)
  expect(a.statistics.generated).toBeGreaterThan(0)
  expect(a.statistics.pruned).toBeGreaterThan(0)
  expect(a.statistics.outside).toBeGreaterThan(0)
  expect(a.details && Object.keys(a.details).length).toBeGreaterThan(4)
  expect(a.best!.score.totalDamage).toBeGreaterThan(0)
  expect(a.regular!.score.totalDamage).toBeGreaterThanOrEqual(a.best!.score.totalDamage * 0.99)
  for (const p of [...a.top, a.regular!]) {
    const r = reviewRotation({ ...example(), team: q.team, steps: p.steps,
      totalSeconds: q.battleTicks / 10, rotationSettings: { mode: 'single', executionClock: true, battleWindowTicks: q.battleTicks } }, config)
    expect(r.summary?.totalDamage).toBe(p.score.totalDamage)
    expect(p.score.directWithoutExecution + p.score.execution + p.score.resonanceDamage).toBe(p.score.totalDamage)
    expect(p.score.field.reduce((s, v) => s + v, 0)).toBe(q.battleTicks)
    expect(switchInstructions(r.timeline)).toHaveLength(p.score.switches)
  }
}, 20000)

test('counts rejected seeds, preserves the locked prefix, and may stop without clipping a bad suffix', () => {
  const q = query()
  const [first] = example().steps
  const bad = [{ ...first, startTick: q.battleTicks }]
  const a = searchBattleWindow({ ...q, budget: 4, locked: [first], warmStarts: [bad, [first]] })
  expect(a.rejectedSeeds).toHaveLength(1)
  expect(a.best!.steps[0]).toEqual(first)
  const b = searchBattleWindow({ ...q, locked: bad })
  expect(b.best).toBeUndefined()
  expect(b.error).toContain('窗口')
  expect(inputKey([first])).not.toEqual(inputKey([{ ...first, detachAtRelease: true }]))
})

test('small finite grid reaches the exhaustive bound, and a partial grid never claims to be complete', () => {
  const q = query()
  const actions = q.team.slice(0, 2).flatMap(b => ACTIONS_BY_CHAR.get(b.characterId!)!
    .filter(a => ['A1', 'A2'].includes(a.shortName)).map(a => a.id))
  const grid = { actions, waits: [0], exhaustive: true }
  const options = { ...q, grid, battleTicks: 20, maxSteps: 3 }
  const exact = searchBattleWindow(options)
  expect(exact.exhaustive).toBe(true)
  expect(exact.distinct).toBeGreaterThan(4)
  expect(searchBattleWindow({ ...options, budget: 2 }).exhaustive).toBe(false)
  const limited = searchBattleWindow({ ...options, grid: { ...grid, exhaustive: false } })
  expect(limited.best?.score.totalDamage).toEqual(exact.best?.score.totalDamage)
})

test('checks opening resources and structural errors even on a warm-start cache hit', () => {
  const q = query()
  const id = q.team[0].characterId!
  expect(() => searchBattleWindow({ ...q, startResources: { [id]: { reactor: -1 } } })).toThrow(/资源/)
  expect(() => searchBattleWindow({ ...q, startResources: { absent: { ultimate: 100 } } })).toThrow(/资源/)
  const [a] = example().steps
  const b = { ...a, id: 'b', startTick: 40 }
  const result = searchBattleWindow({ ...q, warmStarts: [[a,b], [a,{ ...b, id: a.id }]], budget: 5 })
  expect(result.rejectedSeeds).toHaveLength(1)
  expect(result.rejectedSeeds[0]).toContain('无法表示')
})
