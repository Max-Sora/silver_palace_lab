import {GEAR_PIECES, GEAR_SLOTS, getEquippedGear, refineGear, type GearPiece} from './gear'
import type {TeamMemberBuild} from './types'

export type Outfit = Pick<TeamMemberBuild,'gearIds'|'suitPieceCount'|'suitId'|'gearRefinements'>
export function outfit(pieces:readonly GearPiece[]):Outfit {
  const same=pieces.every(p=>p.suitId===pieces[0].suitId)
  return {gearIds:pieces.map(p=>p.id),gearRefinements:Object.fromEntries(pieces.map(p=>[p.slot,p.refinement])),
    suitId:same?pieces[0].suitId:null,suitPieceCount:same?pieces.length:0}
}
export interface OutfitClass {
  key:string; parts:GearPiece[][]; patch:Outfit; count:number
}
/** Stat-equivalent pieces can be interchanged only outside a set. Keep the actual piece
 * lists for auditing and never apply this reduction to individually owned copies. */
export function outfitClasses(pieces:GearPiece[], exact=false):OutfitClass[] {
  const slots=GEAR_SLOTS.map(slot=>pieces.filter(x=>x.slot===slot))
  const sets:OutfitClass[]=[], mixes:OutfitClass[]=[]
  const keys=slots.map(items=>{
    const by=new Map<string,GearPiece[]>()
    for(const p of items){
      const key=JSON.stringify([p.level,p.rarity,p.refinement,p.main,p.sub,...(exact?[p.id]:[])])
      const group=by.get(key)??[]
      group.push(p);by.set(key,group)
    }
    return [...by.values()]
  })
  function walk(parts:GearPiece[][]){
    if(parts.length<4){for(const pool of keys[parts.length])walk([...parts,pool]);return}
    const pick=parts.map(g=>g[0])
    let count=parts.reduce((n,a)=>n*a.length,1)
    for(const first of parts[0]){
      const set=parts.map(g=>g.find(p=>p.suitId===first.suitId))
      if(set.every((p):p is GearPiece=>!!p)){
        sets.push({key:'s'+first.suitId,parts:set.map(p=>[p]),patch:outfit(set),count:1});count--
      }
    }
    if(!count)return
    if(pick.every(p=>p.suitId===pick[0].suitId)){
      const i=parts.findIndex(g=>g.some(p=>p.suitId!==pick[0].suitId))
      pick[i]=parts[i].find(p=>p.suitId!==pick[0].suitId)!
    }
    mixes.push({key:'m'+mixes.length,parts,patch:outfit(pick),count})
  }
  walk([])
  return sets.concat(mixes)
}
const pools=new Map<string,OutfitClass[]>()
export function publicOutfits(m:TeamMemberBuild){
  const now=getEquippedGear(m)
  if(now.length!==4)return []
  const k=now.map(p=>[p.level,p.rarity,p.refinement].join('/')).join('-')
  let result=pools.get(k)
  if(!result){
    const pool=now.flatMap(p=>GEAR_PIECES.filter(x=>x.slot===p.slot&&x.level===p.level&&x.rarity===p.rarity).map(x=>refineGear(x,p.refinement)))
    result=outfitClasses(pool)
    pools.set(k,result)
  }
  return result
}
export function equivalentPieces(group:OutfitClass, gearIds=group.patch.gearIds!){
  return group.parts.map((choices,i)=>choices.filter(p=>{
    const pieces=group.parts.map((items,j)=>i===j?p:items.find(x=>x.id===gearIds[j])!)
    return pieces.every(Boolean)&&outfit(pieces).suitId===group.patch.suitId
  }))
}
