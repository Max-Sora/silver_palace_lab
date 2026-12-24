// Fixture audit against the same indexed plans used by the UI. Run only on local evidence.
import '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
import {createDefaultFormulaConfig,reviewRotation,computeTeamStats,CHARACTER_MAP,REVELATION_MAP,withoutOutgoing,ACTION_MAP} from '../packages/engine/src'
const [dir,base]=process.argv.slice(2)
const get=(p:string)=>JSON.parse(readFileSync(p,'utf8'))
const entries=get(join(base,'index.json')).entries
const out:any={};const config=createDefaultFormulaConfig()
const source=(e:any)=>get(join(base,'team',e.row.key+'.json')).input
const pick=entries.find((e:any)=>e.variant&&e.row.members.some((m:any,i:number)=>e.row.members.some((n:any,j:number)=>i!==j&&CHARACTER_MAP.get(m.id)!.element===CHARACTER_MAP.get(n.id)!.element))&&new Set(e.row.members.map((m:any)=>CHARACTER_MAP.get(m.id)!.element)).size>1)
const q=source(pick),members=q.team
const el=(i:number)=>CHARACTER_MAP.get(members[i].characterId)!.element
const i=members.findIndex((m:any,j:number)=>members.some((n:any,k:number)=>j!==k&&el(j)===el(k)))
const j=members.findIndex((m:any,k:number)=>i!==k&&el(i)===el(k))
const value=()=>[...computeTeamStats(members).members.values()].map(s=>s.stats.ampMult)
for(const m of members)if(REVELATION_MAP.get(m.revelationId)?.affixId===9071)m.revelationId=null
const empty=value()
const book=[...REVELATION_MAP.values()].find(b=>b.id==='72405075')??REVELATION_MAP.get('72500007')!
assert.equal(book.affixId,9071)
members[i].revelationId=book.id
const v=value(),without=withoutOutgoing(i,'book-9071',value)
for(const k of [0,1,2,3])assert(Math.abs(v[k]-without[k]-(k!==i&&el(i)===el(k)?.192:0))<1e-6)
members[j].revelationId=book.id
const twice=value()
assert(Math.abs(twice[i]-v[i])<1e-6)
out.aura={source:pick.id,version:book.id,first:i,second:j,elements:[0,1,2,3].map(el),empty,v,without,twice}
let touched=0
out.shields=[]
for(const e of entries){
 if(!e.variant||!e.row.members.some((m:any)=>m.id==='1502'))continue
 const x=source(e),slot=x.team.findIndex((m:any)=>m.characterId==='1502')
 x.team[slot].motiveId='12042003';x.team[slot].motiveRefinement=1
 const t=reviewRotation(x,config)
 if(t.issue)continue
 const spans=t.timeline.buffSpans.filter(s=>s.sourceSlot===slot&&(/野家族|748101/.test(s.id+s.name+s.sourceName)))
 if(!spans.length)continue
 const skills=t.timeline.events.filter(a=>a.slot===slot).map(a=>[a.startTick,a.actionName,a.skillType])
 const no=withoutOutgoing(slot,spans[0].id,()=>reviewRotation(x,config))
 assert(!no.issue)
 assert.equal(reviewRotation(x,config).summary?.totalDamage,t.summary?.totalDamage)
 out.shields.push({source:e.id,slot,skills,spans,total:t.summary?.dps,without:no.summary?.dps,delta:t.timeline.totalDamage-no.timeline.totalDamage})
 if(!touched){
  const before=x.steps.slice(0,x.steps.findIndex((s:any)=>s.slot===slot))
  if(before.length){
   const control=reviewRotation({...x,steps:before},config)
   if(!control.issue){assert(!control.timeline.buffSpans.some(b=>b.id===spans[0].id));out.noShield={source:e.id,steps:before.length,spans:0};touched++}
  }
 }
 if(out.shields.length>=10&&touched)break
}
console.log(out.aura,out.shields.length,out.noShield,out.shields[0]?.spans[0])
writeFileSync(join(dir,'support.json'),JSON.stringify(out))
