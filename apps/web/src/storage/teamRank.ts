import {CHARACTER_MAP,MOTIVE_MAP} from '@sp-lab/engine'
import {parseRow,type CompactRow,type Board,type Division,type Result} from './rosterBoard'
export type Profile=[p:number,motive:string,rank:number]
export type AuraRisk=Partial<Record<RankMode,[effect:string,oneCopy:number|null]>>
export type IndexTuple=[string,CompactRow,Profile[],string,string,AuraRisk[]?]
export interface HomeRow extends Result {g:Division;build:Profile[];stamp:string;enemy:string;risk?:AuraRisk[]}
export type Ranked={r:HomeRow;alt:boolean}
export function decodeIndex(b:Board,pack:{version:string;rows:IndexTuple[]},opening:number){
 if(pack.version!==b.version||b.rules!==__REVIEW_RULES__)throw Error('榜单版本已更新，请刷新')
 const groups=new Map(b.groups.map(g=>[g.index,g]))
 return pack.rows.map(([key,data,build,stamp,enemy,risk])=>{
  const g=groups.get(key)
  if(!g||g.opening!==opening||!g.slug.startsWith('restored/')||build.length!==4||!stamp)throw Error('实装档案不匹配')
  const row=parseRow(data)
  if(build.some(m=>!m[1]))throw Error('缺少动机')
  if(risk&&(risk.length!==(row.advanced?2:1)||risk.some(x=>Object.values(x).some(v=>
    !Array.isArray(v)||typeof v[0]!=='string'||(v[1]!=null&&(!Number.isFinite(v[1])||v[1]<0))))))throw Error('启示对照结果与该轴不符')
  return {...row,build,stamp,g,enemy,risk}
 })
}
export const legacyPool=['1001','1003','1004','1005','1006','1007','1008','1009','1010','1011','1013','1014','1016','1501','1502','1503','1505','1507','1509']
export const familiarName=(id:string)=>id==='1001'?'侦探':id==='1501'?'灰姑娘':CHARACTER_MAP.get(id)?.name??id
/** Display order is independent of combat slots, initial actor and lineup hashes. */
export function displayPool(ids:readonly string[]) {
 const popular=['1501','1001','1004','1009']
 return [...popular.filter(x=>ids.includes(x)),...ids.filter(x=>!popular.includes(x))]
}
export function profileCards(data:HomeRow[]){
 const names=['restored/latest/C01','restored/latest/D21','restored/latest/D01','restored/latest/K0','restored/gear/alf-P0']
 const bySlug=new Map<string,HomeRow>()
 for(const row of data)if(!bySlug.has(row.g.slug))bySlug.set(row.g.slug,row)
 const first=(s:string)=>names.includes(s)?names.indexOf(s):names.length+(s.includes('latest/')?0:p0Group(s)?2:1)
 return [{slug:'',label:'全员 P0',subtitle:'四星及以下动机',actor:''},...[...bySlug.values()].sort((a,b)=>first(a.g.slug)-first(b.g.slug)).map(r=>{
  const [p,id,rank]=r.build[r.members.indexOf(r.leader)]
  const signature=['12051001','12053001'].includes(id)
  const title=r.g.label
  const subtitle=signature? (r.g.slug.includes('/latest/')?(p===2?'二潜':p?'P'+p:'零潜')+' · 专属 R'+rank:'实装对照 · R'+rank):
      (r.g.slug.includes('/latest/')?'主控':'实装')+' · ≤4★ R'+rank
  return {slug:r.g.slug,label:title,subtitle,actor:r.leader}
 })]
}
export const p0Group=(slug:string)=>/^restored\/gear\/.+-P0$/.test(slug)
export const legalP0=(r:HomeRow)=>p0Group(r.g.slug)&&r.enemy==="standard_boss_80"&&r.build.length===4&&r.build.every(([p,m,rank])=>p===0&&rank===1&&(MOTIVE_MAP.get(m)?.rarity??9)<=4)
export const metric=(z:Ranked)=>z.alt&&z.r.advanced||z.r.regular
export type RankMode='stock'|'fixed'|'paired'
export function rankedDamage(entry:Ranked,mode:RankMode='stock'){
 const value=metric(entry)[mode==='fixed'?8:mode==='paired'?9:0]
 if(value==null)throw new Error('当前档未完整校验全部联换结果')
 return value
}
export function order(a:Ranked,b:Ranked,asc=false,mode:RankMode='stock'){
 const x=metric(a),y=metric(b)
 return (asc?1:-1)*(rankedDamage(a,mode)-rankedDamage(b,mode))||x[1]-y[1]||x[2]-y[2]||a.r.id.localeCompare(b.r.id)
}
export function ranked(rows:HomeRow[],q:{slug:string;driver:string;must:string[];omit:string[];axis:string;asc:boolean;mode?:RankMode}){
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
 return [...teams.values()].map(t=>t.sort((a,b)=>order(a,b,false,q.mode))).sort((a,b)=>order(a[0],b[0],q.asc,q.mode))
}
export function combinations(n:number,k:number){
 if(k<0||k>n)return 0
 let a=1
 for(let i=1;i<=k;i++)a=a*(n-i+1)/i
 return Math.round(a)
}
