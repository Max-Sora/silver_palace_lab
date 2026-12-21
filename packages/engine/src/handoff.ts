import { ACTION_MAP, CHARACTER_MAP } from './catalog'
import { buildVisualTimeline, calculationTickFromVisual, getEarliestVisualStart, getForegroundReleaseTicks, isActionDurationEstimated } from './timelineTiming'
import type { FormulaConfig, RotationStep, TimelineResult } from './types'

/** Advice only. This derives input timing, not player reaction time or a hidden hitbox. */
export function switchInstructions(timeline: TimelineResult, initialSlot = 0,
    context?: { steps: RotationStep[]; config: FormulaConfig }) {
  const rows = []
  let previous: typeof timeline.events[number] | undefined
  let from = initialSlot
  for (const [index, ev] of timeline.events.entries()) {
    if (from !== ev.slot) {
      const to = ev.slot
      const next = timeline.events.slice(index + 1).find(item => item.slot === from)
      const entry = ev.visualStartTick ?? ev.startTick
      const until = next?.visualStartTick ?? next?.startTick ?? timeline.visualTotalTicks ?? timeline.totalTicks
      const old = previous && ACTION_MAP.get(previous.actionId)
      const start = previous && (previous.visualStartTick ?? previous.startTick)
      const layout = context && buildVisualTimeline(context.steps.slice(0, index), context.config, initialSlot)
      const rawRelease = old && previous && start !== undefined
        ? start + getForegroundReleaseTicks(old, previous.durationTicks) : undefined
      const action = ACTION_MAP.get(ev.actionId)!
      // Never present the first raw coaxial frame as an actionable switch. Include the outgoing mask,
      // switch cooldown and the incoming member's own animation. Resource legality is checked separately.
      const earliest = layout ? getEarliestVisualStart(layout, to, 0, true, action) : rawRelease
      const unknown = !old || isActionDurationEstimated(old) || !!old.switchTimingEstimated ||
        !layout || earliest == null || earliest > entry ||
        !(old.locksForeground || old.skillType === 'Ultimate' || old.skillType === 'Execution' ||
          old.foregroundReleaseTicks !== undefined || old.coaxialWindows?.length)
      const release = unknown ? undefined : earliest
      const weapon = CHARACTER_MAP.get(ev.characterId)?.weaponResource
      const names = { primary: weapon?.name, secondary: weapon?.secondaryName, auxiliary: weapon?.auxiliaryName,
        reserve: weapon?.reserveName }
      const requirements = (action.weaponResources ?? []).filter(r => r.min != null || r.max != null || r.maxExclusive != null)
        .map(r => [names[r.track] || '额外资源', r.min != null && '≥' + r.min, r.max != null && '≤' + r.max,
          r.maxExclusive != null && '<' + r.maxExclusive].filter(Boolean).join(' '))
      const early = previous !== undefined && ev.startTick < previous.endTick
      const direct = timeline.events.slice(0, index).flatMap(item =>
        (item.directHits ?? []).filter(h => (h.sourceSlot ?? item.slot) === from && h.visualTick > entry &&
          (next ? h.visualTick < until : h.visualTick <= until) && h.tick <= timeline.totalTicks))
      const prior = new Set(timeline.events.slice(0, index).map(e => e.stepId))
      const echoes = timeline.resonances.filter(r => r.slot === from && prior.has(r.stepId))
        .flatMap(r => r.hits.filter(h => h.visualTick > entry && (next ? h.visualTick < until : h.visualTick <= until) && h.tick <= timeline.totalTicks))
      rows.push({
        index, stepId: ev.stepId, from, to, entry, battle: ev.startTick,
        last: previous?.shortName, first: ev.shortName, returnKey: next?.shortName, returnTick: next?.visualStartTick ?? next?.startTick,
        chain: ev.reactorPayment, ult: ev.ultBefore, cost: action.ultCost, requirements,
        inputKey: action.inputKey, previousInput: old?.inputKey, returnInput: next && ACTION_MAP.get(next.actionId)?.inputKey,
        ammo: ev.ammoSpent, chainCost: action.reactorCost,
        release: !unknown ? release : undefined, releaseInBattle: !unknown && release != null
          ? calculationTickFromVisual(release, timeline.timeStopIntervals) : undefined,
        windows: !unknown && start != null ? old?.coaxialWindows : undefined, start,
        unknown, early, backgroundHits: direct.length, echoes: echoes.length,
        damage: [...direct, ...echoes].reduce((sum, h) => sum + h.damage, 0),
        warning: ev.warnings[0],
      })
    }
    from = ev.slot
    previous = ev
  }
  return rows
}
