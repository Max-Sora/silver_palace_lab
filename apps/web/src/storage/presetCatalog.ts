import {
  ACTION_MAP, CHARACTER_MAP, ENEMY_MAP, createDefaultFormulaConfig, describeWindow, reviewRotation,
  type ReviewInput,
} from '@sp-lab/engine'
import { canonical, verifyFile, type PublicTeam, type TeamFile } from './teamReview'

export type Form = 'regular' | 'advanced' | 'easy' | 'original' | 'search'
export type Member = PublicTeam['members'][number]
export interface Preset {
  id: string
  group: string
  title: string
  ref: string
  form: Form
  kind: 'fixed' | 'native'
  note: string
  row: PublicTeam
  /** Compact summary of the V5 origin. Raw keys are separate and never imported as a V6 score. */
  edition?: { source: number; target: string; prior: number; current: number; owner: string }
  variant?: string
  archive?: string
  history?: string
}
export interface Profile {
  id: string
  label: string
  section: string
  query: string
  alias?: string
  shard?: string
  count?: number
  reason?: string
}
export interface FindingSample {id:string;title:string;p:number;start:number;choices:Record<string,[string,number]>}
export interface Catalog {
  findings?:Record<string,FindingSample[]>
  rules: string
  schema: 1
  groups: Profile[]
  entries: Preset[]
  blocked?: {id: string; ref: string; group: string; archive: string; title: string; reason: string; members: Member[]; steps: number; opening: number}[]
  board?: import('./rosterBoard').Board
  pilot?: boolean
}
export interface HistoryItem {
  id: string
  driver: number
  members: Member[]
  opening: number
  seconds: number
  history: string
  steps: number[]
  dps: number[]
  raw: string
  linked?: string
  title?: string
  originalFile?: boolean
}
export type PresetCheck = Awaited<ReturnType<typeof verifyFile>>
export const decoder = new TextDecoder()
export const formName: Record<Form, string> = { regular: '常规', advanced: '进阶', easy: '简化', original: '原始', search: '新搜' }
export const defaultKey = 'sp-preset-start-v1'
export type Query = ReturnType<typeof initialQuery>
export const initialQuery = () => ({
  group: '', driver: '', member: '', potential: '', motive: '', enemy: 'standard_boss_80',
  seconds: '60', opening: '100', form: 'regular', search: '',
})
export function clearQuery() {
  return { ...initialQuery(), seconds: '', opening: '', form: '', enemy: '' }
}
export function matchesTeam(r: Pick<HistoryItem, 'members' | 'driver' | 'opening' | 'seconds'>, q: Query) {
  const lead = r.members[r.driver]
  return (!q.seconds || r.seconds === Number(q.seconds)) &&
    (!q.opening || r.opening === Number(q.opening)) && (!q.driver || lead.id === q.driver) &&
    (!q.potential || lead.potential === Number(q.potential)) &&
    (!q.member || r.members.some(m => m.id === q.member)) && (!q.motive || r.members.some(m => m.motive === q.motive))
}
export function matchesPreset(p: Preset, q: Query) {
  return matchesTeam(p.row, q) && (!q.group || p.group === q.group) &&
    (!q.form || p.form === q.form) && (!q.enemy || p.row.enemyId === q.enemy) &&
    (!q.search || [p.title, p.id, p.ref, p.row.source, p.edition?'系列转制 少年的烦恼':'', ...p.row.members.map(m => CHARACTER_MAP.get(m.id)?.name)].join(' ').toLowerCase().includes(q.search.trim().toLowerCase()))
}
export function slicePage<T>(list: T[], page: number, limit = 6) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('分页大小不合法')
  const pages = Math.max(1, Math.ceil(list.length / limit))
  const current = Math.max(1, Math.min(pages, Math.floor(page) || 1))
  return { pages, current, count: list.length, rows: list.slice((current - 1) * limit, current * limit) }
}
export const isHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
export function validateCatalog(data: Catalog, rules: string) {
  if (!rules || data?.rules !== rules) throw Error('预设规则已失效，请更新配套数据')
  if (data.schema !== 1 || !Array.isArray(data.entries) || !Array.isArray(data.groups)) throw Error('目录结构不完整')
  const groups = new Set(data.groups.map(g => g.id))
  if (groups.size !== data.groups.length || data.groups.some(g => !g.id || !g.label || (g.shard && !isHash(g.shard)))) throw Error('档案重复或缺失')
  const ids = new Set<string>()
  for (const p of data.entries) {
    const r = p.row
    if (!p.id || !p.ref || ids.has(p.id) || !groups.has(p.group) || !(p.form in formName) ||
        !['fixed', 'native'].includes(p.kind) || !isHash(r?.key) || !ENEMY_MAP.has(r.enemyId) ||
        !Number.isInteger(r.driver) || !r.members?.[r.driver] || r.members.length !== 4 ||
        r.members.some(m => !CHARACTER_MAP.has(m.id)) || !Number.isSafeInteger(r.steps) || r.steps < 1 ||
        (p.archive && !isHash(p.archive))) throw Error('预设重复或条目无效')
    ids.add(p.id)
  }
  return data
}
export async function shaText(bytes: Uint8Array<ArrayBuffer>) {
  const value = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(value, x => x.toString(16).padStart(2, '0')).join('')
}
export function nativeMaterial(rules: string, driver: number, input: ReviewInput) {
  return canonical({ rules, driver, input, policy: 'native-original-v1' })
}
// Repeatable references retain their exact clock. No fixed-window or enemy-event result
// can be admitted via this route. The separate policy is never used for public rankings.
export function inspectReference(input: ReviewInput, driver: number) {
  const settings = input.rotationSettings
  if (settings.mode !== 'repeatable' || settings.battleWindowTicks || settings.stopAtKill || settings.startResources ||
    !input.team[driver] || input.steps.some(s => ACTION_MAP.get(s.actionId)?.requiresEnemyAttack)) {
    throw Error('当前参考轴依赖未支持的目标或外部事件')
  }
  const checked = reviewRotation(input, createDefaultFormulaConfig())
  if (!checked.summary) throw Error(checked.issue?.message || '原生轴重放失败')
  const score = describeWindow(checked.timeline)
  const members = input.team.map(m => ({ id: m.characterId!, potential: m.constellation, motive: m.motiveId, refinement: m.motiveRefinement }))
  const opening = checked.timeline.snapshots[0].slotUlt.every((n, i) => n === CHARACTER_MAP.get(members[i].id)!.ultMax) ? 100 : 0
  if (!opening && checked.timeline.snapshots[0].slotUlt.some(n => n !== 0)) throw Error('参考轴为自定义开局，待单独复核')
  return { ...checked, summary: checked.summary, data: { members, driver, opening: opening as 0 | 100, seconds: input.totalSeconds,
    enemyId: input.enemyId, steps: input.steps.length, switches: score.switches, damage: checked.summary.totalDamage, dps: checked.summary.dps } }
}
export async function verifyPreset(file: TeamFile, preset: Preset, rules: string): Promise<PresetCheck> {
  const r = preset.row
  if (preset.kind === 'fixed') return verifyFile(file, r, rules)
  if (!rules || file.rules !== rules || file.driver !== r.driver || file.key !== r.key ||
    await shaText(new TextEncoder().encode(nativeMaterial(rules, r.driver, file.input))) !== r.key) throw Error('原生输入校验失败')
  const c = inspectReference(file.input, r.driver)
  if (canonical({ ...r, ...c.data }) !== canonical(r) || canonical(c.summary) !== canonical(file.summary)) throw Error('参考轴摘要不一致')
  return { input: file.input, row: r, timeline: c.timeline, end: c.end, summary: c.summary }
}
export async function readCatalogJson<T>(path: string, signal?: AbortSignal, expected?: string): Promise<T> {
  const response = await fetch(new URL('./presets/' + path, document.baseURI), {
    signal, mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: expected ? 'default' : 'no-cache',
  })
  if (!response.ok) throw Error('预设文件未找到或不可用（HTTP ' + response.status + '）')
  if (!response.headers.get('content-type')?.includes('application/json')) throw Error('服务返回非 JSON 内容，请检查静态目录与页面回退')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (expected && (!isHash(expected) || await shaText(bytes) !== expected)) throw Error('分片内容校验失败')
  return JSON.parse(decoder.decode(bytes))
}
export function getCatalog(signal?: AbortSignal) {
  return readCatalogJson<Catalog>('index.json', signal).then(data => validateCatalog(data, __REVIEW_RULES__))
}
export async function getPreset(item: Preset, signal?: AbortSignal) {
  if (!isHash(item.row.key)) throw Error('预设标识无效')
  const file = await readCatalogJson<TeamFile>('team/' + item.row.key + '.json', signal)
  return verifyPreset(file, item, __REVIEW_RULES__)
}

export interface Original {
  title?: string
  reason?: string
  dps?: number
  actions?: [number, string, number][]
  paths?: [number, string, number][][]
  [field: string]: unknown
}
/** Legacy restores already carry a content-addressed original. Do not require
 * an additional list file or publish a private, unreviewed source. These members
 * describe the restored V6 reference. Show V5 scores only from its own payload. */
export function linkedHistory(entries:Preset[],group:string){
  const bySource=new Map<string,HistoryItem>()
  for(const p of entries){
    if(p.group!==group||!p.archive||!isHash(p.archive)||bySource.has(p.archive))continue
    const {driver,members,opening,seconds}=p.row
    bySource.set(p.archive,{id:p.ref,title:p.title,driver,members,opening,seconds,
       originalFile:true,history:'已公开原档',steps:[],dps:[],raw:p.archive,linked:p.id})
  }
  return [...bySource.values()]
}
export async function historyPage(g: Profile, signal: AbortSignal) {
  if (!isHash(g.shard)) throw Error('没有对应历史分片')
  const data = await readCatalogJson<{ group: string; rules: string; rows: HistoryItem[] }>('list/' + g.shard + '.json', signal, g.shard)
  if (data.rules !== __REVIEW_RULES__ || data.group !== g.id || data.rows?.length !== g.count) throw Error('历史档案已失效')
  return data.rows
}
export async function getOriginal(key: string, signal: AbortSignal, group?: string, id?: string): Promise<Original> {
  if (!isHash(key)) throw Error('档案标识无效')
  if (!group) return readCatalogJson('original/' + key + '.json', signal, key)
  const res = await fetch(new URL('./presets/raw/' + key + '.bin', document.baseURI), { mode: 'same-origin', signal, credentials: 'omit', redirect: 'error' })
  if (!res.ok) throw Error('历史文件缺失')
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (await shaText(bytes) !== key) throw Error('历史文件校验失败')
  const json = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
  const row = json.rows.find((r: { id: string }) => r.id === id)
  if (json.group !== group || !row) throw Error('历史记录不匹配')
  return { ...row, config: json.config }
}

// A distributable build may only contain the examples generated from the public engine.
export function publicFactoryCatalog(data: Catalog, rules: string) {
  validateCatalog(data, rules)
  if (data.blocked?.length || data.board || data.pilot || data.groups.some(g => g.section !== '原生示例' || g.shard) ||
      data.entries.some(p => p.archive || p.edition || p.history || p.row.source !== '原生示例' || p.kind !== 'fixed')) {
    throw Error('公开包仅允许原生示例')
  }
  return data
}
