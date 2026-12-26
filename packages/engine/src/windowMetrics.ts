import { ACTION_MAP, SWITCH_CHARACTER_ACTION_ID } from './catalog'
import { getForegroundReleaseTicks, isActionDurationEstimated } from './timelineTiming'
import { rotationReviewScore } from './rotationReview'
import type { RotationSettings, RotationStartResources, RotationStep, TimelineResult } from './types'

export function fixedWindow(battleTicks: number, startResources?: RotationStartResources): RotationSettings {
  if (!Number.isInteger(battleTicks) || battleTicks < 1 || battleTicks > 1800) throw new Error('固定战斗时长超出范围')
  return { mode: 'single', executionClock: true, battleWindowTicks: battleTicks,
    ...(startResources && { startResources }) }
}

/** Field time is measured between accepted inputs. Waiting time belongs to the active slot. */
export function measureInputs(timeline: TimelineResult, initialSlot = 0) {
  const field = [0, 0, 0, 0], casts = [0, 0, 0, 0]
  const firstUltimate: Array<number | null> = [null, null, null, null]
  let slot = initialSlot, tick = 0, switches = 0, sensitive = 0, estimated = 0
  let overlap = 0, skills = 0, ultimates = 0, execution = 0
  let previous: TimelineResult['events'][number] | undefined
  for (const ev of timeline.events) {
    const action = ACTION_MAP.get(ev.actionId)!
    field[slot] += Math.max(0, ev.startTick - tick)
    if (slot !== ev.slot) {
      switches++
      if (previous && ev.startTick < previous.endTick) {
        overlap++
        const from = ACTION_MAP.get(previous.actionId)!
        const release = getForegroundReleaseTicks(from, previous.durationTicks)
        if (ev.startTick - previous.startTick <= release + 1) sensitive++
      }
    }
    if (previous && (ev.visualStartTick ?? ev.startTick) - (previous.visualStartTick ?? previous.startTick) <= 1) sensitive++
    slot = ev.slot
    if (action.id!==SWITCH_CHARACTER_ACTION_ID) casts[slot]++
    tick = ev.startTick
    if (isActionDurationEstimated(action) || action.switchTimingEstimated || action.hitTimingEstimated) estimated++
    if (ev.skillType === 'SelfSkill') skills++
    if (ev.skillType === 'Ultimate') {
      firstUltimate[slot] ??= tick
      ultimates++
    }
    // Execution-origin resonance is credited only to resonance. Never add total event damage twice.
    if (ev.skillType === 'Execution') execution += ev.breakdown.expectedDamage
    previous = ev
  }
  field[slot] += Math.max(0, timeline.totalTicks - tick)
  return { casts, field, switches, sensitive, estimated, overlap, skills, ultimates, firstUltimate, execution }
}

export function describeWindow(t: TimelineResult, initialSlot = 0) {
  const stats = measureInputs(t, initialSlot)
  return { ...rotationReviewScore(t), ...stats, stunWindowDamage: t.stunWindowDamage,
    directWithoutExecution: t.directDamage - stats.execution, damageBySlot: t.slotDamage }
}

export type WindowSummary = ReturnType<typeof describeWindow>
export interface WindowPlan {
  steps: RotationStep[]
  score: WindowSummary
}

export function byDamage(a: WindowPlan, b: WindowPlan) {
  return b.score.totalDamage - a.score.totalDamage || byEase(a, b)
}

export function byEase(a: WindowPlan, b: WindowPlan) {
  return a.score.switches - b.score.switches || a.steps.length - b.steps.length ||
    a.score.sensitive - b.score.sensitive || b.score.totalDamage - a.score.totalDamage
}
