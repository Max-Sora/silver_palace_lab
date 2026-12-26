/** Exhaustive consumer check on the *extracted static package*.
 * Read compact indexes with the real browser decoders. Rehydrate a fixed plan
 * per batch (every plan with --all), and compare the public matched-team view
 * with the independently generated offline counts and medians.
 */
import assert from 'node:assert/strict'
import {join}from'node:path'
import {Worker,isMainThread,parentPort}from'node:worker_threads'
import {readFileSync}from'node:fs'
import {hash,read,atomic}from'./joint-io'
import {decodeIndex,ranked,rankedDamage,familiarName,profileCards,type HomeRow,type RankMode} from '../apps/web/src/storage/teamRank'
import {verifyPreset}from'../apps/web/src/storage/presetCatalog'
import {keyMaterial}from'../apps/web/src/storage/teamReview'
import {parseRow}from'../apps/web/src/storage/rosterBoard'
import {compareTimes}from'../apps/web/src/storage/timingTrial'
import {studies,pairs,summarize}from'../apps/web/src/storage/pairedTeams'
const [root,base,out,...flags]=process.argv.slice(2)
const preview=flags.includes('--preview'),full=flags.includes('--all')
const board=read(join(base,'home.json')),idx=read(join(base,'index.json'))
const binding=readFileSync(join(root,'rules.txt'),'utf8').trim()
assert(board.partial===preview && board.rules.length===64)
assert.deepEqual(idx.board,board)
Object.assign(globalThis,{__REVIEW_RULES__:board.rules})
const stats={entries:0,groups:0,batches:0,scenarios:0,regular:0,advanced:0,rehydrated:0,benchmarks:0,paired:0,controls:0,timing:0}
const main=new Map<string,HomeRow>(),teamRanks:any[]=[], comparisons:any[]=[]
const workers=Number(flags.find(x=>x.startsWith('--workers='))?.slice(10)??1)
assert(Number.isInteger(workers)&&workers>=1&&workers<=6)
type Job=Parameters<typeof verifyPreset>
type Check={count:number; worker:Worker; fail?:Error}
const pool:Worker[]=[], busy=new Set<Promise<Check>>()
let checked=0,queue:Job[]=[]
async function checkBatch(batch:Job[]){
 for(const job of batch)await verifyPreset(...job)
 return batch.length
}
function assign(w:Worker, batch:Job[]){
 return new Promise<Check>((resolve)=>{
  const finish=(count:number,fail?:Error)=>{
   w.off('message',ok);w.off('error',onError);w.off('exit',exit)
   resolve({worker:w,count,fail})
  }
  const ok=(n:number)=>finish(n,n===batch.length?undefined:new Error('Missing plan verification'))
  const onError=(err:Error)=>finish(0,err)
  const exit=(code:number)=>onError(new Error('Verifier exited early, code '+code))
  w.once('message',ok);w.once('error',onError);w.once('exit',exit)
  w.postMessage(batch)
 })
}
const byWorker=new Map<Worker,Promise<Check>>()
async function take(){
 const item=await Promise.race(busy)
 busy.delete(byWorker.get(item.worker)!)
 byWorker.delete(item.worker)
 if(item.fail)throw item.fail
 checked+=item.count
 return item.worker
}
async function add(job?:Job){
 if(job)queue.push(job)
 if(!queue.length||job&&queue.length<32)return
 const block=queue;queue=[]
 if(!pool.length){checked+=await checkBatch(block);return}
 // At most 32 plan objects per worker are in flight. Main thread checks every
 // block digest and all rank/index links before counting any worker reply.
 const w=pool.find(worker=>!byWorker.has(worker))??await take()
 const task=assign(w,block)
 busy.add(task);byWorker.set(w,task)
}
const addr=(kind:string,h:string,suffix:string)=>{
 assert.match(h,/^[a-f0-9]{64}$/)
 const path=join(base,kind,h+suffix)
 assert.equal(hash(readFileSync(path)),h)
 return read(path)
}
const starts=Date.now()
const modes=['stock','fixed','paired']as const
const label={stock:'原装定轴',fixed:'联换定轴',paired:'重排保优'}
const rlabel={stock:'stock',fixed:'fixed',paired:'higher'}
const methods={best:'两轴取高',advanced:'仅进阶',regular:'常规'}
const cases=['best','regular','advanced']as const
function overview(opening:0|100){
 const data=decodeIndex(board,addr('recommend',board.recommend[opening],'.bin'),opening)
 for(const r of data){
  const key=r.g.index+':'+r.id
  assert(!main.has(key));main.set(key,r)
 }
 const cards=profileCards(data)
 if(!preview){
  assert.equal(data.length,27744)
  assert(new Set(data.map(v=>v.g.slug)).size===34)
 }
 for(const mode of modes){
  const bucket=ranked(data,{slug:'',driver:'',must:[],omit:[],axis:'',asc:false,mode})
  if(!preview)assert.equal(bucket.length,3876)
  const teams=new Set<string>(),damage:number[]=[]
  for(const list of bucket){
   assert(list.length)
   assert(!teams.has(list[0].r.team));teams.add(list[0].r.team)
   for(let j=1;j<list.length;j++)assert(rankedDamage(list[j-1],mode)>=rankedDamage(list[j],mode))
   const d=rankedDamage(list[0],mode)
   if(damage.length)assert(damage[damage.length-1]>=d)
   damage.push(d)
   if(!preview)assert.equal(list.filter(v=>!v.alt).length,4)
  }
  stats.benchmarks+=bucket.length
  teamRanks.push({opening,mode,teams:bucket.length,cards:cards.length,top:bucket.slice(0,10).map(([q])=>({
    lineup:q.r.id,driver:q.r.leader,names:q.r.members.map(familiarName),route:q.alt?'advanced':'regular',total:rankedDamage(q,mode)}))})
 }
 if(preview&&!flags.includes('--paired'))return
 const source=join(root,'reports',board.joint.rules,'paired',opening?'full':'zero')
 const alternate=board.timing&&addr('recommend',board.timing[opening],'.bin')
 const history=alternate&&read(join(root,'reports',board.joint.rules,'evidence/after-cutoff/counts.json'))
 const result=read(join(source,'summary.json')),control=read(join(source,'aura-summary.json'))
 for(const s of studies)for(const axis of cases)for(const mode of modes){
   const group=pairs(data,s.id,axis,mode,opening)
   if(axis!=='advanced')assert.equal(group.length,680)
   if(axis==='best'&&alternate){
     const {totals:t}=compareTimes(alternate,board,opening,s.id,mode,group)
     const ref=history.find((v:any)=>v.开局===opening&&v.档位===s.id&&v.阶段===label[mode])
     assert.deepEqual([t.wins,t.losses,t.ties].join('/'),ref.新计时灰侦平)
     assert.equal(t.n,680)
     assert.equal(t.changed,ref.胜方变化)
     stats.timing++
   }
   for(const segment of ['全体','含法索','无法索']){
    const r=group.filter(x=>segment==='全体'||x.team.includes('1003')===(segment==='含法索'))
    const f=result.find((v:any)=>v.条件===s.id&&v.分组===segment&&v.轴===methods[axis]&&v.指标===label[mode])
    const seen=summarize(r)
    assert.deepEqual([seen.wins,seen.losses,seen.ties,seen.n],[f.灰胜,f.侦胜,f.平,f.有效])
    if(f.有效)assert(Math.abs(seen.mid!-f.灰减侦中位DPS)<.000051)
    stats.paired++
    if(axis==='best'){
      const kind=segment==='全体'?'全部':segment
      const proof=control.find((v:any)=>v.对照===s.id&&v.队友===kind&&v.方式===rlabel[mode])
      const alt=summarize(r,true)
      assert.deepEqual([alt.wins,alt.losses,alt.ties,seen.n-alt.n],[proof.单份灰胜,proof.单份侦胜,proof.单份平,proof.单份缺])
      if(alt.n)assert(Math.abs(alt.mid!-proof.单份差中位数)<.0051)
      stats.controls++
      comparisons.push({opening,mode,segment,profile:s.id,seen,alt})
    }
   }
 }
}
async function detail(){
 for(const entry of idx.entries){
   assert.equal(entry.kind,'fixed')
   const file=read(join(base,'team',entry.row.key+'.json'))
   assert.equal(hash(keyMaterial(board.rules,file.driver,file.input)),entry.row.key)
   assert.equal(file.key,entry.row.key);assert.equal(file.rules,board.rules)
   if(full)await add([file,entry,board.rules])
   stats.entries++
 }
 assert.equal(stats.entries,3058)
 const globalBlocks=new Set<string>()
 for(const g of board.groups){
  const index=addr('roster',g.index,'.json')
  assert.equal(index.rules,board.rules)
  assert.equal(index.version,board.version)
  assert.equal(index.rows.length,g.count)
  const byBlock=new Map<string,Map<string,any>>()
  for(const record of index.rows){
   const item=parseRow(record)
   assert.equal(new Set(item.members).size,4)
   assert(!(item.members.includes('1001')&&item.members.includes('1002')))
   if(g.slug.startsWith('restored/')){
     const key=g.index+':'+item.id
     const home=main.get(key)!
     assert(home);main.delete(key)
     assert.equal(home.leader,item.leader)
     assert.deepEqual(item.members,home.members)
     assert.equal(item.block,home.block)
     assert.deepEqual(item.regular.slice(0,10),home.regular)
     assert.deepEqual(item.advanced?.slice(0,10)??null,home.advanced??null)
   }
   const set=byBlock.get(item.block)??new Map()
   assert(!set.has(item.id))
   set.set(item.id,item)
   byBlock.set(item.block,set)
  }
  for(const [k,set]of byBlock){
   assert(!globalBlocks.has(k));globalBlocks.add(k)
   const block=addr('roster',k,'.bin')
   assert.equal(block.rule,board.version)
   assert.equal(block.rows.length,24)
   for(const [n,scene]of block.rows.entries()){
    const item=set.get(scene.id);assert(item);set.delete(scene.id)
    assert.equal(scene.plans.length,item.advanced?2:1)
    assert.equal(scene.calls,2*scene.budget)
    assert.equal(scene.history.migration.version.length,64)
    for(const [r,p]of scene.plans.entries()){
     const {row,file,joint:j}=p
     const m=r?item.advanced:item.regular
     assert.equal(m.length,12)
     assert.equal(file.rules,board.rules)
     assert.equal(file.key,hash(keyMaterial(board.rules,file.driver,file.input)))
     assert.equal(file.key,j.key);assert.equal(file.key,row.key)
     assert.equal(file.input.enemyId,'standard_boss_80')
     assert.equal(row.seconds,60);assert.equal(row.opening,g.opening)
     assert.deepEqual(row.members.map((v:any)=>v.id),item.members)
     assert.equal(item.leader,row.members[file.driver].id)
     assert.equal(row.route,r?'advanced':'regular')
     assert.equal(j.personal.length,4)
     const run=j.paired.runs[j.pick],score=run.grid[run.selected].score
     const d=file.driver
     assert.deepEqual(m,[row.damage,row.switches,row.steps,p.overlap,p.ultimates,row.dps,p.own,p.field,
         j.team.score.damage,score.damage,j.team.score.own[d],score.own[d]])
     assert(m[9]>=m[8]&&m[8]>=m[0]&&m[0]>0)
     if(r){assert(p.overlap>0&&row.damage>item.regular[0]);stats.advanced++}
     else stats.regular++
     if(full||n===0){
        await add([file,{id:scene.id,kind:'fixed',row,ref:scene.id,title:g.label,form:row.route,group:g.slug,note:row.method},board.rules])
        stats.rehydrated++
     }
    }
    stats.scenarios++
   }
   assert.equal(set.size,0)
   stats.batches++
  }
  stats.groups++
  console.log(stats.groups,g.slug,g.opening,stats.scenarios,stats.rehydrated)
 }
 assert.equal(main.size,0)
 assert.equal(stats.regular,board.summary.scenarios)
 assert.equal(stats.advanced,board.summary.advanced)
 if(!preview)assert.equal(stats.batches,6562)
 if(full)assert.equal(stats.rehydrated,stats.advanced+stats.regular)
}
async function run(){
 for(const opening of [100,0]as const)overview(opening)
 try{
   if(workers>1)for(let i=0;i<workers;i++){
     pool.push(new Worker(__filename,{argv:process.argv.slice(2),resourceLimits:{maxOldGenerationSizeMb:750}}))
   }
   await detail()
   await add()
   while(busy.size)await take()
   assert.equal(checked,stats.rehydrated+(full?stats.entries:0))
 }finally{
   await Promise.all(pool.map(w=>w.terminate()))
 }
 const info={stats,checked,workers,board:board.version,live:board.rules,basis:binding,ms:Date.now()-starts,preview,full,teamRanks,comparisons}
 atomic(out,JSON.stringify(info,null,2))
 console.log(JSON.stringify(stats), info.ms)
}
if(isMainThread)run().catch(e=>{console.error(e);process.exitCode=1})
else parentPort!.on('message',async(batch:Job[])=>{
 try{parentPort!.postMessage(await checkBatch(batch))}
 catch(error){console.error(error);process.exit(1)}
})
