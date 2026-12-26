import { CHARACTER_MAP, MOTIVE_MAP, REVELATION_MAP, SUIT_MAP } from './catalog'
import { getEquippedGear, GEAR_MAP, GEAR_SLOTS, refineGear, resolveOwnedGear } from './gear'
import { outfit, outfitClasses, publicOutfits, type Outfit, type OutfitClass } from './jointOutfits'
import { getRevelationResearchLevels, legalResearchTerms } from './revelationResearch'
import { getMotiveRefinementCap } from './stats'
import type { TeamMemberBuild } from './types'
import type { GearChoice, WindowGearInput } from './windowLoadouts'

export interface BookProfile {
  /** Profile values are outfit class keys, never scores. Always replay on the current team. */
  suits:string[];mixed:string[];threshold?:string
}
export interface JointProfile {
  actor:string; potential:number; motive:string|null
  byBook:Record<string,BookProfile>; leaders:string[]
}
export interface JointLocks {
  gear?:boolean[];book?:boolean;note?:boolean;motivation?:boolean;catalyst?:boolean
}
export interface JointOptions {
  locks?:JointLocks
  sameLevel?:boolean
  /** Rarity and refinement cannot exceed this slot's original budget. A signature preset
   * may additionally limit new motives to non-signature substitutes. */
  ceiling?:number
  excludeFive?:boolean
  excludeMotive?:string
  family?:'archive'|'native'|'both'
  profiles?:JointProfile[]
  manual?:GearChoice[]
  expanded?:boolean
}
type Build=TeamMemberBuild
export type Patch=Partial<Build>
export function outfitPart(b:Patch):Patch {
 return {gearIds:b.gearIds,gearRefinements:b.gearRefinements,suitId:b.suitId,suitPieceCount:b.suitPieceCount}
}
export function bookPart(b:Patch):Patch{
 return {revelationId:b.revelationId,revelationStudyLevels:b.revelationStudyLevels,revelationResearch:b.revelationResearch}
}
export function gearPatch(b:Build):Patch{
 return {...outfitPart(b),...bookPart(b),motiveId:b.motiveId,motiveRefinement:b.motiveRefinement}
}
export function gearKey(b:Patch){
 return JSON.stringify([b.motiveId,b.motiveRefinement,b.gearIds??b.suitId,GEAR_SLOTS.map(s=>b.gearRefinements?.[s]??0),b.revelationId,
  b.revelationStudyLevels,b.revelationResearch?.map(n=>n&&[n.id,n.level])])
}

export function choiceFrom(patch:Patch,kind:GearChoice['kind']='quick'):GearChoice{
 const parts=[]
 if(patch.motiveId)parts.push(MOTIVE_MAP.get(patch.motiveId)?.name)
 if(patch.gearIds)parts.push(patch.suitId?SUIT_MAP.get(patch.suitId)?.name:'行装混搭')
 if(patch.revelationId)parts.push('《'+REVELATION_MAP.get(patch.revelationId)?.name+'》')
 return {patch,kind,id:kind+'-'+gearKey(patch),label:parts.filter(Boolean).join(' · ')||'配装对照'}
}
export function motivePatches(b:Build,o:JointOptions={}):Patch[]{
 const profession=CHARACTER_MAP.get(b.characterId??'')?.profession
 const now=MOTIVE_MAP.get(b.motiveId??'')
 if(o.locks?.motivation)return []
 const max=o.ceiling??now?.rarity??5
 return [...MOTIVE_MAP.values()].filter(m=>m.profession===profession&&m.id!==b.motiveId&&
  m.id!==o.excludeMotive&&m.rarity<=max&&(!o.excludeFive||m.rarity<5)&&getMotiveRefinementCap(m)>=b.motiveRefinement)
  .map(m=>({motiveId:m.id,motiveRefinement:b.motiveRefinement}))
}

/** Preserve the exact occupancy and rank of every slot. Same-level permutations have
 * the same effects. Do not borrow protection terms from another pool. */
export function researchPatches(b:Build,bookId=b.revelationId,max=32):Patch[]{
 const book=REVELATION_MAP.get(bookId??''),source=b.revelationResearch
 if(!source?.some(Boolean)||!book)return []
 const pool=legalResearchTerms(book.enchantmentPools)
 const options=source.map(n=>n?[n.id,...[...pool].filter(k=>k!==n.id)].filter(k=>pool.has(k)&&getRevelationResearchLevels(k).includes(n.level)):[])
 const list:Patch[]=[], seen=new Set<string>()
 const used=new Set<string>()
 const notes=source.map(n=>n&&{...n})
 function walk(i:number){
   if(list.length>=max)return
   if(i===notes.length){
     const k=notes.map(n=>n&&n.level+':'+n.id).sort().join('/')
     if(!seen.has(k)){seen.add(k);list.push({revelationResearch:notes.map(n=>n&&{...n})})}
     return
   }
   const note=notes[i]
   if(!note){walk(i+1);return}
   for(const id of options[i]){
    if(used.has(id))continue
    note.id=id;used.add(id);walk(i+1);used.delete(id)
   }
 }
 walk(0)
 return list
}

export function candidateBooks(q:WindowGearInput,o:JointOptions={}):Patch[]{
 const m=q.input.team[q.slot],b=REVELATION_MAP.get(m.revelationId??'')
 const pool:Patch[]=[bookPart(m)]
 if(q.scope==='owned'){
   for(const r of q.box?.revelations??[]){
     if((o.locks?.book&&m.revelationId!==r.revelationId)||o.sameLevel&&b?.level!==REVELATION_MAP.get(r.revelationId)?.level)continue
     if(o.locks?.note&&JSON.stringify(m.revelationResearch)!==JSON.stringify(r.research))continue
     pool.push({revelationId:r.revelationId,revelationResearch:r.research??[],revelationStudyLevels:r.studyLevels})
   }
 }else if(!o.locks?.book){
   for(const candidate of REVELATION_MAP.values()){
    if(candidate.id===m.revelationId||candidate.rarity!==(q.scope==='recorded'?b?.rarity:5)||o.sameLevel&&candidate.level!==b?.level)continue
    if(o.family==='archive'&&candidate.substats.length!==3||o.family==='native'&&candidate.substats.length===3)continue
    const patch={...bookPart(m),revelationId:candidate.id}
    const terms=legalResearchTerms(candidate.enchantmentPools)
    if(m.revelationResearch?.some(n=>n&&!terms.has(n.id))&&!o.locks?.note)Object.assign(patch,researchPatches(m,candidate.id,1)[0])
    pool.push(patch)
   }
 }
 return pool
}
export function selectProfile(b:Build,profiles:JointProfile[]=[]){
 const id=b.characterId==='1002'&&!profiles.some(p=>p.actor==='1002')?'1001':b.characterId
 const actual=profiles.filter(a=>a.actor===id)
 return actual.find(r=>r.potential===b.constellation&&r.motive===b.motiveId)??actual.find(r=>r.potential===b.constellation)??actual[0]
}
function project(base:Build,part:Outfit,mask?:boolean[]):Outfit{
 if(!mask?.some(Boolean))return part
 const now=getEquippedGear(base)
 const items=getEquippedGear({...base,...part})
 return outfit(GEAR_SLOTS.flatMap((slot,i)=>(mask[i]?now:items).filter(g=>g.slot===slot)))
}
export function availableOutfits(q:WindowGearInput,o:JointOptions={}):OutfitClass[]{
 const b=q.input.team[q.slot]
 if(q.scope!=='owned')return publicOutfits(b)
 if(!q.box)return []
 const box=q.box
 const pieces=box.mode==='exact'?box.exactGears.flatMap(row=>resolveOwnedGear(row)??[]):
  [...GEAR_MAP.values()].filter(p=>box.availableSuitIds.includes(p.suitId)&&p.level===box.quickGearLevel&&p.rarity===box.quickGearRarity)
    .map(p=>refineGear(p,box.quickGearRefinement))
 // Remove occupied exact instances before enumerating. Match quality, level and refinement.
 if(box.mode==='exact'){
   for(const other of q.input.team)if(other.slot!==q.slot)for(const piece of getEquippedGear(other)){
     const pos=pieces.findIndex(p=>p.id===piece.id&&p.refinement===piece.refinement)
     if(pos>=0)pieces.splice(pos,1)
   }
 }
 const unique=[...new Map(pieces.map(x=>[x.id+'/'+x.refinement,x])).values()]
 // Identical owned copies can be consumed via inventoryIssue. Never collapse a different item by stats.
 if(box.mode==='exact'){
   const options=GEAR_SLOTS.map(slot=>unique.filter(p=>p.slot===slot))
   const total=options.reduce((n,r)=>n*r.length,1)
   if(total>8000){
     const limit=o.expanded?8000:320
     const out:OutfitClass[]=[]
     const stash=(parts:typeof unique)=>{if(parts.length===4)out.push({patch:outfit(parts),parts:parts.map(p=>[p]),key:'uid'+out.length,count:1})}
     for(const item of options[0])stash([item,...options.slice(1).flatMap(r=>r.find(x=>x.suitId===item.suitId)??[])])
     for(let i=0;i<limit;i++)stash(options.map((r,j)=>r[(i*(31+j*6)+Math.floor(i/7)*(j+1))%r.length]))
     return out
   }
 }
 return outfitClasses(unique,box.mode==='exact')
}
export function outfitsForBook(q:WindowGearInput,o:JointOptions,groups:OutfitClass[],book:Patch,depth:'driver'|'ally'|'exact'){
 const b=q.input.team[q.slot],profile=selectProfile(b,o.profiles),id=book.revelationId??''
 const other=[...REVELATION_MAP.values()].find(x=>x.substats.length===3&&x.affixId===REVELATION_MAP.get(id)?.affixId)
 const basis=profile?.byBook[id]??profile?.byBook[other?.id??'']
 const first=groups.filter(g=>!!g.patch.suitId),mix=groups.filter(g=>!g.patch.suitId)
 const order=[basis?.suits[0],basis?.mixed[0],basis?.threshold]
 const wanted=order.flatMap(k=>groups.find(g=>g.key===k)??[])
 const chosen=depth==='exact'||q.scope==='owned'&&groups.length<=64?groups:
    !wanted.length?[...first.slice(0,4),...mix.slice(0,4)]:
    depth==='ally'?[wanted[0],...(profile?.leaders.includes(id)?wanted.slice(1,2):[])]:wanted
 return chosen.map(c=>project(b,c.patch,o.locks?.gear))
}
export function obeysLocks(before:Build,after:Build,o:JointOptions){
 const locks=o.locks
 // Apply the same constraints to manually pinned candidates and owned instances.
 // An existing book / weapon is always allowed as the reference, even outside the replacement pool.
 if(before.motiveId!==after.motiveId){
   const rarity=MOTIVE_MAP.get(after.motiveId??'')?.rarity
   if(!rarity||rarity>(o.ceiling??5)||o.excludeFive&&rarity>=5||o.excludeMotive===after.motiveId)return false
 }
 if(o.family&&o.family!=='both'&&before.revelationId!==after.revelationId){
   const book=REVELATION_MAP.get(after.revelationId??'')
   if(!book||(o.family==='archive')!==(book.substats.length===3))return false
 }
 if(locks?.book&&(before.revelationId!==after.revelationId||JSON.stringify(before.revelationStudyLevels)!==JSON.stringify(after.revelationStudyLevels)))return false
 if(locks?.note&&JSON.stringify(before.revelationResearch??[])!==JSON.stringify(after.revelationResearch??[]))return false
 if(locks?.motivation&&(before.motiveId!==after.motiveId||before.motiveRefinement!==after.motiveRefinement))return false
 if(locks?.catalyst&&JSON.stringify(before.catalystIds??[])!==JSON.stringify(after.catalystIds??[]))return false
 if(o.sameLevel&&REVELATION_MAP.get(before.revelationId??'')?.level!==REVELATION_MAP.get(after.revelationId??'')?.level)return false
 if(locks?.gear?.some(Boolean)){
   const a=getEquippedGear(before),b=getEquippedGear(after)
   if(GEAR_SLOTS.some((key,i)=>locks.gear![i]&&[a,b].map(p=>p.find(x=>x.slot===key)).some((v,_,list)=>v?.id!==list[0]?.id||v?.refinement!==list[0]?.refinement)))return false
 }
 return true
}
