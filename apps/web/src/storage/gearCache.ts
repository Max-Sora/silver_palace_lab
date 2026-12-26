import type {Pulse,Part} from './localStudy'
import {canonical} from './teamReview'
import {readBlock} from './rosterBoard'
import {shaText, isHash} from './presetCatalog'
import engineWorkerUrl from 'virtual:engine-worker-url'

export const loadoutRules=typeof __LOADOUT_RULES__==='string'?__LOADOUT_RULES__:'development'
type Listener=(event:Pulse)=>void
type Job={promise:Promise<unknown>;abort:AbortController;done:boolean;owners:Map<symbol,Listener|undefined>}
// Interrupts discard the worker. Only the last three partial studies can be resumed,
// in this tab, with the exact same engine, gear pool, inventory and input.
const partial=new Map<string,Part[]>()
const cache=new Map<string,Job>()
export const timing={hits:0,misses:0,public:0}
let manifest:Promise<Record<string,string>>|undefined
async function lookup(key:string,signal:AbortSignal){
 try{
  manifest??=fetch(new URL('./presets/quick/keys.json',document.baseURI),{
   credentials:'omit',redirect:'error',mode:'same-origin',signal:AbortSignal.timeout(2500)
  }).then(async r=>{
   if(!r.ok)throw Error('无预计算')
   const m=await r.json()
   if(m.rules!==__REVIEW_RULES__||m.loadout!==loadoutRules)throw Error('版本已过期')
   return m.refs
  }).catch(()=>{manifest=undefined;return {}})
  const id=(await manifest!)[key]
  if(isHash(id)&&!signal.aborted){
   const hit=await readBlock<{key:string;result:unknown}>('quick',id,AbortSignal.any([signal,AbortSignal.timeout(5000)]))
   if(hit.key===key&&hit.result)return hit.result
  }
 }catch{/* standalone packages can run without a catalog */}
}
// Isolated from optimizer/rotation jobs. Cancel only when the final subscriber leaves.
function isolated<T>(type:string,payload:unknown,run:()=>T,signal:AbortSignal,progress:Listener){
 if(signal.aborted)throw signal.reason
 if(typeof Worker==='undefined')return run()
 return new Promise<T>((resolve,reject)=>{
  const w=new Worker(engineWorkerUrl,{type:'module'})
  const close=()=>{signal.removeEventListener('abort',stop);w.terminate()}
  const stop=()=>{close();reject(signal.reason)}
  signal.addEventListener('abort',stop,{once:true})
  w.onmessage=({data})=>{
   if(data.id!==1)return
   if(data.progress){progress(data.progress);return}
   close()
   if(data.ok)resolve(data.result)
   else reject(Error(data.error))
  }
  w.onerror=e=>{close();reject(Error(e.message||'配装计算中断'))}
  try{w.postMessage({id:1,type,payload})}catch(e){close();reject(e)}
 })
}
export function cancelGear(owner:symbol){
 for(const [k,x]of cache)if(x.owners.delete(owner)&&!x.owners.size&&!x.done){
  cache.delete(k);x.abort.abort()
 }
}
export function gearTask<T>(type:string,data:unknown,run:()=>T,owner=Symbol(),listen?:Listener){
 const payload=JSON.parse(JSON.stringify(data))
 const k=canonical([__REVIEW_RULES__,loadoutRules,type,payload])
 const hit=cache.get(k)
 if(hit){timing.hits++;if(!hit.done)hit.owners.set(owner,listen);cache.delete(k);cache.set(k,hit);return hit.promise as Promise<T>}
 const abort=new AbortController()
 const job:Job={abort,done:false,owners:new Map([[owner,listen]]),promise:Promise.resolve()}
 const task=(async()=>{
  const scope=(payload.request??payload).scope
  if(scope==='theory'&&!payload.rank&&type!=='mixed_gear'){
   const ready=await lookup(await shaText(new TextEncoder().encode(k)),abort.signal)
   if(ready){timing.hits++;timing.public++;return ready as T}
  }
  timing.misses++
  if(type==='joint_study')payload.reuse=partial.get(k)
  const result=await isolated(type,payload,run,abort.signal,event=>{
   if(abort.signal.aborted)return
   if(event.memo?.length){
    const memo=partial.get(k)??[]
    if(memo.length<24000)memo.push(...event.memo)
    partial.delete(k);partial.set(k,memo)
    if(partial.size>3)partial.delete(partial.keys().next().value!)
   }
   for(const listener of job.owners.values())listener?.(event)
  })
  partial.delete(k)
  return result
 })().catch(e=>{if(cache.get(k)===job)cache.delete(k);throw e}).finally(()=>{
  job.done=true;job.owners.clear()
  for(const [key,item]of cache)if(cache.size>18&&item.done)cache.delete(key)
 })
 job.promise=task;cache.set(k,job)
 return task
}
