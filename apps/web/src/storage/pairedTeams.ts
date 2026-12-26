import {combinations,rankedDamage,type HomeRow,type Ranked,type RankMode}from'./teamRank'

export const studies=[
 {id:'P0',name:'双方全员 P0 · ≤4★ R1',c:'gear/cinderella-P0',d:'gear/detective-P0'},
 {id:'C01-D21',name:'灰姑娘 0+1 对侦探 2+1',c:'latest/C01',d:'latest/D21'},
 {id:'C01-D01',name:'灰姑娘 0+1 对侦探 0+1',c:'latest/C01',d:'latest/D01'},
 {id:'archive-C01-D21',name:'原配装档 · 0+1 对 2+1',c:'gear/P0R1',d:'gear/D21'}
] as const
export const stages:Record<RankMode,string>={stock:'上榜原装',fixed:'同轴联换',paired:'联换重排'}
export type Method='best'|'regular'|'advanced'
export interface PairView {compare:string; route:Method; stage:RankMode; partner:string; result:string}
/** Share a team comparison without including personal rank filters, local box or trial data. */
export function readPairView(p:URLSearchParams,pool:string[],slug=''):PairView{
 const key=p.get('compare'),partner=p.get('partner')??'',result=p.get('result')??''
 const stage=p.get('stage'),route=p.get('route')
 const study=studies.find(s=>s.id===key)??studies.find(s=>'restored/'+s.c===slug||'restored/'+s.d===slug)
 return {
  compare:study?.id??'P0',
  route:route==='regular'||route==='advanced'?route:'best',
  stage:stage==='fixed'||stage==='stock'?stage:'paired',
  partner:pool.includes(partner)&&partner!=='1001'&&partner!=='1501'?partner:'',
  result:['c','d','fragile'].includes(result)||result==='flips'&&stage!=='stock'?result:'all',
 }
}
export function pairParams(x:PairView,opening:number){
 const p=new URLSearchParams({compare:x.compare,opening:String(opening)})
 if(x.route!=='best')p.set('route',x.route)
 if(x.stage!=='paired')p.set('stage',x.stage)
 if(x.partner)p.set('partner',x.partner)
 if(x.result!=='all')p.set('result',x.result)
 return p
}
type Side={stock:HomeRow;path:Ranked;damage:number;control?:number|null;effect?:string}
export type Versus={team:string[];c:Side;d:Side;delta:number;solo?:number;flipped:boolean;fragile:boolean}
export const expected=(pool:readonly string[])=>combinations(pool.filter(id=>!['1501','1001'].includes(id)).length,3)
function pick(r:HomeRow,axis:Method,k:RankMode):Side|undefined{
 if(axis==='advanced'&&!r.advanced)return
 const reg={r,alt:false},adv={r,alt:true}
 // Preserve the regular route on a tie as in the offline sensitivity control.
 const path=axis==='advanced'||(axis==='best'&&r.advanced&&rankedDamage(adv,k)>rankedDamage(reg,k))?adv:reg
 const damage=rankedDamage(path,k)
 const warning=r.risk?.[path.alt?1:0]?.[k]
 return {stock:r,path,damage,control:warning?warning[1]:damage,effect:warning?.[0]}
}
/** Join on the other three members, independent of rotation order. The score
 * comes from the reviewed integer total, never the rounded DPS field. */
export function pairs(data:readonly HomeRow[],id:string,axis:Method,mode:RankMode,opening:number){
 const set=studies.find(v=>v.id===id)
 if(!set)throw Error('没有这档对照')
 const left=new Map<string,HomeRow>(),right=new Map<string,HomeRow>()
 for(const r of data){
    if(r.g.opening!==opening||r.enemy!=='standard_boss_80')continue
    const index=r.g.slug==='restored/'+set.c&&r.leader==='1501'?left:r.g.slug==='restored/'+set.d&&r.leader==='1001'?right:undefined
    if(!index)continue
    const other=r.members.filter(v=>v!=='1501'&&v!=='1001')
    if(other.length!==3||new Set(other).size!==3)continue
    const key=other.sort().join('/')
    if(index.has(key))throw Error('同档队友组合重复，已停止对照')
    index.set(key,r)
 }
 const rows:Versus[]=[]
 for(const [key,a]of left){
  const b=right.get(key)
  if(!b)continue
  const c=pick(a,axis,mode),d=pick(b,axis,mode)
  if(!c||!d)continue
  const delta=c.damage-d.damage
  const baseline=pick(a,axis,'stock')!.damage-pick(b,axis,'stock')!.damage
  const solo=c.control==null||d.control==null?undefined:c.control-d.control
  rows.push({team:key.split('/'),c,d,delta,solo,flipped:delta*baseline<0,fragile:solo!=null&&solo*delta<0})
 }
 return rows
}
export function summarize(rows:Versus[],control=false){
 const values=rows.map(row=>control?row.solo:row.delta).filter((v):v is number=>v!=null).sort((a,b)=>a-b)
 const n=values.length,mid=n?((values[(n-1)>>1]+values[n>>1])/2/60):undefined
 return {n,wins:values.filter(v=>v>0).length,losses:values.filter(v=>v<0).length,ties:values.filter(v=>v===0).length,mid}
}
