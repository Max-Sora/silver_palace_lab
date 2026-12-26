/** Public, approved plans only. The keys match gearCache.ts, including the candidate rules. */
import '../apps/web/src/storage/legacyEquipment'
import {canonical,keyMaterial} from '../apps/web/src/storage/teamReview'
import {createDefaultFormulaConfig,rankWindowGear,investmentTracks,optimizeWindowGear,gearChoices,evaluateGear,
 type WindowGearInput} from '../packages/engine/src'
import {readFileSync,mkdirSync,existsSync}from 'node:fs'
import {join}from 'node:path'
import {gzipSync,gunzipSync}from 'node:zlib'
import {hash,atomic,read}from './joint-io'
import assert from 'node:assert/strict'
const [root,loadout,extra]=process.argv.slice(2),frozenRules=readFileSync(join(root,'rules.txt'),'utf8').trim()
const binding=join(root,'versioning/basis-change.json')
const rules=existsSync(binding)?read(binding).publish:frozenRules
if(existsSync(binding))assert.equal(rules,readFileSync(join(root,'live.txt'),'utf8').trim())
assert.match(loadout,/^[a-f0-9]{64}$/)
const base=join(root,'release',rules,'presets'),out=join(base,'quick'),rec=join(root,'receipts',rules)
const idx=read(join(rec,'directory.json')),anchors:Record<string,string[]>=read(join(rec,'reference-ids.json'))
assert.equal(idx.rules,rules)
mkdirSync(out,{recursive:true})
const refs:Record<string,string>={}
const findings:Record<string,any[]>={}
const metrics={calculated:0,resumed:0,blocked:0,compared:0,current:0,invalid:0,duplicates:0,examples:0}
function store<T>(type:string,q:unknown,calc:()=>T):T{
 const key=hash(canonical([rules,loadout,type,JSON.parse(JSON.stringify(q))]))
 const cache=join(rec,'memo',key)
 if(existsSync(cache)){
  const id=readFileSync(cache,'utf8'),path=join(out,id+'.bin')
  if(existsSync(path)){
   const b=readFileSync(path)
   if(hash(b)===id){
    const data=JSON.parse(gunzipSync(b).toString())
    if(data.key===key&&data.result){refs[key]=id;metrics.resumed++;return data.result}
   }
  }
 }
 const result=calc()
 const bytes=gzipSync(JSON.stringify({key,result}))
 const id=refs[key]=hash(bytes)
 atomic(join(out,id+'.bin'),bytes);atomic(cache,id)
 metrics.calculated++
 return result
}
function extract(q:WindowGearInput,rank:ReturnType<typeof rankWindowGear>){
 const choices:Record<string,[string,number]>={}
 const base=evaluateGear(q,{id:'current',label:'当前',kind:'current',patch:{}})
 assert(base.score,base.problem);assert.equal(base.score.dps,rank.baselineDps)
 for(const [type,list]of [['motive',rank.motives],['suit',rank.suits],['book',rank.revelations]]as const){
  for(const item of list)if(item.isCurrent){
    choices[type+'-'+item.id]=[item.name||'当前配置',base.score.dps]
    metrics.current++
  }
 }
 for(const c of gearChoices(q,rank)){
  if(!['motive','suit','mixed','book'].includes(c.kind))continue
  if(c.blocked){metrics.blocked++;continue}
  const r=evaluateGear(q,JSON.parse(JSON.stringify(c)))
  if(!r.score){metrics.invalid++;continue}
  if(choices[c.id]){metrics.duplicates++;continue}
  choices[c.id]=[c.label,r.score.totalDamage/q.input.totalSeconds]
  metrics.compared++
 }
 return choices
}
const examples=new Set<string>(),groups=new Set<string>(),seen=new Set<string>(),needed=new Map<string,string>()
for(const e of idx.entries){
 if(!e.variant||e.form==='search'||groups.has(e.group))continue
 groups.add(e.group); examples.add(e.id)
}
for(const [actor,set]of Object.entries(anchors))for(const id of set){examples.add(id);needed.set(id,actor)}
const config=createDefaultFormulaConfig()
function publish(){
 atomic(join(out,'keys.json'),JSON.stringify({rules,loadout,refs}))
}
function evaluate(input:any,driverSlot:number,e?:any){
 for(const m of input.team){
  const slot=m.slot,q={input,slot,driverSlot,scope:'theory' as const,config}
  const first=!!e&&!seen.has(m.characterId)
  if(e&&!first&&slot!==driverSlot)continue
  const rank=store('window_loadout',q,()=>rankWindowGear(q))
  if(e&&slot===driverSlot&&needed.has(e.id)){
   assert.equal(needed.get(e.id),m.characterId)
   const path=join(rec,'findings',loadout,e.row.key+'.json')
   const choices=existsSync(path)?read(path):extract(q,rank)
   assert(Object.keys(choices).length>0)
   if(!existsSync(path))atomic(path,JSON.stringify(choices))
   ;(findings[m.characterId]??=[]).push({id:e.id,title:e.title,p:e.row.members[slot].potential,start:e.row.opening,choices})
  }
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
 metrics.examples++
 if(metrics.examples%10===0)publish()
 console.log(metrics.examples,seen.size,Object.keys(refs).length,metrics.calculated,metrics.compared,e?.id||'board')
}
// Compute the benchmark plans and condition leaders before any secondary examples.
const ids=new Set<string>()
for(const file of (extra&&existsSync(extra)?read(extra):[])){
 assert(file.rules===frozenRules||file.rules===rules)
 assert.equal(file.input.enemyId,'standard_boss_80')
 assert.equal(file.key,hash(keyMaterial(file.rules,file.driver,file.input)))
 const key=hash(keyMaterial(rules,file.driver,file.input))
 if(ids.has(key))continue
 ids.add(key);evaluate(file.input,file.driver)
}
publish()
for(const e of idx.entries){
 if(!examples.has(e.id))continue
 const p=read(join(base,'team',e.row.key+'.json'))
 assert.equal(p.rules,rules)
 evaluate(p.input,e.row.driver,e)
}
for(const [k,ids] of Object.entries(anchors))assert.equal(findings[k]?.length,ids.length)
atomic(join(rec,'findings.json'),JSON.stringify(findings))
atomic(join(rec,'public-gear.json'),JSON.stringify({rules,loadout,count:Object.keys(refs).length,metrics}))
publish()
console.log('public',rules,loadout,Object.keys(refs).length,metrics)
