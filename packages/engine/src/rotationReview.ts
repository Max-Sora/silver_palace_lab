import { ACTION_MAP, SWITCH_CHARACTER_ACTION_ID, CHARACTER_MAP, ENEMY_MAP, REVELATION_MAP, MOTIVE_MAP, CATALYST_MAP,
  MAX_CATALYSTS_PER_MEMBER, REACTOR_MAX, SUIT_MAP, computeTeamCatalystPower, getTeamCatalystPowerLimit } from './catalog'
import { GEAR_MAP, getEquippedGear } from './gear'
import { getCharacterBreakStage, getTalentNodes } from './talents'
import { getMotiveBreakStage, getMotiveRefinementCap } from './stats'
import { CATALYST_PREREQUISITES } from './catalystEffects'
import { getRevelationResearchLevels } from './revelationResearch'
import { alignCoaxialSwitches, getDetachPointTicks, visualEndTickForBattleDuration } from './timelineTiming'
import { replayRotation } from './rotationModes'
import type { FormulaConfig, RotationSettings, RotationStep, TeamMemberBuild, TimelineResult } from './types'

/** Transport boundary for scored inputs. Never accept damage or cooldowns from a caller. */
export interface ReviewInput {
  team: TeamMemberBuild[]
  steps: RotationStep[]
  rotationSettings: RotationSettings
  enemyId: string
  totalSeconds: number
}

function integerIn(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max
}

/** Additional checks for the *four-member* feed. The normal editor also accepts incomplete builds. */
export function checkReviewTeam(team: TeamMemberBuild[], config: FormulaConfig) {
  if (!Array.isArray(team) || team.length !== 4) throw new Error('试点队伍需要四名成员')
  const members = new Set<string>()
  const catalysts = new Set<string>()
  for (const [i, build] of team.entries()) {
    const id = build?.characterId
    const character = id && CHARACTER_MAP.get(id)
    if (!id || !character || build.slot !== i) throw new Error(`位置 ${i + 1} 缺少角色或顺序不符`)
    const actor = id === '1002' ? '1001' : id
    if (members.has(actor)) throw new Error('同一角色无法重复上场')
    members.add(actor)
    if (!integerIn(build.level, 1, 80) || !integerIn(build.constellation, 0, 6) ||
        !['basic', 'chain', 'skill', 'ultimate'].every(key =>
          integerIn(build.skillLevels?.[key as keyof TeamMemberBuild['skillLevels']], 1, 10))) {
      throw new Error(`${character.name} 的等级、潜能或技能不完整`)
    }
    if (build.breakStage != null && getCharacterBreakStage(build) !== build.breakStage) throw new Error('突破阶段与等级不符')
    if (build.talentNodeIds) {
      const active = getTalentNodes(build).filter(n => n.active).map(n => n.id)
      if (new Set(build.talentNodeIds).size !== build.talentNodeIds.length ||
          build.talentNodeIds.some(id => !active.includes(id))) throw new Error('天赋节点未解锁或重复')
    }
    if (build.motiveId && (!MOTIVE_MAP.has(build.motiveId) ||
      (build.motiveBreakStage != null && getMotiveBreakStage(build.motiveLevel ?? 80, build.motiveBreakStage) !== build.motiveBreakStage) ||
      MOTIVE_MAP.get(build.motiveId)?.profession !== character.profession ||
      !integerIn(build.motiveRefinement, 1, getMotiveRefinementCap(MOTIVE_MAP.get(build.motiveId)!)) || !integerIn(build.motiveLevel ?? 80, 1, 80))) {
      throw new Error(`${character.name} 的动机不兼容`)
    }
    if (build.gearIds && !Array.isArray(build.gearIds)) throw new Error('行装列表格式错误')
    if (build.suitId && !SUIT_MAP.has(build.suitId)) throw new Error('未知套装')
    if (!build.gearIds && getEquippedGear(build).length !== build.suitPieceCount) throw new Error('套装件数不匹配')
    const occupied = new Set<string>()
    for (const partId of build.gearIds ?? []) {
      const piece = GEAR_MAP.get(partId)
      if (!piece || occupied.has(piece.slot) || !integerIn(build.gearRefinements?.[piece.slot] ?? 0, 0, 5)) {
        throw new Error(`${character.name} 的行装配置无效`)
      }
      occupied.add(piece.slot)
    }
    // Derive the set from individual pieces, just as equipGear does. Never let a mix retain a four-piece flag.
    const pieces = getEquippedGear(build)
    const setId = pieces.length && pieces.every(p => p.suitId === pieces[0].suitId) ? pieces[0].suitId : null
    if (build.suitId !== setId || build.suitPieceCount !== (setId ? pieces.length : 0) ||
        Object.entries(build.gearRefinements ?? {}).some(([slot, n]) =>
          !pieces.some(p => p.slot === slot) || !integerIn(n, 0, 5))) throw new Error('行装件数、套装或精炼不匹配')
    if (build.revelationId && !REVELATION_MAP.has(build.revelationId)) throw new Error('未知启示，不能自动替换')
    const notes = new Set<string>()
    if (!Array.isArray(build.revelationStudyLevels) || build.revelationStudyLevels.length !== 3 ||
        !build.revelationStudyLevels.every(n => integerIn(n, 0, 5)) ||
        (build.revelationResearch != null && (!Array.isArray(build.revelationResearch) || build.revelationResearch.length > 4))) {
      throw new Error('启示研读或附记缺失')
    }
    for (const note of build.revelationResearch ?? []) {
      if (!note) continue
      if (!build.revelationId || notes.has(note.id) || !getRevelationResearchLevels(note.id).includes(note.level)) throw new Error('附记等级无效或重复')
      notes.add(note.id)
    }
    const gems = build.catalystIds ?? []
    if (!Array.isArray(gems) || gems.length > MAX_CATALYSTS_PER_MEMBER) throw new Error('催化剂数量超限')
    for (const gem of gems) {
      const needs = CATALYST_PREREQUISITES[gem]
      if (!CATALYST_MAP.has(gem) || catalysts.has(gem) || (needs && !gems.includes(needs))) {
        throw new Error('催化剂无效、重复或缺少前置')
      }
      catalysts.add(gem)
    }
  }
  if (computeTeamCatalystPower(team) > getTeamCatalystPowerLimit(config.maxTeamCatalystPower)) throw new Error('催化剂总功率超限')
}

export function rotationReviewScore(result: TimelineResult) {
  return {
    dps: result.dps, totalDamage: result.totalDamage, directDamage: result.directDamage,
    resonanceDamage: result.resonanceDamage, resonanceCount: result.resonanceCount, stunCount: result.stunCount,
    totalTicks: result.totalTicks, visualTicks: result.visualTotalTicks ?? result.totalTicks,
    steps: result.events.length, slots: result.slotShare,
  }
}

export type RotationSummary = ReturnType<typeof rotationReviewScore>

export function checkOpeningResources(team: TeamMemberBuild[], settings: RotationSettings) {
  if (settings.startResources !== undefined && (settings.mode === 'repeatable' || !settings.startResources || Array.isArray(settings.startResources) ||
      typeof settings.startResources !== 'object')) throw new Error('当前模式不支持此开场资源')
  for (const [id, start] of Object.entries(settings.startResources ?? {})) {
    const actor = CHARACTER_MAP.get(id)
    if (!actor || !team.some(member => member.characterId === id) ||
        !start || typeof start !== 'object' || Array.isArray(start)) throw new Error('初始资源配置无效')
    const weapon = actor.weaponResource
    const caps: Record<string, number> = { ultimate: actor.ultMax, reactor: REACTOR_MAX, primary: weapon?.max ?? 0,
      secondary: weapon?.secondaryMax ?? 0, auxiliary: weapon?.auxiliaryMax ?? 0, reserve: weapon?.reserveMax ?? 0 }
    if (Object.entries(start).some(([k, v]) => !Object.hasOwn(caps, k) || !Number.isFinite(v) || v < 0 || v > caps[k])) {
      throw new Error('初始资源配置无效')
    }
  }
}

/**
 * The CLI and editor normally align switches for convenience. A certification must
 * reject any edit to the input and report the first difference, even if it scores better.
 * Seconds are a strict battle-clock budget for a fixed window, not a damage divisor.
 */
export function reviewRotation(input: ReviewInput, config: FormulaConfig, options?: { compactHud?: boolean }) {
  const { team, steps, rotationSettings: settings, totalSeconds } = input
  checkReviewTeam(team, config)
  const enemy = ENEMY_MAP.get(input.enemyId)
  if (!enemy || !settings || !['single', 'repeatable', 'cycle'].includes(settings.mode) ||
      !integerIn(totalSeconds * 10, 1, 36000) ||
      (settings.stopAtKill != null && typeof settings.stopAtKill !== 'boolean') ||
      (settings.executionClock != null && settings.executionClock !== true)) throw new Error('缺少有效目标或计时条件')
  if (settings.stopAtKill && !enemy.maxHp) throw new Error('目标没有可用的击杀血量')
  checkOpeningResources(team, settings)
  const seen = new Set<string>()
  if (!Array.isArray(steps) || !steps.length || steps.length > 1000) throw new Error('动作数量不合法')
  for (const [i, step] of steps.entries()) {
    const action = ACTION_MAP.get(step.actionId)
    if (!action || (action.id !== SWITCH_CHARACTER_ACTION_ID && action.characterId !== team[step.slot]?.characterId) || !integerIn(step.slot, 0, 3) ||
        typeof step.id !== 'string' || !step.id || seen.has(step.id) || !integerIn(step.startTick, 0, 36000) ||
        (i > 0 && step.startTick < steps[i - 1].startTick) ||
        step.timeBasis !== 'display' || step.durationTicksOverride !== undefined ||
        (step.detachAtRelease !== undefined && typeof step.detachAtRelease !== 'boolean') ||
        (step.detachAtRelease && getDetachPointTicks(action, config, step) == null)) {
      throw new Error(`第 ${i + 1} 步的角色、动作、编号或时间无效`)
    }
    seen.add(step.id)
  }
  const aligned = alignCoaxialSwitches(steps, config, team[0].slot)
  const changed = aligned.steps.findIndex((step, i) => step.startTick !== steps[i].startTick ||
    step.actionId !== steps[i].actionId || step.id !== steps[i].id || step.slot !== steps[i].slot)
  const ticks = Math.round(totalSeconds * 10)
  if (settings.battleWindowTicks !== undefined && (settings.battleWindowTicks !== ticks || ticks > 1800 ||
      settings.mode !== 'single' || settings.stopAtKill || !settings.executionClock)) {
    throw new Error('输入时长、计时方式和固定战斗窗口不一致')
  }
  const end = visualEndTickForBattleDuration(steps, config, ticks, settings.executionClock === true)
  const timeline = replayRotation(team, steps, enemy, config, end, settings, undefined, options)
  const warning = timeline.warnings[0]
  const warningAt = warning && steps.findIndex(s => s.id === warning.stepId)
  let issue: { step?: number; message: string } | undefined
  if (warning && (changed < 0 || warningAt <= changed)) {
    issue = { step: warningAt >= 0 ? warningAt + 1 : undefined, message: warning.message }
  } else if (changed >= 0) {
    issue = { step: changed + 1, message: `需要挪到 ${(aligned.steps[changed].startTick / 10).toFixed(1)} 秒，原输入未改动` }
  } else if (aligned.steps.length !== steps.length || timeline.events.length !== steps.length) {
    issue = { step: timeline.events.length + 1, message: '有动作未结算' }
  } else if (![timeline.totalDamage, timeline.dps, timeline.directDamage, timeline.resonanceDamage].every(Number.isFinite)) {
    issue = { message: '结算值无效' }
  } else if (settings.stopAtKill && (timeline.enemyKill?.tick == null || timeline.enemyKill.tick > ticks)) {
    issue = { message: '未在限时内击杀' }
  } else if (!settings.stopAtKill && timeline.totalTicks !== ticks) {
    issue = { message: `战斗时长 ${timeline.totalSeconds} 秒与约定的 ${totalSeconds} 秒不同` }
  } else if (settings.mode !== 'single' && !settings.stopAtKill && !timeline.rotationBalance?.sustainable) {
    issue = { message: '循环资源或衔接校验未通过' }
  }
  return { timeline, issue, end, summary: issue ? null : rotationReviewScore(timeline) }
}
