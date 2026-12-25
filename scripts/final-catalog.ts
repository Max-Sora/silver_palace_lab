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
const version=hash(canonical([rules,archiveBooks,idx.board.version,'dual64',hash(readFileSync('scripts/fair-search.ts'))]))
const dest=join(root,'release',rules,'presets'),receipts=join(root,'receipts',rules)
for(const d of ['roster','team','original','clock'])mkdirSync(join(dest,d),{recursive:true})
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
import {describeWindow} from '../packages/engine/src'
function bake(row:any,input:any,route:string,method:string){
 const {driver,opening}=row,key=hash(keyMaterial(rules,driver,input))
 const a=inspectPlan(input,{driver,opening,route,method,source:'历史实装 · 双路等预算',plans:1},key)
 const s=describeWindow(a.timeline)
 return {row:a.row,overlap:s.overlap,ultimates:s.ultimates,own:s.damageBySlot[driver],field:s.field[driver],file:{key,rules,input,driver,summary:a.summary}}
}
function division(i:number,tag?:string){
 const g=idx.board.groups[i], rows=read(join(base,'roster',g.index+'.json')).rows, blocks=new Map(),metrics=new Map()
 const clocks=new Map(),jobs=new Set(),audit:any[]=[]
 if(tag){
  const {config,rows:source}=unzip(join(re,'history',tag+'.gz'))
  for(let k=0;k<34;k++){
   const data=unzip(join(root,'ticks',tag+'-'+k+'.gz')),teams:any={}
   for(const [raw,[ids,axes]]of Object.entries(data)as [string,any][]){
    const orig=source[raw]
    if(orig.team.some((m:any,j:number)=>m.panel&&Object.keys(m.panel).length||m.instances?.length||String(m.id)!==ids[j])||axes.length!==orig.paths.length||clocks.has(raw))throw Error('archive source')
    teams[raw]=orig.team
    for(const [j,axis]of axes.entries()){
     if(axis[1]!==orig.scores[j].events||canonical(axis[5].map((z:any)=>[z[0],z[4],z[7]]))!==canonical(orig.paths[j]))throw Error('clock')
    }
   }
   const key=publish(gzipSync(JSON.stringify({data,teams,config}),{level:4}),'bin','clock')
   for(const raw of Object.keys(data))clocks.set(raw,key)
  }
  if(clocks.size!==g.count)throw Error('archive size')
 }
 for(const row of rows){
  const block=row[5]
  if(!blocks.has(block)){
   const src=readFileSync(join(base,'roster',block+'.bin'))
   const b=JSON.parse(gunzipSync(src).toString())
   if(hash(src)!==block||b.rule!==idx.board.version)throw Error('old block')
   const pass=tag&&unzip(join(root,'fair',tag,blocks.size+'.gz'))
   if(pass&&(pass.block!==block||pass.budget!==64||pass.seed!==103))throw Error('budget')
   for(const [j,job]of b.rows.entries()){
    for(const p of job.plans)check(p.file,p.row)
    if(!pass)continue
    const x=pass.rows[j],p=job.plans[0],clock=clocks.get(x.raw)
    if(!clock||x.id!==job.id||jobs.has(x.raw)||x.warm.calls!==64||x.cold.calls!==64)throw Error('pair '+job.id)
    jobs.add(x.raw)
    const old=job.plans.at(-1).row.dps
    job.plans=x.plans.map((z:any,k:number)=>{
      const a=bake(p.row,{...p.file.input,steps:z.steps},k?'advanced':'regular',z.label)
      if(a.row.damage!==z.damage||a.row.switches!==z.switches)throw Error('score')
      count++;return a
    })
    const hist=job.history
    hist.clock=clock;hist.raw=x.raw;hist.compare={cold:x.cold,warm:x.warm,old,seed:pass.seed}
    hist.records=x.records
    job.budget=pass.budget;job.calls=pass.budget*2
    const ms=job.plans.map((p:any)=>[p.row.damage,p.row.switches,p.row.steps,p.overlap,p.ultimates,p.row.dps,p.own,p.field])
    metrics.set(job.id,ms)
    audit.push([job.id,x.raw,old,x.cold,x.warm,ms,x.records.map(({steps,shift,...rest}:any)=>({...rest,maxShift:shift?.length?Math.max(...shift.map(Math.abs)):null}))])
   }
   b.rule=version;blocks.set(block,publish(gzipSync(JSON.stringify(b),{level:3}),'bin'))
  }
  row[5]=blocks.get(block)
  if(tag){const ms=metrics.get(row[0]);row[3]=ms[0];row[4]=ms[1]??null}
 }
 if(tag){
  if(jobs.size!==816)throw Error('coverage')
  write(join(receipts,tag+'.audit.gz'),gzipSync(JSON.stringify(audit)))
 }
 const index=publish(JSON.stringify({version,rules,rows}))
 write(join(receipts,i+'.json'),JSON.stringify({version,count,g:{...g,index}}))
 console.log(i,tag,rows.length,count)
}
if(task==='main'){
 for(const e of idx.entries){
  if(e.archive){
   const raw=readFileSync(join(base,'original',e.archive+'.json'))
   if(publish(raw,'json','original')!==e.archive)throw Error('origin key')
  }
  const f=read(join(base,'team',e.row.key+'.json'))
  check(f,e.row,e.kind==='native')
  write(join(dest,'team',f.key+'.json'),JSON.stringify(f))
 }
 idx.rules=rules;idx.board.rules=rules;idx.board.version=version;idx.board.archiveVersion=version
 write(join(receipts,'directory.json'),JSON.stringify(idx))
 console.log(idx.entries.length,count)
}else division(+task,process.argv[6])
