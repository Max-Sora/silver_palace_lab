import type { Result } from './rosterBoard'
export type Observation={r:Result;team:number;own:number}
export function quantile(xs:number[],q=.5){
 if(!xs.length)return null
 const v=[...xs].sort((a,b)=>a-b),i=(v.length-1)*q
 return v[Math.floor(i)]+(i%1)*(v[Math.ceil(i)]-v[Math.floor(i)])
}
export function comparison(rows:Observation[],leader:string,a='',b=''){
 const unique=new Map<string,Observation>()
 for(const o of rows){
  if(o.r.leader!==leader||!o.r.members.includes(leader))continue
  const k=o.r.team,prev=unique.get(k)
  if(!prev||prev.team<o.team||(prev.team===o.team&&prev.r.id>o.r.id))unique.set(k,o)
 }
 const groups=new Map<string,Map<string,Observation>>()
 for(const o of unique.values())for(const id of o.r.members)if(id!==leader){
  const k=o.r.members.filter(m=>m!==id).sort().join('-')
  if(!groups.has(k))groups.set(k,new Map())
  groups.get(k)!.set(id,o)
 }
 const scores=new Map<string,Array<{x:Observation;abs:number;rel:number|null;own:number;ownRel:number|null}>>()
 const pairs:Array<{left:Observation;right:Observation;diff:number;pct:number|null}>=[]
 const pct=(x:number,y:number)=>y?100*(x/y-1):null
 for(const group of groups.values()){
  if(group.size<2)continue
  const pool=[...group.values()],mid=quantile(pool.map(x=>x.team))!,own=quantile(pool.map(x=>x.own))!
  for(const [id,x] of group){
   if(!scores.has(id))scores.set(id,[])
   scores.get(id)!.push({x,abs:x.team-mid,rel:pct(x.team,mid),own:x.own-own,ownRel:pct(x.own,own)})
  }
  const left=group.get(a),right=group.get(b)
  if(a!==b&&left&&right)pairs.push({left,right,diff:left.team-right.team,pct:pct(left.team,right.team)})
 }
 const valid=(x:number|null):x is number=>x!==null
 const list=[...scores].map(([id,t])=>{
  const v=t.map(k=>k.rel).filter(valid),med=quantile(v)
  const distance=(k:typeof t[number])=>k.rel===null?Infinity:Math.abs(k.rel-med!)
  return {id,n:t.length,median:med,p25:quantile(v,.25),p75:quantile(v,.75),absolute:quantile(t.map(k=>k.abs)),
    positive:v.length?100*v.filter(x=>x>1e-8).length/v.length:null,own:quantile(t.map(k=>k.ownRel).filter(valid)),ownNet:quantile(t.map(k=>k.own)),
    typical:[...t].sort((x,y)=>distance(x)-distance(y))[0].x,top:[...t].sort((x,y)=>y.x.team-x.x.team)[0].x}
 }).sort((a,b)=>(b.median??-Infinity)-(a.median??-Infinity)||b.n-a.n||a.id.localeCompare(b.id))
 const diff=quantile(pairs.map(p=>p.diff)),ratio=quantile(pairs.map(p=>p.pct).filter(valid))
 pairs.sort((x,y)=>Math.abs(x.diff-diff!)-Math.abs(y.diff-diff!))
 return {list,pairs,diff,ratio,wins:pairs.filter(p=>p.diff>0).length,ties:pairs.filter(p=>p.diff===0).length,losses:pairs.filter(p=>p.diff<0).length}
}
