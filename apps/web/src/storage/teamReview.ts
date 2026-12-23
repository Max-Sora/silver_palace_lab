import {
  ACTION_MAP, CHARACTER_MAP, createDefaultFormulaConfig, describeWindow, ENEMY_MAP, reviewRotation,
  type ReviewInput, type RotationSummary,
} from '@sp-lab/engine'

/** A row is a compact index; the input is fetched only for a selected row. */
export interface PublicTeam {
  key: string
  driver: number
  members: Array<{ id: string; potential: number; motive: string | null; refinement: number }>
  opening: 0 | 100
  seconds: number
  enemyId: string
  dps: number
  damage: number
  switches: number
  steps: number
  plans: number
  source: string
  route: 'regular' | 'advanced'
  method: string
}
export type TeamLabel = Pick<PublicTeam, 'driver' | 'opening' | 'plans' | 'source' | 'route' | 'method'>
export interface TeamPage {
  rules: string
  rows: PublicTeam[]
  page: number
  pages: number
  count: number
  scenarios: number
  shared?: string[]
  pageSize: number
}
export interface TeamFile { rules: string; input: ReviewInput; summary: RotationSummary; key: string; driver: number }

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    const fields = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    return '{' + fields.map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}'
  }
  return JSON.stringify(value)
}

export function keyMaterial(rules: string, driver: number, input: ReviewInput) {
  return canonical({ format: 1, rules, formula: createDefaultFormulaConfig(), driver, policy: 'all-active-longest-field', input })
}

export function inspectPlan(input: ReviewInput, label: TeamLabel, key: string) {
  const s = input.rotationSettings
  if (!s.battleWindowTicks || s.mode !== 'single' || !s.executionClock || s.stopAtKill ||
      ![0, 100].includes(label.opening) || !['regular', 'advanced'].includes(label.route) ||
      !Number.isInteger(label.plans) || label.plans < 1 || !label.source || !label.method ||
      input.steps.some(step => ACTION_MAP.get(step.actionId)?.requiresEnemyAttack)) throw new Error('不是已覆盖的固定窗条件')
  const review = reviewRotation(input, createDefaultFormulaConfig())
  if (!review.summary) throw new Error((review.issue?.step ? `第 ${review.issue.step} 步 · ` : '') + review.issue?.message)
  const summary = review.summary
  const score = describeWindow(review.timeline)
  if (score.field[label.driver] !== Math.max(...score.field) || !score.casts.every(Boolean)) throw new Error('站场或四人出场条件不符')
  const members = input.team.map(b => {
    const id = b.characterId!
    const resources = s.startResources?.[id]
    if (resources?.ultimate !== CHARACTER_MAP.get(id)!.ultMax * label.opening / 100 || resources.reactor !== 0) {
      throw new Error('初始能量与摘要不一致')
    }
    return { id, potential: b.constellation, motive: b.motiveId, refinement: b.motiveRefinement }
  })
  const row: PublicTeam = {
    key, members, ...label, seconds: input.totalSeconds, enemyId: input.enemyId,
    dps: summary.dps, damage: summary.totalDamage, switches: score.switches, steps: input.steps.length,
  }
  return { row, summary, timeline: review.timeline, end: review.end }
}

export function checkPage(data: TeamPage, rules: string) {
  if (!rules || data?.rules !== rules) throw new Error('当前版本尚未覆盖，请更新试点数据')
  const integer = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min
  if (!integer(data.pageSize, 1) || data.pageSize > 24 || !integer(data.count) || !integer(data.scenarios) || !integer(data.page, 1) || !integer(data.pages, 1) ||
      !Array.isArray(data.rows) || data.rows.length > 24 || data.rows.length > data.count ||
      data.rows.some(r => !/^[a-f0-9]{64}$/.test(r.key) || r.members?.length !== 4 || !integer(r.driver) || !r.members[r.driver] ||
        !ENEMY_MAP.has(r.enemyId) || !['regular', 'advanced'].includes(r.route) || ![0, 100].includes(r.opening) ||
        !(r.seconds > 0 && r.seconds <= 180) || !integer(r.plans, 1) || !integer(r.dps) || !integer(r.damage) ||
        r.members.some(m => !CHARACTER_MAP.has(m.id)))) throw new Error('试点列表不完整')
  return data
}

export async function verifyFile(file: TeamFile, row: PublicTeam, rules: string) {
  if (!rules || file?.rules !== rules || row.key !== file.key || row.driver !== file.driver) throw new Error('摘要和输入版本不一致')
  const payload = new TextEncoder().encode(keyMaterial(rules, file.driver, file.input))
  const value = new Uint8Array(await crypto.subtle.digest('SHA-256', payload))
  if (Array.from(value, x => x.toString(16).padStart(2, '0')).join('') !== row.key) throw new Error('排轴内容与缓存键不符')
  const { driver, opening, plans, source, route, method } = row
  const check = inspectPlan(file.input, { driver, opening, plans, source, route, method }, row.key)
  if (canonical(check.row) !== canonical(row) || canonical(check.summary) !== canonical(file.summary)) {
    throw new Error('本机重放与预计算摘要不一致，已停止载入')
  }
  return { ...check, input: file.input }
}
