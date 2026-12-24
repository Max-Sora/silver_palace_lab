import {canonical} from './teamReview'
import {callWorker}from '../workers/engineClient'
// One browser tab only. The payload includes the complete squad, box, clock, seed and request budget.
const cache=new Map<string,Promise<unknown>>()
export const timing={hits:0,misses:0}
export function gearTask<T>(type:string,data:unknown,run:()=>T){
 const k=canonical([__REVIEW_RULES__,type,JSON.parse(JSON.stringify(data))])
 const hit=cache.get(k)
 if(hit){timing.hits++;cache.delete(k);cache.set(k,hit);return hit as Promise<T>}
 timing.misses++
 const task=callWorker<T>(type,data,run).catch(e=>{cache.delete(k);throw e})
 cache.set(k,task)
 if(cache.size>18)cache.delete(cache.keys().next().value!)
 return task
}