import { CHARACTER_MAP, type PersonalStudy, type JointTeam, type equalReplan } from '@sp-lab/engine'
import { isHash, readCatalogJson, shaText, verifyPreset, type Preset } from './presetCatalog'
import type { PublicTeam, TeamFile } from './teamReview'

export interface Division {
  slug: string
  label: string
  opening: 0 | 100
  teams: number
  count: number
  index: string
}
export interface Board {
  version: string
  rules: string
  pool?: string[]
  partial: boolean
  groups: Division[]
  budget: number
  archiveVersion?:string
  recommend?:Record<string,string>
  timing?:Record<string,string>
  joint?:{rules:string;reference?:string;seed:number;budget:number}
}
export type Metrics = [damage: number, swaps: number, steps: number, overlap: number, ult: number, dps: number, own?: number, field?: number, sameAxis?: number, paired?: number, sameAxisOwn?:number, pairedOwn?:number]
export type CompactRow = [id: string, slots: string, driver: number, regular: Metrics, advanced: Metrics | null, block: string]
export interface Result {
  id: string
  members: string[]
  leader: string
  team: string
  block: string
  regular: Metrics
  advanced: Metrics | null
}
export interface Choice { driver: string; must: string[]; omit: string[] }
export function emptyChoice(): Choice { return { driver: '', must: [], omit: [] } }
export function nextChoice(q: Choice, id: string, lead: boolean): Choice {
  if (lead) return { ...q, driver:q.driver === id ? '' : id, omit:q.omit.filter(x=>x!==id), must:q.must.filter(x=>x!==id) }
  if (q.driver === id) return { ...q, driver:'' }
  if (q.must.includes(id)) return { ...q, must:q.must.filter(x=>x!==id), omit:q.omit.concat(id) }
  if (q.omit.includes(id)) return { ...q, omit:q.omit.filter(x=>x!==id) }
  return { ...q, must:q.must.concat(id) }
}
export function parseRow([id,slots,index,regular,advanced,block]:CompactRow):Result {
  const members = slots.match(/.{4}/g) ?? []
  if (!isHash(id) || !isHash(block) || slots.length!==16 || !members[index] || members.some(m=>!CHARACTER_MAP.has(m)) ||
    new Set(members.map(m=>m==='1002'?'1001':m)).size!==4 ||
    [regular, ...(advanced?[advanced]:[])].some(a=>![6,8,10,12].includes(a.length) || (a.length===12 && (a[10]!>a[8]!||a[11]!>a[9]!)) || (a.length>=10 && (a[8]!<a[0]||a[9]!<a[8]!)) || a.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0)) ||
    advanced && advanced[0]<regular[0]) throw Error('全配队索引内容无效')
  return {id, members, leader:members[index],team:[...members].sort().join('-'),block,regular,advanced}
}
export type BoardMode = 'stock' | 'fixed' | 'paired'
export function divisionScore(metrics:Metrics, mode:BoardMode) {
  const d=metrics[mode==='stock'?0:mode==='fixed'?8:9]
  if(d===undefined)throw Error('本档尚无完整联合配装结果')
  return d
}
export function divisionAdvanced(r:Result, axis:string, mode:BoardMode) {
  if (!r.advanced||axis==='regular') return false
  if(axis==='advanced')return true
  const diff=divisionScore(r.advanced,mode)-divisionScore(r.regular,mode)
  return diff!==0 ? diff>0 : (r.advanced[1]-r.regular[1] || r.advanced[2]-r.regular[2])<0
}
export function rankTeams(data:Result[],q:Choice,advanced:boolean,asc=false,mode:BoardMode='stock',onlyAdvanced=false) {
  const byTeam = new Map<string,Result>()
  const axis=onlyAdvanced?'advanced':advanced?'all':'regular'
  const metric = (r:Result) => divisionAdvanced(r,axis,mode) ? r.advanced! : r.regular
  function compare(a:Result,b:Result,invert=false) {
    const x=metric(a),y=metric(b)
    return (invert?1:-1)*(divisionScore(x,mode)-divisionScore(y,mode)) || x[1]-y[1] || x[2]-y[2] || a.id.localeCompare(b.id)
  }
  for (const r of data) {
    if (onlyAdvanced && !r.advanced) continue
    if ((q.driver && q.driver!==r.leader) || q.must.some(k=>!r.members.includes(k)) || q.omit.some(k=>r.members.includes(k))) continue
    const current=byTeam.get(r.team)
    if (!current || compare(r,current)<0) byTeam.set(r.team,r)
  }
  return [...byTeam.values()].sort((a,b)=>compare(a,b,asc))
}
export async function loadDivision(board: Board, g: Division, signal: AbortSignal) {
  if (board.rules!==__REVIEW_RULES__ || !isHash(board.version) || !isHash(g.index)) throw Error('榜单与引擎版本不一致')
  const data=await readCatalogJson<{rules:string;version:string;rows:CompactRow[]}>('roster/'+g.index+'.json',signal,g.index)
  if (data.rules!==board.rules || data.version!==board.version || data.rows.length!==g.count) throw Error('计算分片已过期，请更新完整数据包')
  const rows=data.rows.map(parseRow)
  if (new Set(rows.map(r=>r.team)).size!==g.teams || new Set(rows.map(r=>r.id)).size!==rows.length) throw Error('分片覆盖与清单不符')
  return rows
}
export type JointSnapshot={
 key:string;personal:Array<Omit<PersonalStudy,'options'>&{verified?:number}>;team:JointTeam
 paired:ReturnType<typeof equalReplan>;pick:number
 /** Additional archive-only screenings. These counts represent evaluations, not unique sets. */
 reserve?:{before:number;top:number;scans:number;valid:number;extraTests:number;extraLegal:number;reruns:number;retained:number}
 /** Each axis retains its best legal loadout, including changes from a prior pass. */
 finish?:{checks:number;valid:number;fixedBefore:number;pairedBefore:number;bestBefore:number
   byAxis:Record<number,JointTeam['edits']>;reason:string[]}
 /** Optional interactive allocation. Standard published boards keep the recorded catalysts. */
 catalysts?:{baseline:number;ids?:string[][];reason?:string}
}
interface Variant { row:PublicTeam;file:TeamFile;overlap:number;ultimates:number;joint?:JointSnapshot }
export interface ClockHistory {
 clock?:string;raw?:string
 migration?:{version:string;rules:string;checks:Array<{old:number;damage?:number;key:string;eligible:boolean;issue?:{step?:number;message:string}}>;
 repairs:Array<{method:string;edits:number;calls:number;damage?:number}>}
 compare?:{cold:{dps?:number;calls:number};warm:{dps?:number;calls:number};old:number;seed:number}
 records?:Array<{moves:number;length?:number;whole?:boolean;failure?:string;shift?:number[];seed?:string}>
 previous:number[]
 axes:Array<{dps?:number;step?:number;ms?:number;offset?:number;error?:string;keys:[number,string][]}>
}
interface Batch {rule:string; rows:{id:string;plans:Variant[];calls:number;budget:number;history?:ClockHistory}[]}
export async function readBlock<T>(folder:'roster'|'clock'|'quick'|'recommend',key:string,signal:AbortSignal):Promise<T> {
  if (!isHash(key)) throw Error('详情地址无效')
  const response=await fetch(new URL('./presets/'+folder+'/'+key+'.bin',document.baseURI),{
    mode:'same-origin',redirect:'error',credentials:'omit',signal,
  })
  if (!response.ok) throw Error('无法读取榜单详情，请重新选择')
  const bytes=new Uint8Array(await response.arrayBuffer())
  if (await shaText(bytes)!==key) throw Error('榜单详情校验失败')
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
}
export async function loadBoardPlan(board:Board,g:Division,r:Result,advanced:boolean,signal:AbortSignal) {
  const block=await readBlock<Batch>('roster',r.block,signal)
  const item=block.rows.find(v=>v.id===r.id)
  const route=advanced && r.advanced ? 1 : 0
  const pick=item?.plans?.[route]
  if (!item || !pick || block.rule!==board.version || board.rules!==__REVIEW_RULES__) throw Error('档案与详情不一致')
  const {row,file}=pick
  const metrics=route?r.advanced!:r.regular
  if (row.route!==(route?'advanced':'regular') || row.opening!==g.opening || row.seconds!==60 ||
    row.members[row.driver].id!==r.leader || row.members.some((m,i)=>m.id!==r.members[i]) ||
    [row.damage,row.switches,row.steps,pick.overlap,pick.ultimates,row.dps].some((n,i)=>n!==metrics[i])) {
    throw Error('预计算成绩与队伍详情不符')
  }
  const joint=pick.joint
  if (metrics.length>=10 || joint) {
    const a=joint?.paired.runs
    if (!joint||joint.key!==row.key||joint.personal?.length!==4||joint.team.score.damage!==metrics[8]||
     a?.length!==2||a[0].grid[0]?.score?.damage!==row.damage||
     a[1].grid[0]?.score?.damage!==metrics[8]||
     !a.every(v=>v.calls===joint.paired.budget&&v.grid[v.selected]?.score)||
     a[joint.pick]?.grid[a[joint.pick].selected]?.score?.damage!==metrics[9]) throw Error('联合配装摘要与原轴不符，请刷新')
    if(metrics.length===12&&(joint.team.score.own[row.driver]!==metrics[10]||
      a[joint.pick].grid[a[joint.pick].selected].score!.own[row.driver]!==metrics[11]))throw Error('主控伤害与联合配装复核不一致')
  }
  const preset:Preset={ id:'roster/'+r.id+'/'+route,ref:r.id,group:g.slug,title:CHARACTER_MAP.get(r.leader)!.name+' · '+g.label,
    form:row.route,kind:'fixed',note:row.method,row }
  return {preset,check:await verifyPreset(file,preset,board.rules),calls:item.calls,budget:item.budget,history:item.history,joint}
}
