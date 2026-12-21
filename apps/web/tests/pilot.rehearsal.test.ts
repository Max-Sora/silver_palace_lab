import { expect, test } from 'vitest'
import { fixedWindow } from '@sp-lab/engine'
import { delayedSteps, rehearse } from '../src/storage/rehearsal'
import { config, example } from './pilot.fixture'

test('brackets cumulative half-tick lag, starting with the second press', () => {
  const steps = [0, 0, 2, 3, 3].map((slot, i) => ({ ...example().steps[0], id: String(i), slot }))
  const t = (kind: 'switch' | 'all', ms: 50 | 100, round: 'ceil' | 'floor') =>
    delayedSteps(steps, kind, ms, round).map(x => x.startTick)
  expect(t('all', 50, 'floor')).toEqual([0,0,1,1,2])
  expect(t('all', 50, 'ceil')).toEqual([0,1,1,2,2])
  expect(t('switch', 50, 'ceil')).toEqual([0,0,1,1,1])
  expect(t('switch', 100, 'floor')).toEqual([0,0,1,2,2])
  expect(steps.every(s => s.startTick === 0)).toBe(true)
})

test('points to the original input on a failed delay without scoring a shortened route', () => {
  const input = example()
  input.rotationSettings = fixedWindow(100)
  input.steps.push({ ...input.steps[0], id: 'last', startTick: 99 })
  const a = rehearse(input, config)
  expect(a).toHaveLength(6)
  expect(a[2].dps).toBeUndefined()
  expect(a[2].origin?.id).toBe('last')
  expect(a[2].late).toBe(true)
  expect(a[5].dps).toBeGreaterThan(0)
  expect(input.steps[1].startTick).toBe(99)
  input.steps[1].startTick++
  expect(() => rehearse(input, config)).toThrow(/原轴/)
})
