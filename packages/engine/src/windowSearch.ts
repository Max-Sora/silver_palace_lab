import { ACTION_MAP, SWITCH_CHARACTER_ACTION_ID, ACTIONS_BY_CHAR, CHARACTER_MAP } from './catalog'
import { canScheduleCatalogAction, getCharacterCatalogComboGuides } from './characterCombos'
import { checkOpeningResources, checkReviewTeam } from './rotationReview'
import { configForRotation, replayRotation } from './rotationModes'
import { computeTeamStats } from './stats'
import { getAllowedForegroundActionsFromTimeline, getHudStateAtTick } from './timeline'
import { alignCoaxialSwitches, buildVisualTimeline, getDetachPointTicks, calculationTickFromVisual, getEarliestVisualStart,
  visualTickFromCalculation } from './timelineTiming'
import { byDamage, byEase, describeWindow, fixedWindow, type WindowPlan } from './windowMetrics'
import type { ActionDef, CursorHudState, EnemyDef, FormulaConfig, RotationStartResources, RotationStep,
  TeamMemberBuild, TimelineResult } from './types'

export interface WindowRequest {
  team: TeamMemberBuild[]
  enemy: EnemyDef
  config: FormulaConfig
  battleTicks: number
  startResources?: RotationStartResources
  /** Counts calls to the actual single-round simulator, even rejected inputs. */
  budget: number
  driverSlot?: number
  enforceDriver?: boolean
  requireAll?: boolean
  seed?: number
  /** Relative tolerance, e.g. 0.01 permits one percent. */
  tolerance?: number
  /** The prefix cannot be edited. Seeds and prefixes are never read in blind mode. */
  locked?: RotationStep[]
  warmStarts?: RotationStep[][]
  /** Ordered intentions only. No timing, legality or score is inherited from a hint. */
  actionHints?: RotationStep[]
  maxSteps?: number
  diagnostics?: boolean
  /** Explicit finite grid for small exhaustive regression checks. */
  grid?: { actions: string[]; waits: number[]; exhaustive: boolean }
}

const counts = () => ({
  notGenerated: 0, resource: 0, switchLock: 0, outside: 0, blocked: 0, duplicate: 0, pruned: 0,
  generated: 0, simulated: 0, legal: 0, contenders: 0, ranked: 0,
})
type Reason = keyof ReturnType<typeof counts>
export type WindowDiagnostics = Record<string, ReturnType<typeof counts>>
export interface WindowSearchReport {
  best?: WindowPlan
  regular?: WindowPlan
  top: WindowPlan[]
  error?: string
  budget: number
  calls: number
  legal: number
  eligible: number
  distinct: number
  cacheHits: number
  firstMs?: number
  elapsedMs: number
  curve: Array<{ calls: number; legal: number; ms: number; damage: number; dps: number }>
  statistics: ReturnType<typeof counts>
  details?: WindowDiagnostics
  exhaustive: boolean
  rejectedSeeds: string[]
}

type Node = WindowPlan & { timeline: TimelineResult; key: string }
type Move = { action: ActionDef; step: RotationStep; tick: number; rank: number; group: string }
type Alternative = { value: number; steps: RotationStep[]; group: string; bucket: number }
type Profile = { stun: number; late: boolean; pace: number; noise: number; charge: number; handoff: number }

function rng(seed: number) {
  let x = (seed | 0) || 103
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}

function refusal(message: string): Reason {
  if (/切人|切换|前台|合轴|间隔/.test(message)) return 'switchLock'
  if (/资源|充能|耗尽|不足|弹药|热能|耐力|反应釜|思绪|压力|针剂|已满/.test(message)) return 'resource'
  if (/固定战斗窗口/.test(message)) return 'outside'
  return 'blocked'
}

// Actual inputs, in order. No bucketing of gauges, time or buffs for memoization.
export function inputKey(steps: readonly RotationStep[]) {
  return JSON.stringify(steps.map(s => [s.slot, s.actionId, s.startTick, !!s.detachAtRelease, s.timeBasis, s.durationTicksOverride]))
}

function pickProfile(i: number, random: () => number): Profile {
  if (i === 0) return { stun: 0.7, late: true, pace: 1, noise: 0, charge: 1, handoff: 1 }
  if (i === 1) return { stun: 1.5, late: false, pace: 0.5, noise: 0.45, charge: 0.7, handoff: 1.6 }
  if (i === 2) return { stun: 0.1, late: false, pace: 1.3, noise: 0.3, charge: 1.2, handoff: 0.6 }
  return { stun: random() * 1.6, late: random() < 0.65, pace: 0.45 + random() * 1.1, noise: 0.3 + random(),
    charge: random() * 1.8, handoff: 0.2 + random() * 2 }
}

/** Local, bounded prefix search. Each accepted prefix has already been scored with an idle finish. */
export function searchBattleWindow(q: WindowRequest): WindowSearchReport {
  const started = performance.now()
  const { team, enemy, battleTicks: end, grid } = q
  checkReviewTeam(team, q.config)
  const settings = fixedWindow(end, q.startResources)
  checkOpeningResources(team, settings)
  if (q.seed !== undefined && !Number.isSafeInteger(q.seed)) throw new Error('无效的种子')
  if (!Number.isInteger(q.budget) || q.budget < 1 || q.budget > 1_000_000) throw new Error('无效的重放次数预算')
  const tolerance = q.tolerance ?? 0.01
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1) throw new Error('常规轴容差必须在 0–100% 内')
  const config = configForRotation({ ...q.config, captureActionDetails: false }, settings)
  const actors = team.filter(m => m.characterId && ACTIONS_BY_CHAR.has(m.characterId))
  if (!actors.length) throw new Error('缺少参战角色')
  const first = actors[0].slot
  const dealer = q.driverSlot ?? first
  const driver = actors.find(m => m.slot === dealer)
  if (!driver) throw new Error('站场角色不在队伍中')
  const resonant = CHARACTER_MAP.get(driver.characterId!)?.roleTag === '谐振输出'
  const maxSteps = q.maxSteps ?? Math.min(300, end + 4)
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 1000) throw new Error('步数上限不合法')
  if (grid && (!grid.waits.length || !grid.actions.length || grid.waits.some(t => !Number.isInteger(t) || t < 0))) {
    throw new Error('缺少动作或合法等待时长')
  }
  const teamStats = computeTeamStats(team, enemy)
  const random = rng(q.seed ?? 103)
  const report: WindowSearchReport = { top: [], budget: q.budget, calls: 0, legal: 0, eligible: 0, distinct: 0,
    cacheHits: 0, elapsedMs: 0, curve: [], statistics: counts(), details: q.diagnostics ? {} : undefined,
    exhaustive: false, rejectedSeeds: [] }
  const elapsed = () => Math.round((performance.now() - started) * 100) / 100
  function note(why: Reason, action: string, tick: number, count = 1) {
    report.statistics[why] += count
    if (report.details) {
      const key = `${ACTION_MAP.get(action)?.characterId ?? '-'}|${action}|${Math.max(0, Math.floor(tick / 50))}`
      const row = report.details[key] ??= counts()
      row[why] += count
    }
  }
  const seen = new Set<string>()
  // Only live alternatives need full timelines. Global summaries are sufficient for past finishes.
  const live = new Map<string, Node>()
  let regular: WindowPlan[] = []
  const top: WindowPlan[] = []
  const limit = () => report.calls >= q.budget
  const prefix = q.locked ?? []
  const lockedKey = inputKey(prefix)
  const attractors: WindowPlan[] = []
  let issue = ''
  function evaluate(steps: RotationStep[]): Node | undefined {
    const key = inputKey(steps)
    const last = steps.at(-1)
    const id = last?.actionId ?? '-'
    if (new Set(steps.map(s => s.id)).size !== steps.length ||
        steps.some((s, i) => s.timeBasis !== 'display' || s.durationTicksOverride !== undefined ||
          !s.id || typeof s.id !== 'string' || !Number.isInteger(s.slot) || s.slot < 0 || s.slot > 3 || s.startTick > 36000 ||
          (s.detachAtRelease !== undefined && typeof s.detachAtRelease !== 'boolean') ||
          (s.detachAtRelease && (!ACTION_MAP.has(s.actionId) || getDetachPointTicks(ACTION_MAP.get(s.actionId)!, config, s) == null)) ||
          !Number.isInteger(s.startTick) || s.startTick < (steps[i - 1]?.startTick ?? 0) ||
          (s.actionId !== SWITCH_CHARACTER_ACTION_ID && ACTION_MAP.get(s.actionId)?.characterId !== team[s.slot]?.characterId) || !ACTION_MAP.has(s.actionId))) {
      issue = '角色、动作或时间精度无法表示'
      return
    }
    if (last && steps.length > maxSteps) { issue = '超过步数上限'; return }
    const prior = live.get(key)
    if (prior) {
      report.cacheHits++
      note('duplicate', id, prior.timeline.events.at(-1)?.startTick ?? 0)
      return prior
    }
    if (limit()) return
    const aligned = alignCoaxialSwitches(steps, config, first)
    if (inputKey(aligned.steps) !== key) {
      issue = '原动作需挪动或变更才能衔接'
      note('switchLock', id, calculationTickFromVisual(last?.startTick ?? 0, buildVisualTimeline(steps, config, first).intervals))
      return
    }
    report.calls++
    const t = replayRotation(team, steps, enemy, config, 0, settings, undefined, { teamStats })
    const tick = t.events.at(-1)?.startTick ?? t.warnings[0]?.tick ?? 0
    note('simulated', id, tick)
    const pending = t.warnings.length === 1 && t.warnings[0].requiredFollowUp
    if ((t.warnings.length && !pending) || t.events.length !== steps.length || t.totalTicks !== end) {
      issue = t.warnings[0]?.message ?? '动作数或计时不符'
      note(refusal(issue), id, t.warnings[0]?.tick ?? tick)
      return
    }
    const score = describeWindow(t, first)
    const node = { steps, score, key, timeline: t }
    if (live.size >= 48) live.delete(live.keys().next().value!)
    live.set(key, node)
    if (!steps.length) return node
    if (pending) {
      note('blocked', id, tick)
      return node // expandable, never eligible as a finished rotation
    }
    report.legal++
    note('legal', id, tick)
    if (seen.has(key)) { note('duplicate', id, tick); return node }
    seen.add(key)
    if (q.requireAll && actors.some(m => !score.casts[m.slot])) return node
    if (q.driverSlot !== undefined && q.enforceDriver !== false &&
        (score.field[dealer] < Math.max(...score.field) || !score.casts[dealer])) return node
    report.eligible++
    report.firstMs ??= elapsed()
    note('contenders', id, tick)
    const plan = { steps, score }
    if (!top.length || score.totalDamage > top[0].score.totalDamage) {
      report.curve.push({ calls: report.calls, legal: report.legal, ms: elapsed(), damage: score.totalDamage, dps: score.dps })
    }
    top.push(plan)
    top.sort(byDamage)
    if (top.length > 8) top.pop()
    const floor = (1 - tolerance) * top[0].score.totalDamage
    if (score.totalDamage >= floor) {
      regular = regular.filter(p => p.score.totalDamage >= floor)
      if (!regular.some(p => byEase(p, plan) <= 0 && p.score.totalDamage >= score.totalDamage)) {
        regular = regular.filter(p => byEase(p, plan) < 0 || p.score.totalDamage > score.totalDamage)
        regular.push(plan)
      }
    }
    return node
  }
  const guideLinks = new Set<string>()
  for (const m of actors) {
    for (const route of getCharacterCatalogComboGuides(m.characterId!)) {
      route.actions.slice(1).forEach((action, i) => guideLinks.add(route.actions[i].id + '|' + action.id))
    }
  }
  // A prior for proposing inputs only. Damage, costs, availability and the final order are native replays.
  function preference(node: Node, a: ActionDef, slot: number, hud: CursorHudState,
    tick: number, duration: number, combo: boolean, p: Profile) {
    const { score, steps, timeline } = node
    const core = slot === dealer
    const remaining = end - tick
    const used = score.casts[slot]
    const last = steps.at(-1)
    const lastTime = timeline.events.at(-1)?.startTick ?? 0
    const switching = (last?.slot ?? first) !== slot
    const delayed = tick - lastTime
    const resources = a.weaponResources ?? []
    const reload = resources.some(r => r.track === 'primary' && ((r.set ?? 0) > hud.slotResource[slot] || (r.delta ?? 0) > 0))
    const reset = resources.some(r => r.track === 'auxiliary' && r.set === 0)
    const stacked = resources.some(r => r.track === 'secondary' && (r.min ?? 0) > 0 && r.set === 0)
    const chain = a.skillType === 'ChainSkill'
    const ultimate = a.skillType === 'Ultimate'
    const self = a.skillType === 'SelfSkill'
    const charge = a.skillType === 'ChargeAttack'
    const execute = a.skillType === 'Execution'
    const buff = !!a.teamBuff
    const investment = Math.max(0, (a.scalesLv1To20[9] ?? a.scalesLv1To20[0] ?? 0))
    const cost = Math.max(4, duration)
    const burst = hud.enemyStunned || remaining < end * 0.2
    const progress = hud.enemyStunned ? 1 : hud.enemyStun / Math.max(1, hud.enemyMaxStun)
    const prep = tick < Math.min(80, end * 0.34)
    const waitingForBreak = p.late && !burst && progress < 0.9 && !timeline.events.some(ev => ev.stunAfter >= hud.enemyMaxStun)
    const relative = resonant ? a.resonanceGain / 370 : investment / 2
    const link = last && guideLinks.has(last.actionId + '|' + a.id)
    const speed = Math.min(1.8, relative * 10 / cost)
    const stun = hud.enemyStunned ? 0 : Math.min(2, a.stunGain / 700)
    let rank = (core ? 1.4 : 0.5) * (Math.min(1.8, relative) + p.pace * speed)
    rank += p.stun * stun + (combo ? 0.65 : 0) + (link ? 0.5 : 0)
    if (core && burst) rank += 2.2
    if (core && !prep) rank += 1.1
    if (!core && self && !used) rank += 2.4
    if (!core && !used && (prep || q.requireAll)) rank += 3.4
    if (!core && !used && q.requireAll && remaining <= 50) rank += 12
    if (!core && score.casts[dealer] && switching && hud.activeSlot === dealer &&
        hud.slotResourceMax[dealer] && !hud.slotResource[dealer]) rank += 1.2 * p.handoff
    if (core && self && reset && a.dodgeStaminaSpendTick !== undefined && hud.slotResource[slot] > 1) rank += 1.8
    if (stacked) rank += 2.2 * p.charge
    if (charge && !stacked) rank += Math.min(1.1, relative) * p.charge
    if (reload && hud.slotResource[slot] < hud.slotResourceMax[slot] * 0.5) rank += 2
    if (buff && !hud.activeBuffs.some(b => b.name === a.teamBuff!.name)) rank += 1.7
    if (chain) rank += (core ? 2.4 : 1.2) * p.handoff
    if (ultimate) {
      if (core) rank += waitingForBreak ? -6 : 2.8
      else rank += p.late && prep ? -4 : (!used || !score.ultimates || !burst ? 1.6 : -0.4)
    }
    if (execute) rank += core ? (hud.enemyStunEndTick - tick <= 20 || remaining <= 20 ? 6 : -0.9) : -2
    if (remaining < duration) rank *= Math.max(0.15, remaining / cost)
    rank -= Math.max(0, delayed - 7) * 0.085
    // Avoid unproductive loops on a zero-clock input even when a reconnect remains legal.
    if (last?.actionId === a.id && !duration) rank -= 20
    return rank + p.noise * (random() - 0.5) * 4
  }

  function expand(node: Node, profile: Profile, wait = 0, hint?: RotationStep) {
    const { steps, timeline } = node
    const last = steps.at(-1)
    const start = last?.startTick ?? 0
    const layout = buildVisualTimeline(steps, config, first)
    const moves: Move[] = []
    for (const m of actors) {
      const s = m.slot
      const table = new Map<number, { hud: CursorHudState; choices: ReturnType<typeof getAllowedForegroundActionsFromTimeline> }>()
      for (const a of ACTIONS_BY_CHAR.get(m.characterId!)!) {
        const base = timeline.events.at(-1)?.startTick ?? 0
        if ((!grid && !canScheduleCatalogAction(a)) || (grid && !grid.actions.includes(a.id)) ||
            a.combatUnavailableReason || a.requiresEnemyAttack || a.skillType === 'Parry') {
          note('notGenerated', a.id, base)
          continue
        }
        const earliest = getEarliestVisualStart(layout, s, start, true, a)
        const firstTick = calculationTickFromVisual(earliest, layout.intervals)
        const visual = wait ? visualTickFromCalculation(firstTick + wait, layout.intervals) : earliest
        const tick = calculationTickFromVisual(visual, layout.intervals)
        if (tick >= end) { note('outside', a.id, tick); continue }
        if (s !== (last?.slot ?? first) && visual > start && timeline.snapshots.length) {
          const earlier = getHudStateAtTick(timeline, base, start)
          if ((earlier?.switchReadyTick ?? 0) > base && a.skillType !== 'Ultimate') note('switchLock', a.id, base)
        }
        if (!table.has(visual)) {
          const hud = getHudStateAtTick(timeline, tick, visual)
          if (!hud) continue
          table.set(visual, { hud, choices: getAllowedForegroundActionsFromTimeline(team, timeline, enemy, config, s, tick, visual) })
        }
        const { hud, choices } = table.get(visual)!
        const item = choices.find(x => x.action.id === a.id)
        if (!item) { note('notGenerated', a.id, tick); continue }
        if (!item.allowed) { note(refusal(item.reason ?? ''), a.id, tick); continue }
        const step: RotationStep = { slot: s, id: `w${steps.length}`, timeBasis: 'display', startTick: visual, actionId: a.id }
        while (steps.some(old => old.id === step.id)) step.id += '_'
        const carry = hint?.slot === s && hint.actionId === a.id
        const rank = preference(node, a, s, hud, tick, item.durationTicks, !!item.isComboFollowUp, profile)
        const group = a.teamBuff ? 'buff' : a.skillType === 'ChargeAttack' ? 'charge'
          : a.weaponResources?.some(c => (c.delta ?? 0) > 0 || (c.set ?? 0) > 0) ? 'resource'
          : a.hitsContinueAfterAction || s !== (last?.slot ?? first) ? 'handoff' : a.skillType
        moves.push({ action: a, step, tick, rank: rank + (carry ? 12 : 0), group: s + ':' + group })
        note('generated', a.id, tick)
      }
    }
    return moves.sort((a, b) => b.rank - a.rank)
  }
  function finalize() {
    report.elapsedMs = elapsed()
    report.distinct = seen.size
    report.top = top
    report.best = top[0]
    report.regular = regular.sort(byEase)[0]
    if (!report.best && !report.error) report.error = '本次预算内无解返回'
    for (const plan of top) {
      const spans = buildVisualTimeline(plan.steps, config, first)
      for (const s of plan.steps) note('ranked', s.actionId, calculationTickFromVisual(s.startTick, spans.intervals))
    }
    return report
  }
  const initial = evaluate(prefix)
  if (!initial) {
    report.error = '锁定前缀失效：' + issue
    return finalize()
  }
  for (const seed of q.warmStarts ?? []) {
    if (limit()) break
    if (inputKey(seed.slice(0, prefix.length)) !== lockedKey) {
      report.rejectedSeeds.push('与锁定前缀不符')
      continue
    }
    const node = evaluate(seed)
    if (!node) report.rejectedSeeds.push(issue)
    else if (node.timeline.warnings.length) report.rejectedSeeds.push(node.timeline.warnings[0].message)
    else attractors.push({ steps: node.steps, score: node.score })
  }

  // This small-grid mode is an oracle for pruning tests. Stop and mark partial at the same budget.
  if (grid?.exhaustive) {
    const stack: Node[] = [initial]
    while (stack.length && !limit()) {
      const node = stack.pop()!
      if (node.steps.length >= maxSteps) continue
      for (const wait of new Set(grid.waits)) {
        for (const choice of expand(node, pickProfile(0, random), wait)) {
          if (limit()) break
          const steps = [...node.steps, choice.step]
          if (seen.has(inputKey(steps))) { note('duplicate', choice.action.id, choice.tick); continue }
          const branch = evaluate(steps)
          if (branch) stack.push(branch)
        }
      }
    }
    report.exhaustive = !limit()
    return finalize()
  }

  const frontier = new Map<string, Alternative>()
  function keep(branch: Node, options: Move[], best: Move) {
    // Width is heuristic. Separate buckets protect recharge, delayed hits, filler and support setups.
    for (const move of options) {
      if (move === best) continue
      const step = move.step
      const bucket = Math.floor(move.tick / Math.max(1, Math.ceil(end / 8)))
      const key = `${bucket}:${move.group}`
      const value = 1 / (1 + Math.max(0, best.rank - move.rank)) +
        branch.score.totalDamage / Math.max(1, top[0]?.score.totalDamage ?? 1) * 0.9 + random() * 0.6
      const old = frontier.get(key)
      if (!old || old.value < value) {
        if (old) note('pruned', old.steps.at(-1)!.actionId, old.bucket)
        frontier.set(key, { value, steps: [...branch.steps, step], group: move.group, bucket: move.tick })
      } else note('pruned', step.actionId, move.tick)
    }
  }

  const pick = <T>(v: T[]) => v[Math.floor(random() * v.length)]
  function continueRoute(begin: Node, profile: Profile, hint: RotationStep[] = []) {
    let node = begin
    let i = 0
    while (!limit() && node.steps.length < maxSteps) {
      const favored = hint[i++]
      let found: Node | undefined
      const waits = grid ? grid.waits : [0, 1, 3, 7, 12]
      for (const wait of waits) {
        const moves = expand(node, profile, wait, favored)
        if (!moves.length) continue
        for (const [index, move] of moves.entries()) {
          if (limit()) break
          const steps = [...node.steps, move.step]
          const next = evaluate(steps)
          if (!next) continue
          keep(node, moves.slice(index + 1), move)
          found = next
          break
        }
        if (found || limit()) break
      }
      if (!found) break
      node = found
    }
  }
  if (q.actionHints?.length && !limit()) continueRoute(initial, pickProfile(0, random), q.actionHints)
  let stall = 0
  for (let iteration = 0; !limit() && stall < 12; iteration++) {
    const before = report.calls
    const profile = pickProfile(iteration, random)
    if (iteration < (attractors.length ? 0 : 3) || iteration % 10 === 7) {
      continueRoute(initial, profile)
    } else if (frontier.size && (iteration % 3 === 0 || !top.length)) {
      const shortlist = [...frontier.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 8)
      const [key, alternative] = pick(shortlist)
      frontier.delete(key)
      const branch = evaluate(alternative.steps)
      if (branch) continueRoute(branch, profile)
    } else {
      const parent = attractors.length && iteration % 5 === 0 ? pick(attractors) : pick(top.slice(0, 3))
      if (!parent || parent.steps.length <= prefix.length) {
        continueRoute(initial, profile)
      } else {
        const route = parent.steps
        const size = route.length - prefix.length
        const editable = Math.max(1, Math.min(size, report.budget - report.calls))
        const from = route.length - 1 - Math.floor(random() * editable)
        const branch = evaluate(route.slice(0, from))
        if (branch && !limit()) {
          const moves = expand(branch, profile, grid ? pick(grid.waits) : iteration % 7 === 5 ? 1 : 0)
          const options = moves.filter(m => m.action.id !== route[from].actionId ||
            m.step.startTick !== route[from].startTick)
          const move = pick(options.slice(0, 5))
          const carry = iteration % 4 === 2 ? [] : route.slice(from + (iteration % 4 === 3 ? 0 : 1))
          if (move) {
            const changed = evaluate([...branch.steps, move.step])
            if (changed) {
              keep(branch, options, move)
              continueRoute(changed, profile, carry)
            }
          } else continueRoute(branch, profile, route.slice(from + 1))
        }
      }
    }
    stall = report.calls === before ? stall + 1 : 0
  }
  for (const alt of frontier.values()) note('pruned', alt.steps.at(-1)!.actionId, alt.bucket)
  return finalize()
}
