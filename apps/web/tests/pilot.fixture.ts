import { ACTIONS_BY_CHAR, createDefaultFormulaConfig, createDefaultTeam, getDefaultEnemy } from '@sp-lab/engine'
import type { ReviewInput } from '@sp-lab/engine'

export function example(): ReviewInput {
  const team = createDefaultTeam().map(b => ({ ...b, catalystIds: [] }))
  const actionId = ACTIONS_BY_CHAR.get(team[0].characterId!)!.find(a => a.shortName === 'A1')!.id
  return {
    team, enemyId: getDefaultEnemy().id, totalSeconds: 10,
    steps: [{ id: 'first', actionId, slot: 0, startTick: 0, timeBasis: 'display' }],
    rotationSettings: { mode: 'single', executionClock: true },
  }
}
export const config = createDefaultFormulaConfig()
