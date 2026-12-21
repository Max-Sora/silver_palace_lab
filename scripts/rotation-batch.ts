/** Offline JSON Lines. No upload, filesystem paths, formula overrides or reference scores. */
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import {
  ENEMY_MAP, checkReviewTeam, configForRotation, createDefaultFormulaConfig, reviewRotation,
  searchRotationCandidates, searchTeamRotations, searchBattleWindow, toVisualRotationSteps, type ReviewInput, type RotationStep,
} from '../packages/engine/src'

type Task = {
  id: string
  scenario: Omit<ReviewInput, 'steps'>
} & ({ op: 'replay'; steps: RotationStep[]; details?: boolean } | { op: 'search' } | {
  op: 'window'
  budget: number
  seed?: number
  driverSlot?: number
  requireAll?: boolean
  tolerance?: number
  diagnostics?: boolean
  warmStarts?: RotationStep[][]
  locked?: RotationStep[]
})

function run(task: Task) {
  const config = createDefaultFormulaConfig()
  const { scenario } = task
  const { team, enemyId, rotationSettings, totalSeconds } = scenario
  if (task.op === 'replay') {
    const { issue, timeline, summary } = reviewRotation({ ...scenario, steps: task.steps }, config)
    if (issue) return { issue, summary: null }
    const trace = createHash('sha256').update(JSON.stringify([timeline.events, timeline.snapshots,
      timeline.resonances, timeline.buffSpans, timeline.timeStopIntervals])).digest('hex')
    return { summary, trace, timeline: task.details ? timeline : undefined }
  }
  if (task.op === 'window') {
    const enemy = ENEMY_MAP.get(enemyId)
    const ticks = rotationSettings.battleWindowTicks
    if (!enemy || 'steps' in task || 'steps' in scenario || !ticks || rotationSettings.mode !== 'single' ||
        rotationSettings.stopAtKill || !rotationSettings.executionClock || ticks !== totalSeconds * 10) {
      throw new Error('必须指定固定窗、战斗计时与一致时长，历史候选请用 warmStarts')
    }
    checkReviewTeam(team, config)
    const plans = searchBattleWindow({ team, enemy, config, battleTicks: ticks,
      startResources: rotationSettings.startResources, budget: task.budget, seed: task.seed,
      driverSlot: task.driverSlot, requireAll: task.requireAll, tolerance: task.tolerance,
      warmStarts: task.warmStarts, locked: task.locked, diagnostics: task.diagnostics })
    // Ease selection can be outside the damage top eight. Check both lanes.
    const selected = new Set(plans.top)
    if (plans.regular) selected.add(plans.regular)
    for (const plan of selected) {
      const replay = reviewRotation({ ...scenario, steps: plan.steps }, config)
      if (!replay.summary || replay.summary.totalDamage !== plan.score.totalDamage) throw new Error('最终候选复核失败')
    }
    return plans
  }
  if (task.op !== 'search' || 'steps' in scenario || 'steps' in task) throw new Error('盲搜只接受配装和场景')
  const enemy = ENEMY_MAP.get(enemyId)
  if (!enemy || !(totalSeconds > 0 && totalSeconds <= 180)) throw new Error('搜索目标或时间不支持')
  checkReviewTeam(team, config)
  const formula = configForRotation(config, rotationSettings)
  const objective = rotationSettings.stopAtKill ? 'kill' : rotationSettings.mode
  if (rotationSettings.battleWindowTicks != null) throw new Error('请使用固定窗口搜索')
  if (objective === 'cycle') throw new Error('未提供连续多轮盲搜')
  const plans = objective === 'single'
    ? searchTeamRotations(team, enemy, formula, totalSeconds, true, 'standard',
        { beamSearch: { prefixes: 0, replays: 0 }, holdResourcesForStun: false })
    : searchRotationCandidates(team, enemy, formula, objective, 'standard', { searchMode: 'quick', holdResourcesForStun: false })
  const candidates = plans.map(plan => {
    const steps = toVisualRotationSteps(plan.steps, formula)
    const { issue, summary } = reviewRotation({ ...scenario, steps }, config)
    return { name: plan.strategy.name, plannedSeconds: plan.timeline.totalSeconds, steps, issue, summary }
  })
  return { objective, candidates }
}

async function main() {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of lines) {
    const start = performance.now()
    let id: string | undefined
    try {
      if (Buffer.byteLength(line) > 1024 * 1024) throw new Error('输入超过 1 MiB')
      const task = JSON.parse(line) as Task
      id = task.id
      if (typeof id !== 'string' || !id.length || id.length > 120) throw new Error('缺少任务编号')
      const result = run(task)
      console.log(JSON.stringify({ id, result, elapsedMs: performance.now() - start }))
    } catch (error) {
      console.log(JSON.stringify({ id, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

void main()
