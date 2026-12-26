/** Compare public P0 boards with the shipped ordering, never combining inputs
 * across rule fingerprints. Teams are joined only after each board is ranked.
 */
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {atomic,hash,read} from './joint-io'
import {decodeIndex,ranked,rankedDamage,familiarName,legalP0,type RankMode,type HomeRow} from '../apps/web/src/storage/teamRank'

const [root,previous,live,...flags] = process.argv.slice(2)
const preview = flags.includes('--preview')
const pointer = (key:string) => read(readFileSync(join(root,key+'.path'),'utf8').trim())
const baseline = pointer('axes')
const board = read(join(live,'home.json'))
assert.equal(board.partial,preview)
assert.equal(board.joint.rules,pointer('gear').version)
const out = join(root,'reports',board.joint.rules,preview?'p0-preview':'p0')
const modes = ['stock','fixed','paired'] as const
const labels = ['旧榜','新版原装','同轴联换','联换重排']
const columns = ['名次','主控','起始轴','总伤','DPS','主控场景ID']
const keys = ['旧榜→新版原装','新版原装→同轴联换','同轴联换→联换重排','旧榜→联换重排']
const pairs = [[0,1],[1,2],[2,3],[0,3]] as const

function versioned(folder:string,opening:number,version:string,rules:string) {
  const b = read(join(folder,'home.json'))
  assert.equal(b.version,version)
  assert.equal(b.rules,rules)
  const digest=b.recommend[opening]
  assert.match(digest,/^[0-9a-f]{64}$/)
  const p=join(folder,'recommend',digest+'.bin')
  assert.equal(hash(readFileSync(p)),digest)
  Object.assign(globalThis,{__REVIEW_RULES__:rules})
  const eligible=decodeIndex(b,read(p),opening).filter(legalP0)
  assert.equal(new Set(eligible.map(r=>r.id)).size,eligible.length)
  return eligible
}
function list(rows:HomeRow[], mode:RankMode) {
  const result=ranked(rows,{slug:'',must:[],omit:[],axis:'',driver:'',asc:false,mode})
  return new Map(result.map((group,i)=>{
    const entry=group[0], {r,alt}=entry
    assert(preview||new Set(group.map(e=>e.r.leader)).size===4)
    const damage=rankedDamage(entry,mode)
    const route=alt?'advanced':'regular'
    const url='https://sp.soramax.xyz/?lineup='+r.id+'&opening='+r.g.opening+'&axis='+route+(mode==='stock'?'':'&gear='+mode)
    return [r.team,{rank:i+1,driver:familiarName(r.leader),route:alt?'进阶':'常规',damage,id:r.id,url}]
  }))
}
function rend(path:string,fields:unknown[][]) {
  const csv=fields.map(line=>line.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n')
  atomic(join(out,path),'\uFEFF'+csv+'\r\n')
}
const shifts:any[]=[]
for(const opening of [100,0]){
  const title=opening?'满能':'零能'
  const older=versioned(previous,opening,baseline.oldVersion,baseline.oldRules)
  const newer=versioned(live,opening,board.version,board.rules)
  const ids=new Set(newer.map(x=>x.id))
  const then=older.filter(q=>ids.has(q.id))
  assert.equal(then.length,newer.length)
  assert.equal(older.length,15504)
  if(!preview)assert.equal(newer.length,15504)
  if(!newer.length)continue
  const buckets=[list(then,'stock'),...modes.map(mode=>list(newer,mode))]
  const size=buckets[0].size
  assert(buckets.every(t=>t.size===size))
  if(!preview)assert.equal(size,3876)
  const rows=Array.from(buckets[3].keys(),team=>{
    const entries=buckets.map(b=>b.get(team)!)
    const [_,second,third,fourth]=entries
    assert(second.damage<=third.damage && third.damage<=fourth.damage)
    return {team,names:team.split('-').map(familiarName).join('、'),entries}
  })
  const header=['阵容ID','四人阵容',...labels.flatMap(label=>columns.map(key=>label+key)),
    ...keys.flatMap(title=>['名次提升','DPS差','变化%','主控改变'].map(k=>title+k)),
    ...labels.slice(1).map(x=>x+'详情')]
  rend('P0-'+title+'.csv',[header,...rows.map(({team,names,entries})=>[team,names,...entries.flatMap(r=>
    [r.rank,r.driver,r.route,r.damage,(r.damage/60).toFixed(2),r.id]),...pairs.flatMap(([i,j])=>{
      const a=entries[i],b=entries[j]
      return [a.rank-b.rank,((b.damage-a.damage)/60).toFixed(2),((b.damage/a.damage-1)*100).toFixed(4),a.driver===b.driver?'否':'是']
  }),...entries.slice(1).map(e=>e.url)])])
  for(const [k,[i,j]] of pairs.entries()){
    const dx=rows.map(({entries})=>[entries[i],entries[j]] as const)
    const gain=dx.map(([u,v])=>(v.damage/u.damage-1)*100).sort((a,b)=>a-b)
    const median=(gain[Math.floor((size-1)/2)]+gain[Math.floor(size/2)])/2
    const count=(pred:(x:typeof dx[number])=>boolean)=>dx.filter(pred).length
    const one=rows.find(x=>x.entries[j].rank===1)!
    const info={opening,step:keys[k],size,higher:count(([a,b])=>b.damage>a.damage),lower:count(([a,b])=>b.damage<a.damage),
      equal:count(([a,b])=>b.damage===a.damage),medianPct:+median.toFixed(4),
      up:count(([a,b])=>b.rank<a.rank),down:count(([a,b])=>b.rank>a.rank),
      swaps:count(([a,b])=>b.driver!==a.driver),top10:count(([a,b])=>a.rank>10&&b.rank<=10),top100:count(([a,b])=>a.rank>100&&b.rank<=100),
      team:one.names,leader:one.entries[j].driver,dps:+(one.entries[j].damage/60).toFixed(2),id:one.entries[j].id}
    assert.equal(info.higher+info.lower+info.equal,size)
    if(i===1||i===2)assert.equal(info.lower,0)
    console.log(JSON.stringify(info))
    shifts.push(info)
  }
}
rend('P0-名次变化.csv',[
 ['开局','对比','队伍数','DPS上涨','DPS下降','持平','变化中位数%','名次上升','名次下降','主控改变','新进前十','新进前百','后者第一名','主控','DPS','主控场景ID'],
 ...shifts.map(row=>Object.values(row))])
atomic(join(out,'summary.json'),JSON.stringify({old:baseline.oldVersion,version:board.version,preview,shifts},null,1))
