import { reviewRotation, type FormulaConfig, type ReviewInput, type RotationStep } from '@sp-lab/engine'

/** Accumulate on the display clock, then round the cumulative shift, never the per-press increment. */
export function delayedSteps(steps: RotationStep[], kind: 'all' | 'switch', ms: 50 | 100, round: 'floor' | 'ceil') {
  let presses = 0
  return steps.map((s, i) => {
    if (i && (kind === 'all' || s.slot !== steps[i - 1].slot)) presses++
    return { ...s, startTick: s.startTick + Math[round](presses * ms / 100) }
  })
}

export function rehearse(input: ReviewInput, config: FormulaConfig) {
  if (!input.rotationSettings.battleWindowTicks) throw new Error('请先切换到固定时长')
  const base = reviewRotation(input, config)
  if (!base.summary) throw new Error('请先修正原轴。' + base.issue?.message)
  return (['all', 'switch'] as const).flatMap(kind =>
    ([[50, 'floor'], [50, 'ceil'], [100, 'floor']] as const).map(([ms, round]) => {
      const steps = delayedSteps(input.steps, kind, ms, round)
      const { summary, issue } = reviewRotation({ ...input, steps }, config)
      const origin = issue?.step ? input.steps[issue.step - 1] : undefined
      return {
        kind, ms, round, dps: summary?.dps, issue, origin,
        late: issue?.message.includes('固定战斗窗口'),
      }
    }))
}
