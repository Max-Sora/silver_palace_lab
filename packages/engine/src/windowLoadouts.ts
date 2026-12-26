import { CATALYST_MAP, CHARACTER_MAP, ENEMY_MAP, MOTIVE_MAP, REVELATION_MAP, getMaxRevelationStudyLevels } from './catalog'
import { optimizeTeamCatalysts } from './catalystOptimizer'
import { getEquippedGear, resolveOwnedGear } from './gear'
import { rankLoadoutForSlot, type CharacterLoadoutRankingResult } from './ranking'
import { checkReviewTeam, reviewRotation, type ReviewInput } from './rotationReview'
import { legalResearchTerms, getRevelationResearchLevels, REVELATION_RESEARCH_MAP } from './revelationResearch'
import { getSkillLevelCap } from './talents'
import { getMotiveRefinement, getMotiveRefinementCap } from './stats'
import { describeWindow, type WindowSummary } from './windowMetrics'
import { inputKey, searchBattleWindow } from './windowSearch'
import type { FormulaConfig, PlayerBoxSnapshot, RotationStep, TeamMemberBuild, TimelineResult } from './types'

export type GearScope = 'theory' | 'recorded' | 'owned'
export type GearKind = 'current' | 'motive' | 'suit' | 'mixed' | 'book' | 'note' | 'growth' | 'pair' | 'quick' | 'catalyst'
export interface GearChoice {
  id: string
  kind: GearKind
  label: string
  patch: Partial<TeamMemberBuild>
  /** Only the native team catalyst optimizer may propose a change across all four slots. */
  catalysts?: string[][]
  icon?: string
  description?: string
  quickDps?: number
  blocked?: string
  warning?: string
}
export interface WindowGearInput {
  input: ReviewInput
  config: FormulaConfig
  slot: number
  driverSlot?: number
  scope: GearScope
  box?: PlayerBoxSnapshot
}

const bookKey = (id: string, study: number[], notes: TeamMemberBuild['revelationResearch']) =>
  JSON.stringify([id, study, Array.from({ length: 4 }, (_, i) => {
    const entry = notes?.[i]
    return entry ? [entry.id, entry.level] : null
  })])

/** Match copies, not just catalogue IDs. A quick-box set is an availability entry, not four exact UIDs. */
export function inventoryIssue(team: TeamMemberBuild[], box: PlayerBoxSnapshot) {
  const used = new Set<string>()
  function consume<T extends { uid: string }>(items: T[], matches: (item: T) => boolean) {
    const item = items.find(i => i.uid && !used.has(i.uid) && matches(i))
    if (item) used.add(item.uid)
    return Boolean(item)
  }
  for (const b of team) {
    const actor = CHARACTER_MAP.get(b.characterId ?? '')?.name ?? '角色'
    const owned = box.characters.find(item => item.characterId === b.characterId)
    if (!owned || b.constellation > owned.constellation || b.level > owned.level ||
        Object.values(b.skillLevels).some(n => Math.min(n, getSkillLevelCap(b)) > owned.skillLevel)) return actor + ' 的练度超出仓库记录'
    if (b.motiveId && !consume(box.motives, i => i.motiveId === b.motiveId && i.refinement === b.motiveRefinement)) {
      return actor + ' 的动机或共感层数不符，或该实例已被占用'
    }
    if (b.revelationId) {
      const wanted = bookKey(b.revelationId, b.revelationStudyLevels, b.revelationResearch)
      if (!consume(box.revelations, i => bookKey(i.revelationId, i.studyLevels, i.research) === wanted)) {
        return actor + ' 的启示、研读或附记无可用同配置实例'
      }
    }
    for (const piece of getEquippedGear(b)) {
      if (box.mode === 'exact') {
        if (!consume(box.exactGears, row => {
          const actual = resolveOwnedGear(row)
          return actual?.id === piece.id && actual.refinement === piece.refinement
        })) return actor + ' 的行装品质、等级、精炼或占用不符'
      } else if (!box.availableSuitIds.includes(piece.suitId) ||
          box.quickGearRarity !== piece.rarity || box.quickGearLevel !== piece.level ||
          (box.quickGearRefinement ?? 0) !== piece.refinement) {
        return actor + ' 的行装不符合快速仓库档位'
      }
    }
    if (b.catalystIds?.some(id => !box.availableCatalystIds?.includes(id))) return actor + ' 的催化剂无持有记录'
  }
}

const commonKeys = ['motiveId', 'motiveRefinement', 'suitId', 'gearIds', 'gearRefinements',
  'suitPieceCount', 'revelationId', 'revelationStudyLevels', 'revelationResearch']
const growthKeys = ['constellation', 'motiveRefinement', 'skillLevels', 'revelationStudyLevels', 'revelationResearch']

export function withGear(team: TeamMemberBuild[], slot: number, choice: GearChoice) {
  // Worker JSON messages omit undefined properties. A new item must not inherit the old item's upgrades.
  const patch = { ...(choice.patch.gearIds && { gearRefinements: undefined }),
    ...(choice.patch.revelationId && { revelationResearch: undefined }), ...choice.patch }
  return team.map((b, i) => ({
    ...b, ...(b.slot === slot ? patch : {}),
    ...(choice.catalysts && { catalystIds: [...choice.catalysts[i]] }),
  }))
}

/** A loadout may be admissible even when its old rotation no longer works. */
export function gearIssue(q: WindowGearInput, c: GearChoice): string | undefined {
  if (c.blocked) return c.blocked
  const { scope, box, slot, input } = q
  const before = input.team[slot]
  try {
    if (Object.keys(c.patch).some(k => !(c.kind === 'growth' ? growthKeys : commonKeys).includes(k))) return '只允许替换装备或指定养成项'
    const team = withGear(input.team, slot, c)
    checkReviewTeam(team, q.config)
    const b = team[slot]
    if (!before || !b || b.characterId !== before.characterId) return '不能更换角色'
    const prior = REVELATION_MAP.get(before.revelationId ?? '')
    const book = REVELATION_MAP.get(b.revelationId ?? '')
    if (b.motiveId && b.motiveRefinement > getMotiveRefinementCap(MOTIVE_MAP.get(b.motiveId)!)) return '动机共感超出上限'
    // Historic editor presets may store non-zero placeholders in unused columns. Never activate those.
    if (b.revelationStudyLevels.some((level, i) => level > getMaxRevelationStudyLevels(book)[i] &&
      (book?.substats[i] || prior?.substats[i] || before.revelationStudyLevels[i] !== level))) return '研读等级超过启示上限'
    if (c.patch.gearIds) {
      const set = getEquippedGear(b)
      const same = set.length > 0 && set.every(p => p.suitId === set[0].suitId)
      if ((same ? set[0].suitId : null) !== b.suitId || b.suitPieceCount !== (same ? set.length : 0)) return '行装件数与套装不匹配'
    }
    // Recorded legacy/manual builds remain replayable. Never manufacture a note on a
    // different book or offer a new note outside its pool. Owned copies keep their own rolls.
    if(scope!=='owned' && (before.revelationId!==b.revelationId || c.patch.revelationResearch&&
      JSON.stringify(b.revelationResearch)!==JSON.stringify(before.revelationResearch))) {
      const terms=legalResearchTerms(book?.enchantmentPools)
      if(b.revelationResearch?.some(n=>n&&!terms.has(n.id)))return '所选附记不在此版本启示的可选池内'
    }
    if (scope === 'owned') return box ? inventoryIssue(team, box) : '缺少当前个人仓库'
    if (before.revelationId !== b.revelationId) {
      if (scope === 'theory' && book?.rarity !== 5) return '公开理论只推荐五星启示'
      if (scope === 'recorded' && book?.rarity !== prior?.rarity) return '记录对照不改变星级'
    }
    if (c.kind !== 'growth' && b.revelationStudyLevels.some((lv, i) => before.revelationStudyLevels[i] !== lv)) {
      return '不能改变研读预算'
    }
    const ranks = (m: TeamMemberBuild) => Array.from({ length: 4 }, (_, i) => m.revelationResearch?.[i]?.level ?? null)
    if(c.kind==='growth' && c.patch.revelationResearch) {
      const changes = ranks(b).filter((n,i)=>n!==ranks(before)[i])
      if (changes.length>1 || ranks(b).some((_,i)=>b.revelationResearch?.[i]?.id!==before.revelationResearch?.[i]?.id) ||
          Object.keys(c.patch).length!==1) return '附记升级只允许改变一个已有词条的等级'
      return
    }
    if (JSON.stringify(ranks(b)) !== JSON.stringify(ranks(before))) return '不能补附记槽或改变该槽的等级'
  } catch (error) { return error instanceof Error ? error.message : '装备不合法' }
}

export function windowRankOptions(q: WindowGearInput) {
  const { input, scope, slot, config } = q
  const box = scope === 'owned' ? q.box : undefined
  if (scope === 'owned' && !box) throw new Error('缺少个人仓库')
  const enemy = ENEMY_MAP.get(input.enemyId)
  if (!enemy) throw new Error('目标不可用')
  return { team: input.team, steps: input.steps, slot, enemy, formulaConfig: config,
    endTick: Math.round(input.totalSeconds * 10), rotationSettings: input.rotationSettings, preserveInvestment: true,
    bookPool: scope, ownedMotives: box?.motives, ownedRevelations: box?.revelations,
    suitInventory: box && { mode: box.mode, availableSuitIds: box.availableSuitIds, exactGears: box.exactGears } }
}

export function rankWindowGear(q: WindowGearInput) {
  const result = rankLoadoutForSlot(windowRankOptions(q))
  if (!result) throw new Error('请选择队员')
  return result
}

const current = (): GearChoice => ({ id: 'current', kind: 'current', label: '当前配置', patch: {} })

export function gearChoices(q: WindowGearInput, ranking: CharacterLoadoutRankingResult) {
  const member = q.input.team[q.slot]
  const all: GearChoice[] = [current()]
  for (const m of ranking.motives) {
    if (m.isCurrent) continue
    all.push({ kind: 'motive', id: 'motive-' + m.id, label: m.name, icon: m.iconUrl, description: m.desc,
      quickDps: m.dps, blocked: m.stockIssue, warning: m.rotationCheck?.detail ?? m.rotationCheck?.label,
      patch: { motiveId: m.id, motiveRefinement: m.refinement } })
  }
  for (const s of ranking.suits) {
    if (s.isCurrent) continue
    const mixed = s.id === 'mixed'
    all.push({ kind: mixed ? 'mixed' : 'suit', id: 'suit-' + s.id, label: mixed ? '散件混搭' : s.name,
      icon: s.iconUrl, quickDps: s.dps, description: s.effectText + (s.thresholdDesc ?? ''),
      blocked: s.stockIssue ?? (s.gearIds?.length !== 4 ? '缺少合法四个部位' : undefined),
      warning: s.rotationCheck?.detail ?? s.rotationCheck?.label,
      patch: { suitId: mixed ? null : s.id, gearIds: s.gearIds, gearRefinements: s.gearRefinements, suitPieceCount: mixed ? 0 : 4 } })
  }
  for (const r of ranking.revelations) {
    if (r.isCurrent) continue
    all.push({ kind: 'book', id: 'book-' + r.id, label: r.name, icon: r.iconUrl, description: r.passiveText,
      quickDps: r.dps, blocked: r.stockIssue, warning: r.rotationCheck?.detail ?? r.rotationCheck?.label,
      patch: { revelationId: r.id, revelationStudyLevels: r.studyLevels, revelationResearch: r.research } })
  }
  for (const n of ranking.researchNotes) {
    if (n.isCurrent) continue
    all.push({ kind: 'note', id: 'note-' + n.id, label: `第 ${n.slot + 1} 槽 · ${n.label}`,
      quickDps: n.dps, warning: n.rotationCheck?.detail ?? n.rotationCheck?.label,
      patch: { revelationResearch: n.research } })
  }
  const { combinedDps, improved, combinedDeltaPct: _, ...gear } = ranking.bestLoadout
  if (improved) all.push({ kind: 'quick', id: 'quick', label: '快速排行组合', quickDps: combinedDps,
    patch: { ...gear, suitPieceCount: gear.suitId ? gear.gearIds?.length ?? member.suitPieceCount : 0 } })
  if (q.scope === 'owned' && q.box) {
    for (const item of q.box.revelations) {
      const r = REVELATION_MAP.get(item.revelationId)
      const key = bookKey(item.revelationId, item.studyLevels, item.research)
      if (!r || key === bookKey(member.revelationId ?? '', member.revelationStudyLevels, member.revelationResearch) ||
          all.some(c => c.kind === 'book' && bookKey(c.patch.revelationId!, c.patch.revelationStudyLevels!, c.patch.revelationResearch) === key)) continue
      all.push({ kind: 'book', id: `book-${r.id}-copy-${all.length}`, label: r.name, icon: r.iconUrl, description: r.passiveText,
        patch: { revelationId: r.id, revelationStudyLevels: item.studyLevels, revelationResearch: item.research } })
    }
    // Keep lower refinements and duplicate copies when the top instance is already in use.
    for (const item of q.box.motives) {
      const m = MOTIVE_MAP.get(item.motiveId)
      if (!m || m.profession !== CHARACTER_MAP.get(member.characterId!)?.profession ||
          (member.motiveId === m.id && member.motiveRefinement === item.refinement) ||
          all.some(c => c.patch.motiveId === m.id && c.patch.motiveRefinement === item.refinement)) continue
      all.push({ kind: 'motive', id: `motive-${m.id}-${item.refinement}`, label: m.name, icon: m.iconUrl,
        description: getMotiveRefinement(m, item.refinement)?.desc,
        patch: { motiveId: m.id, motiveRefinement: item.refinement } })
    }
  }
  return all.map(c => ({ ...c, blocked: gearIssue(q, c) }))
}

export function investmentTracks(b: TeamMemberBuild) {
  const tracks: Array<{id:string; name:string; current:number; options:GearChoice[]}>=[]
  function track(id:string,name:string,current:number,values:readonly number[],patch:(v:number)=>Partial<TeamMemberBuild>,prefix='Lv.'){
    tracks.push({id,name,current:values.indexOf(current),options:values.map(n=>({
      id:'growth-'+id+'-'+n,kind:'growth',label:name+' '+prefix+n,patch:patch(n)
    }))})
  }
  const levels=(n:number,start=0)=>Array.from({length:n-start+1},(_,i)=>start+i)
  track('potential','潜能',b.constellation,levels(6),constellation=>({constellation}),'P')
  const m=MOTIVE_MAP.get(b.motiveId??'')
  track('refine','动机共感',b.motiveRefinement,m?levels(getMotiveRefinementCap(m),1):[],motiveRefinement=>({motiveRefinement}),'R')
  const labels={ basic:'普攻', skill:'技能', ultimate:'绝技', chain:'奇袭' }
  for(const k of Object.keys(labels) as (keyof typeof labels)[]){
    track(k,labels[k],b.skillLevels[k],levels(getSkillLevelCap(b),1),n=>({skillLevels:{...b.skillLevels,[k]:n}}))
  }
  const rev=REVELATION_MAP.get(b.revelationId??'')
  rev?.substats.forEach((s,i)=>track('study'+i,'研读 '+(i+1)+' · '+s.label,b.revelationStudyLevels[i],levels(getMaxRevelationStudyLevels(rev)[i]),v=>{
    const study: TeamMemberBuild['revelationStudyLevels']=[...b.revelationStudyLevels]
    study[i]=v
    return {revelationStudyLevels:study}
  }))
  b.revelationResearch?.forEach((a,i)=>{
    if(a)track('note'+i,'附记 '+(i+1)+' · '+REVELATION_RESEARCH_MAP.get(a.id)?.name,a.level,getRevelationResearchLevels(a.id),
      level=>({revelationResearch:b.revelationResearch!.map((t,j)=>i===j?{...a,level}:t)}),'+')
  })
  return tracks
}

export function growthChoices(q: WindowGearInput) {
  const b = q.input.team[q.slot]
  const rows: GearChoice[] = []
  const add = (id: string, label: string, patch: GearChoice['patch']) => rows.push({ id: 'growth-' + id, label, patch, kind: 'growth' })
  if (b.constellation < 6) add('potential', `潜能 P${b.constellation + 1}`, { constellation: b.constellation + 1 })
  if (b.motiveId && b.motiveRefinement < getMotiveRefinementCap(MOTIVE_MAP.get(b.motiveId)!)) {
    add('refine', `动机共感 R${b.motiveRefinement + 1}`, { motiveRefinement: b.motiveRefinement + 1 })
  }
  const names = { basic: '普攻', chain: '奇袭', skill: '技能', ultimate: '绝技' }
  for (const k of Object.keys(names) as Array<keyof typeof names>) {
    if (b.skillLevels[k] < getSkillLevelCap(b)) add(k, `${names[k]} Lv.${b.skillLevels[k] + 1}`,
      { skillLevels: { ...b.skillLevels, [k]: b.skillLevels[k] + 1 } })
  }
  const book = REVELATION_MAP.get(b.revelationId ?? '')
  if(book) for(const group of investmentTracks(b).slice(6)){
    const next=group.options[group.current+1]
    if(next)rows.push(next)
  }
  return rows.map(c => ({ ...c, blocked: gearIssue(q, c) }))
}

export function gearPair(a: GearChoice, b: GearChoice): GearChoice {
  // An owned revelation always keeps its own notes; gearIssue will reject any nonexistent pair.
  return { kind: 'pair', id: a.id + '+' + b.id, label: a.label + ' × ' + b.label,
    patch: { ...a.patch, ...b.patch }, icon: a.icon || b.icon, blocked: a.blocked ?? b.blocked }
}

function coverage(spans: TimelineResult['buffSpans'], end: number) {
  let covered = 0, previous = 0
  for (const { startTick, endTick } of [...spans].sort((a, b) => a.startTick - b.startTick)) {
    const right = Math.min(end, endTick)
    covered += Math.max(0, right - Math.max(startTick, previous))
    previous = Math.max(previous, right)
  }
  return covered / end
}

export interface EquipmentReplay {
  problem?: string
  failedStep?: number
  score?: WindowSummary
  /** Missing event sources must stay distinguishable from zero triggers. */
  triggers?: number
  applications?: number
  uptime?: number
  spans?: Array<{ name: string; share: number }>
  steps?: RotationStep[]
}

export function evaluateGear(q: WindowGearInput, choice: GearChoice, steps = q.input.steps): EquipmentReplay {
  const problem = gearIssue(q, choice)
  if (problem) return { problem }
  const { slot, input } = q
  const team = withGear(input.team, slot, choice)
  const motive = MOTIVE_MAP.get(team[slot].motiveId ?? '')
  try {
    const { issue, timeline: t } = reviewRotation({ ...input, team, steps }, { ...q.config,
      captureActionDetails: false, captureMotiveTriggers: true })
    if (issue) return { failedStep: issue.step, problem: (issue.step ? `第 ${issue.step} 步 · ` : '') + issue.message }
    const events = t.motiveTriggers?.filter(e => e.slot === slot && e.id === motive?.id) ?? []
    const tracked = motive && getMotiveRefinement(motive, team[slot].motiveRefinement)?.combatAffixes?.events?.length
    const group = t.buffSpans.filter(b => b.sourceSlot === slot && b.startTick < t.totalTicks)
    const motiveBuffs = group.filter(b => motive && (b.sourceName === motive.name || b.id.startsWith(`motive_${motive.id}_`)))
    const rules = events.filter(ev => !ev.rule.startsWith('motive_special_'))
    const applications = events.length - rules.length
    return { score: { ...describeWindow(t, team[0].slot), dps:t.totalDamage / input.totalSeconds }, steps,
      triggers: tracked || rules.length ? rules.reduce((n, r) => n + r.count, 0) : undefined,
      applications: applications || undefined,
      uptime: motiveBuffs.length || tracked ? coverage(motiveBuffs, t.totalTicks) : undefined,
      spans: [...new Set(group.map(b => b.name))].map(name =>
        ({ name, share: coverage(group.filter(b => b.name === name), t.totalTicks) })) }
  } catch (error) { return { problem: error instanceof Error ? error.message : '重放失败' } }
}

const mechanic = /(充能|准备效率|反应釜|回能|能量|弹药|弹丸|装填|冷却|持续时间|全队|队友|其他角色|队伍)/
export function shortlistGear(q: WindowGearInput, pool: GearChoice[], requested: string[] = []) {
  const selected = new Map<string, GearChoice>()
  const add = (c?: GearChoice) => { if (c && !c.blocked && !gearIssue(q, c)) selected.set(c.id, c) }
  const perKind = (kind: GearKind) => pool.filter(c => c.kind === kind && !c.blocked)
  add(current())
  for (const k of ['motive', 'suit', 'mixed', 'book', 'note', 'quick'] as const) {
    const group = perKind(k)
    add(group[0])
    if (group.length > 1) {
      const different = group.slice(1).find(c => mechanic.test(c.description ?? c.label))
      add(different ?? group[1])
      group.filter(c => !!c.warning).slice(0, 2).forEach(add)
    }
  }
  const motives = perKind('motive')
  add(motives.find(c => MOTIVE_MAP.get(c.patch.motiveId ?? '')?.rarity === 4))
  add(motives.find(c => /队友|全队|队伍|其他角色/.test(c.description ?? '')))
  requested.forEach(id => add(pool.find(c => c.id === id)))
  for (const [a, b] of [['motive', 'book'], ['book', 'note'], ['suit', 'motive'], ['mixed', 'motive'], ['mixed', 'book'], ['suit', 'book']] as const) {
    const first = perKind(a)[0], second = perKind(b)[0]
    if (first && second) add(gearPair(first, second))
  }
  return [...selected.values()]
}

export interface JointRequest extends WindowGearInput {
  /** An explicit list supports a requested head-to-head or a complete small grid. */
  choices?: GearChoice[]
  include?: string[]
  catalysts?: boolean
  budget?: number
  seed?: number
  rounds?: 1 | 2
}
export interface GearComparison {
  choice: GearChoice
  fixed: EquipmentReplay
  /** First pass with only A0 as a seed, before sharing any discoveries. */
  independent?: EquipmentReplay
  planned: EquipmentReplay
  calls: number
  legal: number
  lastProblem?: string
}
export interface JointResult {
  baseline: GearComparison
  best: GearComparison
  quick?: GearComparison
  rows: GearComparison[]
  screened: number
  rounds: number
  budget: number
  legal: number
  calls: number
  crossChecks: number
  milestones: number[]
  excluded: Array<{ id: string; reason: string }>
  elapsedMs: number
}

export function catalystChoice(q: WindowGearInput): GearChoice {
  const r = optimizeTeamCatalysts({ ...windowRankOptions(q), availableCatalystIds:
    q.scope === 'owned' ? q.box?.availableCatalystIds ?? [] : undefined })
  const names = r.idsByMember.flatMap(ids => ids.map(id => CATALYST_MAP.get(id)?.name ?? '未知'))
  return { id: 'catalyst', kind: 'catalyst', label: '催化剂 · 全队分配', description: names.join('、'),
    quickDps: r.dps, patch: {}, catalysts: r.idsByMember }
}

function damage(r: EquipmentReplay) { return r.score?.totalDamage ?? -1 }

/** Bounded coordinate search. Every row has its own independent budget and the same initial rotation. */
export function optimizeWindowGear(q: JointRequest, ranking?: CharacterLoadoutRankingResult): JointResult {
  const start = performance.now()
  const { input, config, slot } = q
  const ticks = input.rotationSettings.battleWindowTicks
  const enemy = ENEMY_MAP.get(input.enemyId)
  if (!enemy || !ticks || ticks !== input.totalSeconds * 10 || input.rotationSettings.mode !== 'single' ||
      !input.rotationSettings.executionClock || input.rotationSettings.stopAtKill) throw new Error('联动优化需要独立的固定战斗窗口')
  const budget = q.budget ?? 48
  if (!Number.isInteger(budget) || budget < 4 || budget > 10000) throw new Error('单项重排预算应在 4 至 10000 之间')
  const excluded: JointResult['excluded'] = []
  const pool = q.choices ? [current(), ...q.choices] : gearChoices(q, ranking ?? rankWindowGear(q))
  const issue = gearIssue(q, current())
  if (issue) throw new Error(issue)
  const candidates = q.choices ? pool : shortlistGear(q, pool, q.include)
  if (!q.choices) {
    for (const c of pool) if (c.blocked) excluded.push({ id: c.id, reason: c.blocked })
  }
  if (q.catalysts) candidates.push(catalystChoice(q))
  const rows: GearComparison[] = []
  const keys = new Set<string>()
  for (const c of candidates) {
    if (keys.has(c.id)) continue
    keys.add(c.id)
    const reason = gearIssue(q, c)
    if (reason) {
      if (c.kind === 'current') throw new Error(reason)
      excluded.push({ id: c.id, reason })
      continue
    }
    const fixed = evaluateGear(q, c)
    rows.push({ choice: c, fixed, planned: fixed, calls: 0, legal: 0 })
  }
  const baseline = rows[0]
  if (!baseline?.fixed.score) throw new Error('原配置无法重放 · ' + (baseline?.fixed.problem ?? '未知'))
  if (q.driverSlot !== undefined && (baseline.fixed.score.field[q.driverSlot] !== Math.max(...baseline.fixed.score.field) ||
      !baseline.fixed.score.casts[q.driverSlot])) throw new Error('原轴与锁定的站场角色不一致')
  const requireAll = baseline.fixed.score.casts.every(Boolean)
  let best = baseline, rounds = 0, crossChecks = 0
  const milestones = [damage(baseline.fixed)]
  let shared: RotationStep[] | undefined
  const maxRounds = q.rounds === 1 ? 1 : 2
  for (let round = 1; round <= maxRounds; round++) {
    const incumbent = damage(best.planned)
    rounds++
    for (const row of rows) {
      const team = withGear(input.team, slot, row.choice)
      const seeds: RotationStep[][] = []
      for (const plan of [row.planned.steps, shared, input.steps]) {
        if (plan && !seeds.some(s => inputKey(s) === inputKey(plan))) seeds.push(plan)
      }
      // A failed A0 stays failed. Also offer its verified prefix as a separate starting point for replanning.
      const failed = row.fixed.failedStep
      if (failed && failed > 1 && !row.planned.score) seeds.push(input.steps.slice(0, failed - 1))
      const trial = searchBattleWindow({ team, enemy, config, battleTicks: ticks, driverSlot: q.driverSlot,
        startResources: input.rotationSettings.startResources, requireAll, budget,
        seed: (q.seed ?? 103) + (round - 1) * 7919, warmStarts: seeds })
      row.calls += trial.calls
      row.legal += trial.legal
      if (trial.rejectedSeeds.length) row.lastProblem = trial.rejectedSeeds[0]
      if (trial.best && trial.best.score.totalDamage > damage(row.planned)) {
        const verified = evaluateGear(q, row.choice, trial.best.steps)
        if (verified.score?.totalDamage !== trial.best.score.totalDamage) throw new Error('整队复核与试算不一致')
        row.planned = verified
      } else if (!trial.best && !row.planned.score) {
        row.planned = { problem: trial.error ?? '重排没有合法结果' }
      }
      if (round === 1) row.independent = row.planned
    }
    best = [...rows].sort((a, b) => damage(b.planned) - damage(a.planned))[0]
    const winner = best.planned.steps!
    // Try exactly the same winning sequence on every finalist (including G0) before the next round.
    for (const row of rows) {
      const replay = evaluateGear(q, row.choice, winner)
      crossChecks++
      if (damage(replay) > damage(row.planned)) row.planned = replay
      if (damage(row.planned) > damage(best.planned)) best = row
    }
    milestones.push(damage(best.planned))
    if (damage(best.planned) <= incumbent) break
    shared = winner
  }
  const checked = evaluateGear(q, best.choice, best.planned.steps)
  if (damage(checked) !== damage(best.planned)) throw new Error('最终整队复核失败')
  return { baseline, best, rows, screened: pool.length, rounds, budget, milestones, crossChecks, excluded,
    quick: rows.find(x => x.choice.kind === 'quick'), elapsedMs: performance.now() - start,
    calls: rows.reduce((sum, r) => sum + r.calls, 0), legal: rows.reduce((sum, r) => sum + r.legal, 0) }
}
