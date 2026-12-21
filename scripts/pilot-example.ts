/** Offline example. Uses only the repository defaults and never reads browser storage or saved plans. */
import {
  CHARACTER_MAP, createDefaultFormulaConfig, createDefaultTeam, fixedWindow, gearChoices, getDefaultEnemy,
  optimizeWindowGear, rankWindowGear, reviewRotation, searchBattleWindow, type RotationStartResources,
} from '../packages/engine/src'

const team = createDefaultTeam().map(m => ({ ...m, catalystIds: [] }))
const enemy = getDefaultEnemy()
const config = createDefaultFormulaConfig()
const battleTicks = 275
const startResources: RotationStartResources = Object.fromEntries(team.map(m => [
  m.characterId!, { ultimate: CHARACTER_MAP.get(m.characterId!)!.ultMax, reactor: 0 },
]))
const params = { budget: 180, seed: 103, driverSlot: 0, requireAll: true }
const scenario = { team, enemyId: enemy.id, totalSeconds: battleTicks / 10, rotationSettings: fixedWindow(battleTicks, startResources) }

function run(mode?: string) {
  if (mode === 'request') return { id: 'example', op: 'window', scenario, ...params }
  const result = searchBattleWindow({ ...params, team, enemy, config, battleTicks, startResources })
  if (!result.best || !result.regular) throw new Error(result.error || 'No eligible plan')
  const input = { ...scenario, steps: result.best.steps }
  const review = reviewRotation(input, config)
  if (!review.summary || review.summary.totalDamage !== result.best.score.totalDamage) throw new Error('Replay mismatch')
  if (mode === 'feed') {
    return { input, label: { driver: params.driverSlot, plans: result.eligible, source: '本机示例', method: '固定窗盲搜',
      opening: 100, route: 'advanced' } }
  }
  const gear = { input, config, slot: 0, driverSlot: params.driverSlot, scope: 'theory' as const }
  const alternatives = gearChoices(gear, rankWindowGear(gear))
    .filter(c => c.kind === 'motive' && !c.blocked).slice(0, 2)
  if (!alternatives.length) throw new Error('No legal motive alternative')
  const joint = optimizeWindowGear({ ...gear, choices: alternatives, budget: 40, seed: params.seed })
  if (joint.best.planned.score!.totalDamage < result.best.score.totalDamage) throw new Error('Lost incumbent')
  return {
    search: { calls: result.calls, legal: result.legal, best: result.best.score, regular: result.regular.score },
    joint: joint.rows.map(row => ({ choice: row.choice.label, fixed: row.fixed.score?.dps ?? row.fixed.problem,
      first: row.independent?.score?.dps, replanned: row.planned.score?.dps ?? row.planned.problem })),
  }
}

console.log(JSON.stringify(run(process.argv[2])))
