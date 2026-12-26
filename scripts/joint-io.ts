import {readFileSync,writeFileSync,renameSync,fsyncSync,openSync,closeSync,mkdirSync}from'node:fs'
import {createHash}from'node:crypto'
import {gzipSync,gunzipSync}from'node:zlib'
import {dirname,join}from'node:path'
import {archiveBooks} from '../apps/web/src/storage/legacyEquipment'
import {inspectPlan,canonical,keyMaterial}from'../apps/web/src/storage/teamReview'
import {describeWindow,type ReviewInput}from'@sp-lab/engine'
export const hash=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex')
export const catalog=hash(canonical(archiveBooks))
export const read=(p:string)=>JSON.parse((p.endsWith('.gz')||p.endsWith('.bin')?gunzipSync(readFileSync(p)):readFileSync(p)).toString())
export function atomic(p:string,b:Buffer|string){
 mkdirSync(dirname(p),{recursive:true})
 const tmp=p+'.'+process.pid+'.part'
 const fd=openSync(tmp,'w')
 try{writeFileSync(fd,b);fsyncSync(fd)}finally{closeSync(fd)}
 renameSync(tmp,p)
}
export const save=(path:string,value:any)=>atomic(path,gzipSync(JSON.stringify(value),{level:2}))
export function sourceBlock(base:string,key:string,rule:string){
 const file=readFileSync(join(base,'roster',key+'.bin'))
 if(hash(file)!==key)throw Error('bad roster digest')
 const data=JSON.parse(gunzipSync(file).toString())
 if(data.rule!==rule)throw Error('stale board')
 return data
}
export function bake(input:ReviewInput,driver:number,opening:0|100,route:'advanced'|'regular',method:string,rules:string,source:string,expected:number){
 const key=hash(keyMaterial(rules,driver,input))
 const check=inspectPlan(input,{driver,opening,route,method,source,plans:1},key)
 const s=describeWindow(check.timeline)
 if(s.totalDamage!==expected||route==='advanced'&&!s.overlap)throw Error('full review mismatch '+key)
 return {row:check.row,overlap:s.overlap,ultimates:s.ultimates,own:s.damageBySlot[driver],field:s.field[driver],file:{key,rules,input,driver,summary:check.summary}}
}
export const metrics=(p:ReturnType<typeof bake>)=>[p.row.damage,p.row.switches,p.row.steps,p.overlap,p.ultimates,p.row.dps,p.own,p.field]
