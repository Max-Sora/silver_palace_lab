import { archiveBooks } from '../apps/web/src/storage/legacyEquipment'
import { inspectPlan,canonical,keyMaterial } from '../apps/web/src/storage/teamReview'
import { inspectReference,nativeMaterial } from '../apps/web/src/storage/presetCatalog'
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync,renameSync}from 'node:fs'
import {join}from 'node:path'
import {createHash}from 'node:crypto'
import {gunzipSync,gzipSync}from 'node:zlib'
const [root,base,re,task]=process.argv.slice(2)
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'))
const unzip=(p:string)=>JSON.parse(gunzipSync(readFileSync(p)).toString())
const idx=read(join(base,'index.json')),hash=(b:any)=>createHash('sha256').update(b).digest('hex')
const rules=readFileSync(join(root,'rules.txt'),'utf8').trim()
const version=hash(canonical([rules,archiveBooks,idx.board.version,re.split(/[\\/]/).at(-1)]))
const dest=join(root,'release',rules,'presets'),receipts=join(root,'receipts',rules)
for(const d of ['roster','team','original'])mkdirSync(join(dest,d),{recursive:true})
mkdirSync(receipts,{recursive:true})
function write(p:string,b:any){
 const tmp=p+'.'+process.pid+'.tmp'
 writeFileSync(tmp,b);renameSync(tmp,p)
}
function publish(b:any,kind='json',folder='roster'){
 const key=hash(b)
 write(join(dest,folder,key+'.'+kind),b)
 return key
}
let count=0
function check(f:any,row:any,native=false){
 const fn=native?nativeMaterial:keyMaterial
 if(row.key!==f.key||f.rules!==idx.rules||hash(fn(f.rules,f.driver,f.input))!==row.key)throw Error('旧键或配置不符')
 const {opening,plans,driver,route,source,method}=row
 const t=native?inspectReference(f.input,driver):inspectPlan(f.input,{opening,plans,driver,route,source,method},f.key)
 if(canonical(t.summary)!==canonical(f.summary)||t.summary.dps!==row.dps||row.damage!==t.summary.totalDamage)throw Error('摘要改变 '+f.key)
 row.key=f.key=hash(fn(rules,f.driver,f.input));f.rules=rules;count++
}
function division(tag:string){
 let folder=base,history=new Map()
 let g=idx.board.groups[+tag]
 if(!g){
  folder=re;g=read(join(re,tag+'.json')).entry
  const old=unzip(join(root,'history',tag+'.gz'))
  for(const s of unzip(join(re,tag+'.audit.gz')).log){
   const r=old.rows[s.id]
   if(!s.key||!r||r.team.some((m:any)=>m.instances.length||Object.keys(m.panel).length))continue
   history.set(s.key,{previous:s.previous,axes:s.history.map((h:any,i:number)=>({
    dps:h.old?h.v5:undefined,step:h.step,ms:h.ms,error:h.error??h.why,offset:h.offset,
    keys:r.paths[i].map(([ms,key]:any[])=>[ms,key])
   }))})
  }
 }
 const get=(id:string,ext:string)=>{
  const bytes=readFileSync(join(folder,folder===base?'roster':'',id+'.'+ext))
  if(hash(bytes)!==id)throw Error('来源摘要不一致')
  return JSON.parse((ext==='bin'?gunzipSync(bytes):bytes).toString())
 }
 const rows=get(g.index,'json').rows,blocks=new Map()
 for(const row of rows){
  const block=row[5]
  if(!blocks.has(block)){
   const b=get(block,'bin')
   if(b.rule!==idx.board.version)throw Error('旧榜版本异常')
   for(const job of b.rows){
    if(history.has(job.id))job.history=history.get(job.id)
    for(const p of job.plans)check(p.file,p.row)
   }
   b.rule=version
   blocks.set(block,publish(gzipSync(JSON.stringify(b),{level:3}),'bin'))
  }
  row[5]=blocks.get(block)
 }
 const index=publish(JSON.stringify({version,rules,rows}))
 write(join(receipts,tag+'.json'),JSON.stringify({version,count,g:{...g,index}}))
 console.log(tag,rows.length,count)
}
if(task==='main'){
 const extra=join(root,'copies'),add=[],prior=new Set(idx.entries.map((e:any)=>e.id))
 const dirs=readdirSync(join(extra,'jobs')).filter(f=>f.endsWith('.json')).sort()
 if(dirs.length!==711)throw Error('转制不完整')
 for(const f of dirs){
  const x=read(join(extra,'jobs',f))
  if(!x.previous.every((k:string)=>prior.has(k)))throw Error('未批准的来源')
  if(!x.entries.length)continue
  const raw=readFileSync(join(extra,'original',x.original+'.json'))
  const obj=JSON.parse(raw.toString())
  if(Object.keys(obj).sort().join()!=='actions,dps,first,reason,source,team'||publish(raw,'json','original')!==x.original)throw Error('旧档不匹配')
  add.push(...x.entries)
 }
 const old=idx.entries
 idx.entries=[...add,...old]
 for(const e of idx.entries){
  const f=read(join(e.variant?extra:base,'team',e.row.key+'.json'))
  check(f,e.row,e.kind==='native')
  write(join(dest,'team',f.key+'.json'),JSON.stringify(f))
 }
 idx.rules=rules;idx.board.rules=rules;idx.board.version=version;idx.board.archiveVersion=version
 write(join(receipts,'directory.json'),JSON.stringify(idx))
 console.log(idx.entries.length,count)
}else for(const arg of process.argv.slice(5))division(arg)
