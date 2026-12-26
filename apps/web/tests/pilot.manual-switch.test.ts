import { expect, it, vi } from 'vitest'
// URL is supplied by the production Vite plugin. The editor previews synchronously in the actual engine.
vi.mock('virtual:engine-worker-url', () => ({ default: 'about:blank' }))
import { createDefaultMemberBuild, getHudStateAtTick, SWITCH_CHARACTER_ACTION_ID } from '@sp-lab/engine'
import { useLabStore } from '../src/composables/useLabStore'

it('previews a still-active teammate, preserves the outgoing reactor, and undoes the marker', () => {
  const store = useLabStore()
  store.team.value = ['1009', '1501', '1502', '1003'].map((id, slot) => createDefaultMemberBuild(slot, id))
  store.rotationSettings.value = { mode: 'single', battleWindowTicks: 600, startResources: { '1501': { reactor: 100 } } }
  store.steps.value = [
    { slot: 0, id: 'lisa', actionId: '1009_10093011_SelfSkill', startTick: 0, timeBasis: 'display' },
    { slot: 1, id: 'ashley', actionId: '1501_15011011_BasicAttack', startTick: 2, timeBasis: 'display' },
  ]
  const before = store.timelineResult.value
  expect(before.warnings).toEqual([])
  expect(store.manualSwitchWarning(0, 2)).toContain('其他角色')
  expect(store.manualSwitchWarning(0, 6)).toContain('切人冷却中')
  expect(store.manualSwitchWarning(0, 7)).toBeUndefined()
  expect(store.manualSwitchWarning(0, 600)).toContain('窗口')
  expect(store.manualSwitchWarning(0, before.events[0].visualEndTick!)).toContain('须先发动奇袭技')
  store.insertManualSwitch(0, 6)
  expect(store.steps.value).toHaveLength(2)
  store.insertManualSwitch(0, 7)
  store.insertManualSwitch(0, 7)
  const after = store.timelineResult.value
  expect(store.steps.value).toHaveLength(3)
  expect(after.warnings).toEqual([])
  expect(after.totalTicks).toBe(600)
  expect(after.events[0].directHits).toEqual(before.events[0].directHits)
  expect(after.events.at(-1)).toMatchObject({ actionId: SWITCH_CHARACTER_ACTION_ID, damage: 0 })
  expect(getHudStateAtTick(after,7)!.slotReactor[1]).toBe(100)
  store.undo()
  expect(store.steps.value).toHaveLength(2)
  store.redo()
  const marker = store.steps.value.at(-1)!
  expect(marker.actionId).toBe(SWITCH_CHARACTER_ACTION_ID)
  store.deleteSteps([marker.id])
  expect(store.steps.value).toHaveLength(2)
  expect(store.timelineResult.value.totalTicks).toBe(600)
})
