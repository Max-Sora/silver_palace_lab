import '../apps/web/src/storage/legacyEquipment'
import {canonical} from '../apps/web/src/storage/teamReview'
import {createDefaultFormulaConfig,rankWindowGear,investmentTracks,optimizeWindowGear} from '../packages/engine/src'
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync}from 'node:fs'
import {join}from 'node:path'
import {createHash}from 'node:crypto'
import {gzipSync}from 'node:zlib'
const [root]=process.argv.slice(2),rules=readFileSync(join(root,'rules.txt'),'utf8').trim()
const base=join(root,'release',rules,'presets'),out=join(base,'quick'),idx=JSON.parse(readFileSync(join(root,'receipts',rules,'directory.json'),'utf8'))
const hash=(b:any)=>createHash('sha256').update(b).digest('hex')
mkdirSync(out,{recursive:true})
const refs:Record<string,string>={}
function store(type:string,q:any,calc:()=>any){
 const key=hash(canonical([rules,type,JSON.parse(JSON.stringify(q))]))
 const cache=join(root,'quick-'+key)
 if(existsSync(cache)){
  const id=readFileSync(cache,'utf8')
  if(existsSync(join(out,id+'.bin'))){refs[key]=id;return}
 }
 const bytes=gzipSync(JSON.stringify({key,result:calc()}))
 const id=refs[key]=hash(bytes)
 writeFileSync(join(out,id+'.bin'),bytes)
 writeFileSync(cache,id)
}
const examples=new Set<string>(),groups=new Set<string>(),seen=new Set<string>()
for(const e of idx.entries){
 if(!e.variant||e.form==='search'||groups.has(e.group))continue
 groups.add(e.group); examples.add(e.id)
}
for(const set of Object.values(idx.findings)as any[][])for(const e of set)examples.add(e.id)
for(const e of idx.entries){
 if(!examples.has(e.id))continue
 const input=JSON.parse(readFileSync(join(base,'team',e.row.key+'.json'),'utf8')).input
 for(const m of input.team){
  const slot=m.slot,q={input,slot,driverSlot:e.row.driver,scope:'theory' as const,config:createDefaultFormulaConfig()}
  const first=!seen.has(m.characterId)
  if(!first&&slot!==q.driverSlot)continue
  store('window_loadout',q,()=>rankWindowGear(q))
  if(first){
   for(const t of investmentTracks(m)){
    const choices=t.options.filter((_,i)=>i!==t.current)
    if(!choices.length)continue
    const request={...q,choices,budget:16,seed:103,rounds:1 as const}
    store('window_gear',{request},()=>optimizeWindowGear(request))
   }
   seen.add(m.characterId)
  }
 }
 console.log(e.id,seen.size,Object.keys(refs).length)
 writeFileSync(join(out,'keys.tmp'),JSON.stringify({rules,refs}));renameSync(join(out,'keys.tmp'),join(out,'keys.json'))
}
