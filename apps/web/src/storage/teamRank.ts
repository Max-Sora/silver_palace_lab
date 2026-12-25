import {MOTIVE_MAP} from '@sp-lab/engine'
import {parseRow,type CompactRow,type Board,type Division,type Result} from './rosterBoard'
export type Profile=[p:number,motive:string,rank:number]
export type IndexTuple=[string,CompactRow,Profile[],string,string]
export interface HomeRow extends Result {g:Division;build:Profile[];stamp:string;enemy:string}
export type Ranked={r:HomeRow;alt:boolean}
export function decodeIndex(b:Board,pack:{version:string;rows:IndexTuple[]},opening:number){
 if(pack.version!==b.version||b.rules!==__REVIEW_RULES__)throw Error('榜单版本已更新，请刷新')
 const groups=new Map(b.groups.map(g=>[g.index,g]))
 return pack.rows.map(([key,data,build,stamp,enemy])=>{
  const g=groups.get(key)
  if(!g||g.opening!==opening||!g.slug.startsWith('restored/')||build.length!==4||!stamp)throw Error('实装档案不匹配')
  const row=parseRow(data)
  if(build.some(m=>!m[1]))throw Error('缺少动机')
  return {...row,build,stamp,g,enemy}
 })
}
export const legacyPool=['1001','1003','1004','1005','1006','1007','1008','1009','1010','1011','1013','1014','1016','1501','1502','1503','1505','1507','1509']
export const p0Group=(slug:string)=>/^restored\/gear\/.+-P0$/.test(slug)
export const legalP0=(r:HomeRow)=>p0Group(r.g.slug)&&r.enemy==="standard_boss_80"&&r.build.length===4&&r.build.every(([p,m,rank])=>p===0&&rank===1&&(MOTIVE_MAP.get(m)?.rarity??9)<=4)
export const metric=(z:Ranked)=>z.alt&&z.r.advanced||z.r.regular
export function order(a:Ranked,b:Ranked,asc=false){
 const x=metric(a),y=metric(b)
 return (asc?1:-1)*(x[0]-y[0])||x[1]-y[1]||x[2]-y[2]||a.r.id.localeCompare(b.r.id)
}
export function ranked(rows:HomeRow[],q:{slug:string;driver:string;must:string[];omit:string[];axis:string;asc:boolean}){
 const teams=new Map<string,Ranked[]>()
 for(const r of rows){
  if(q.slug?r.g.slug!==q.slug:!legalP0(r))continue
  if(q.driver&&r.leader!==q.driver||q.must.some(id=>!r.members.includes(id))||q.omit.some(id=>r.members.includes(id)))continue
  if(q.axis==='advanced'&&!r.advanced)continue
  const list=teams.get(r.team)??[]
  if(q.axis!=='advanced')list.push({r,alt:false})
  if(q.axis!=='regular'&&r.advanced)list.push({r,alt:true})
  teams.set(r.team,list)
 }
 return [...teams.values()].map(t=>t.sort((a,b)=>order(a,b))).sort((a,b)=>order(a[0],b[0],q.asc))
}
export function combinations(n:number,k:number){
 if(k<0||k>n)return 0
 let a=1
 for(let i=1;i<=k;i++)a=a*(n-i+1)/i
 return Math.round(a)
}
