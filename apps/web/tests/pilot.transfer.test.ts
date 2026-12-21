import { describe, expect, test } from 'vitest'
import { ACTIONS_BY_CHAR, CHARACTER_MAP, fixedWindow, reviewRotation, switchInstructions } from '@sp-lab/engine'
import { encodeShareCode, decodeShareCode } from '../src/storage/shareCode'
import { checkPage, inspectPlan, keyMaterial, verifyFile } from '../src/storage/teamReview'
import { config, example } from './pilot.fixture'

function four() {
  const q = example()
  const start = Object.fromEntries(q.team.map(({ characterId }) => [
    characterId!, { ultimate: CHARACTER_MAP.get(characterId!)!.ultMax, reactor: 0 },
  ]))
  q.rotationSettings = fixedWindow(100, start)
  q.steps = q.team.map(({ characterId }, slot) => ({
    id: 'step_' + slot, slot, startTick: 0, timeBasis: 'display',
    actionId: ACTIONS_BY_CHAR.get(characterId!)!.find(a => a.skillType === 'Ultimate')!.id,
  }))
  return q
}

const rules = 'test-version'
const label = { driver: 3, opening: 100, plans: 1, route: 'regular', method: 'test', source: 'test' } as const
async function fixture() {
  const input = four()
  const material = new TextEncoder().encode(keyMaterial(rules, label.driver, input))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', material))
  const key = Array.from(hash, x => x.toString(16).padStart(2, '0')).join('')
  const { row, summary } = inspectPlan(input, label, key)
  return { row, file: { rules, input, summary, driver: label.driver, key } }
}

describe('offline pilot and share exchange', () => {
  test('keeps simultaneous operation order, display ticks, settings and every resource snapshot on SP1 round trip', async () => {
    const input = four()
    const code = await encodeShareCode({ ...input, title: 'Same tick', description: '' }, '')
    const item = await decodeShareCode(code, config)
    expect(item).toMatchObject(input)
    const before = reviewRotation(input, config)
    const after = reviewRotation({ ...item, rotationSettings: item.rotationSettings! }, config)
    expect(after.summary).toEqual(before.summary)
    expect(after.timeline).toEqual(before.timeline)
    expect(item.totalDamage).toBe(before.summary!.totalDamage)
    const hints = switchInstructions(after.timeline, 0, { config, steps: item.steps })
    expect(hints.map(h => [h.from, h.to, h.battle, h.entry])).toEqual([[0,1,0,0], [1,2,0,0], [2,3,0,0]])
    expect(hints.map(h => h.stepId)).toEqual(input.steps.slice(1).map(s => s.id))
  })

  test('cannot import a clipped, duplicated, underfunded or retimed share as a valid score', async () => {
    const send = (q: ReturnType<typeof four>) => encodeShareCode({ ...q, title: 'Invalid', description: '' }, '')
      .then(code => decodeShareCode(code, config))
    const q = four()
    q.steps[3].startTick = 100
    await expect(send(q)).rejects.toThrow(/第 4 步/)
    const dup = four()
    dup.steps[2].id = dup.steps[1].id
    await expect(send(dup)).rejects.toThrow()
    const low = four()
    low.rotationSettings.startResources![low.team[2].characterId!]!.ultimate = 0
    await expect(send(low)).rejects.toThrow(/第 3 步/)
    await expect(send({ ...four(), totalSeconds: 9 })).rejects.toThrow()
    await expect(decodeShareCode('SP1-not_a_valid_snapshot', config)).rejects.toThrow()
  })

  test('requires a matching input key, version, score, opening and driver before loading', async () => {
    const { row, file } = await fixture()
    const check = await verifyFile(file, row, rules)
    expect(check.summary).toEqual(file.summary)
    const input = four()
    input.steps[3].startTick = 20
    await expect(verifyFile({ ...file, input }, row, rules)).rejects.toThrow(/缓存键/)
    await expect(verifyFile(file, { ...row, dps: row.dps + 1 }, rules)).rejects.toThrow(/不一致/)
    await expect(verifyFile(file, row, 'different')).rejects.toThrow(/版本/)
    await expect(verifyFile(file, { ...row, opening: 0 }, rules)).rejects.toThrow(/能量/)
    expect(() => inspectPlan(file.input, { ...label, driver: 0 }, row.key)).toThrow(/站场/)
    expect(keyMaterial(rules, 3, file.input)).not.toBe(keyMaterial(rules, 2, file.input))
    expect(keyMaterial(rules, 3, file.input)).not.toBe(keyMaterial('other', 3, file.input))
  })

  test('rejects stale and incomplete summaries before any detail load', async () => {
    const { row } = await fixture()
    const page = { rules, rows: [row], count: 1, scenarios: 1, pages: 1, page: 1, pageSize: 3 }
    expect(checkPage(page, rules)).toEqual(page)
    expect(() => checkPage(page, 'different')).toThrow()
    expect(() => checkPage({ ...page, rows: [{ ...row, key: 'missing' }] }, rules)).toThrow()
    expect(() => checkPage({ ...page, rows: [{ ...row, members: [] }] }, rules)).toThrow()
    expect(() => checkPage({ ...page, pageSize: 25 }, rules)).toThrow()
  })
})
