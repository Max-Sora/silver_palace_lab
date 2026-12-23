import { expect, it } from 'vitest'
import { createStarterPlayerBox, createDefaultFormulaConfig, MOTIVES, ENEMY_MAP, equipGear, getStandardSuitGear, replayRotation, visualEndTickForBattleDuration, compareRotationResults } from '../src'
import { getFirstStunEndTick } from '../src/stun'
import { runSearch } from './searchWorker'

it('rechecks owned suits at the same quality and level after the final warehouse rotation', async () => {
  const box = createStarterPlayerBox()
  const ids = ['1001', '1004', '1505', '1009']
  box.characters = ids.map((characterId) => ({
    characterId, level: 60, constellation: characterId === '1001' ? 2 : 0, skillLevel: 10,
  }))
  box.motives = MOTIVES.map(({ id, rarity }) => ({ uid: id, motiveId: id, refinement: rarity <= 3 ? 5 : 1 }))
  const enemy = ENEMY_MAP.get('boss_cinderella_9001')!
  const formulaConfig = createDefaultFormulaConfig()
  const [candidate] = (await runSearch('optimizeFromPlayerBox', {
    box, enemyId: enemy.id, lockedCharacterIds: ids, bannedCharacterIds: [],
    topK: 1, enforceUniqueGear: true, formulaConfig, duration: 'repeatable', rotationPolicy: 'damage',
  })).candidates
  const { team, timeline, steps, rotationSettings } = candidate
  const endTick = visualEndTickForBattleDuration(steps, formulaConfig, timeline.totalTicks)
  expect(timeline.rotationBalance?.sustainable).toBe(true)
  for (const member of team) {
    for (const suitId of box.availableSuitIds) {
      if (suitId === member.suitId) continue
      const swapped = { ...member }
      equipGear(swapped, getStandardSuitGear(suitId, 4, box.quickGearRarity, box.quickGearLevel))
      const trial = replayRotation(team.map((entry) => entry === member ? swapped : entry), steps, enemy,
        formulaConfig, endTick, rotationSettings)
      const recovery = getFirstStunEndTick(trial.snapshots)
      expect(compareRotationResults({ timeline: trial, stunCycleCompleted: recovery > 0 && recovery <= trial.totalTicks },
        candidate), `${member.characterId} / ${suitId}`).toBeGreaterThanOrEqual(0)
    }
  }
}, 420_000)
