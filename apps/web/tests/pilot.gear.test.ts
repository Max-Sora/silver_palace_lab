import { expect, test } from 'vitest'
import {
  ACTIONS_BY_CHAR, REVELATION_MAP, evaluateGear, fixedWindow, gearChoices, gearIssue, gearPair,
  getEquippedGear, getStandardRevelation, inventoryIssue, optimizeWindowGear, rankWindowGear, reviewRotation,
  shortlistGear, withGear, type GearChoice, type PlayerBoxSnapshot, type WindowGearInput,
} from '@sp-lab/engine'
import { config, example } from './pilot.fixture'

const current: GearChoice = { kind: 'current', label: '原装', id: 'current', patch: {} }
function query(): WindowGearInput {
  const input = example()
  for (const b of input.team) b.revelationStudyLevels = [3, 0, 0]
  input.rotationSettings = fixedWindow(100)
  return { input, slot: 0, config, scope: 'theory' }
}

function exact({ input: { team } }: WindowGearInput): PlayerBoxSnapshot {
  return {
    id: 'test', name: 'exact', updatedAt: '', schemaVersion: 1, mode: 'exact', importSource: 'manual',
    characters: team.map(b => ({ characterId: b.characterId!, level: b.level, constellation: b.constellation, skillLevel: 10 })),
    motives: team.map(b => ({ uid: 'm' + b.slot, motiveId: b.motiveId!, refinement: b.motiveRefinement })),
    revelations: team.map(b => ({ uid: 'r' + b.slot, revelationId: b.revelationId!,
      studyLevels: b.revelationStudyLevels, research: b.revelationResearch })),
    availableSuitIds: [],
    exactGears: team.flatMap(b => getEquippedGear(b).map(p => ({
      uid: b.slot + p.id, gearId: p.id, refinement: p.refinement,
    }))),
  }
}

test('owned mode requires distinct real copies and preserves study, sockets, rarity and substats', () => {
  const q = query()
  const [b] = q.input.team
  b.revelationResearch = [{ id: 'critDmg', level: 0 }]
  q.scope = 'owned'
  q.box = exact(q)
  expect(gearIssue(q, current)).toBeUndefined()
  const view = structuredClone(q.box)
  view.exactGears.pop()
  expect(inventoryIssue(q.input.team, view)).toContain('行装')
  const duplicate = structuredClone(q.box)
  duplicate.revelations[1].uid = duplicate.revelations[0].uid
  expect(inventoryIssue(q.input.team, duplicate)).toContain('启示')
  q.box.motives[0].refinement++
  expect(gearIssue(q, current)).toContain('动机')
  q.box = exact(q)
  const lower = getStandardRevelation(b.revelationId!, 3)!
  const candidate: GearChoice = { id: 'owned', label: lower.name, kind: 'book',
    patch: { revelationId: lower.id, revelationStudyLevels: [1, 0, 0], revelationResearch: [] } }
  expect(gearIssue(q, candidate)).toContain('启示')
  q.box.revelations.push({ uid: 'low', revelationId: lower.id, studyLevels: [1, 0, 0], research: [] })
  expect(gearIssue(q, candidate)).toBeUndefined()
  const choices = gearChoices(q, rankWindowGear(q)).filter(c => c.kind === 'book' && !c.blocked)
  expect(choices.map(c => c.patch.revelationId)).toContain(lower.id)
  expect(choices.find(c => c.patch.revelationId === lower.id)?.patch.revelationStudyLevels).toEqual([1, 0, 0])
  candidate.patch.revelationResearch = b.revelationResearch
  expect(gearIssue(q, candidate)).toContain('启示')
  q.scope = 'theory'
  expect(gearIssue(q, candidate)).toContain('五星')
  q.scope = 'recorded'
  expect(gearIssue(q, candidate)).toContain('星级')
}, 20000)

test('theory cannot mint a socket, a talent, a profession or an extra catalyst', () => {
  const q = query()
  const check = (patch: GearChoice['patch']) => gearIssue(q, { ...current, patch })
  expect(check({ revelationResearch: [{ id: 'critRate', level: 0 }] })).toContain('槽')
  expect(check({ revelationStudyLevels: [5, 0, 0] })).toContain('研读')
  expect(check({ constellation: 6 })).toContain('替换')
  expect(check({ motiveId: '12053001' })).toContain('不兼容')
  expect(gearIssue(q, { ...current, catalysts: [['21501029'], [], [], []] })).toContain('前置')
  expect(gearIssue(q, { ...current, catalysts: [['21501018'], ['21501018'], [], []] })).toContain('重复')
  q.config = { ...config, maxTeamCatalystPower: 3 }
  expect(gearIssue(q, { ...current, catalysts: [['21501018', '21501019'], ['21501020'], [], []] })).toContain('功率')
})

test('one activation on three allies is counted once, with no change to damage', () => {
  const q = query()
  q.slot = 1
  Object.assign(q.input.team[1], { characterId: '1505', motiveId: '12056002' })
  const chain = ACTIONS_BY_CHAR.get('1505')!.find(a => a.skillType === 'ChainSkill')!
  q.input.steps = [{ ...q.input.steps[0], actionId: chain.id, slot: 1 }]
  const missing = evaluateGear(q, current)
  expect(missing.problem).toContain('第 1 步')
  expect(missing.score).toBeUndefined()
  q.input.rotationSettings = fixedWindow(100, { '1001': { reactor: 100 } })
  const raw = reviewRotation(q.input, q.config)
  const result = evaluateGear(q, current)
  expect(raw.timeline.buffSpans.filter(b => b.id.startsWith('motive_12056002_'))).toHaveLength(3)
  expect(result.triggers).toBe(1)
  expect(result.uptime).toBe(1)
  expect(result.score?.totalDamage).toBe(raw.summary?.totalDamage)
})

test('screened rotation work includes mixed gear, retains G0 and verifies all four joint outcomes', () => {
  const q = query()
  q.input.team[0].revelationResearch = [{ id: 'critDmg', level: 0 }]
  const before = JSON.stringify(q.input)
  const fast = rankWindowGear(q)
  const pool = gearChoices(q, fast)
  const pick = shortlistGear(q, pool)
  const motive = pick.find(c => c.kind === 'motive')!
  const book = pick.find(c => c.kind === 'book')!
  expect(pick.some(c => c.kind === 'mixed')).toBe(true)
  expect(pick.some(c => c.kind === 'note')).toBe(true)
  expect(pool.filter(c => c.kind === 'book').every(c => REVELATION_MAP.get(c.patch.revelationId!)?.rarity === 5)).toBe(true)
  const grid = optimizeWindowGear({ ...q, choices: [motive, book, gearPair(motive, book)], budget: 10 })
  expect(grid.rows).toHaveLength(4)
  expect(grid.rounds).toBeLessThanOrEqual(2)
  expect(grid.baseline.fixed.score?.dps).toBe(fast.baselineDps)
  expect(grid.calls).toBeLessThanOrEqual(grid.rounds * grid.budget * 4)
  expect(grid.crossChecks).toBe(4 * grid.rounds)
  expect(grid.best.planned.score!.totalDamage).toBe(Math.max(...grid.rows.map(r => r.planned.score!.totalDamage)))
  for (const row of grid.rows) {
    const team = withGear(q.input.team, q.slot, row.choice)
    expect(row.planned.score!.totalDamage).toBeGreaterThanOrEqual(row.fixed.score!.totalDamage)
    expect(row.independent).toBeDefined()
    const replay = reviewRotation({ ...q.input, team, steps: row.planned.steps! }, q.config)
    expect(replay.summary?.totalDamage).toBe(row.planned.score?.totalDamage)
  }
  expect(JSON.stringify(q.input)).toBe(before)
}, 20000)

test('worker serialization does not transfer old notes or refinements onto an unrefined copy', () => {
  const q = query()
  const b = q.input.team[0]
  b.gearRefinements = { 头部: 4 }
  b.revelationResearch = [{ id: 'critDmg', level: 0 }]
  const swap: GearChoice = { id: 'copy', kind: 'pair', label: 'copy',
    patch: { revelationId: b.revelationId, revelationResearch: undefined,
      gearIds: getEquippedGear(b).map(p => p.id), gearRefinements: undefined } }
  const [updated] = withGear(q.input.team, 0, JSON.parse(JSON.stringify(swap)))
  expect(updated.gearRefinements).toBeUndefined()
  expect(updated.revelationResearch).toBeUndefined()
  expect(gearIssue(q, swap)).toContain('槽')
})
