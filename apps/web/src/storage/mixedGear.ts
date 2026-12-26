import { GEAR_SLOTS, getEquippedGear, availableOutfits, outfit, evaluateGear, gearIssue,
 type GearChoice, type WindowGearInput, type CharacterLoadoutRankingResult,type GearPiece } from '@sp-lab/engine'
export type Pattern='3+1'|'2+2'|'2+1+1'|'1+1+1+1'
export interface MixRequest {q:WindowGearInput;suits:CharacterLoadoutRankingResult['suits'];pattern:Pattern;depth:number}
/** Enumerate by slot, not by a suit's initial DPS. Collapse equivalent substats only
 * for the same shape, outside active four-piece bonuses and outside exact ownership. */
export function mixWindow({q,suits,pattern,depth}:MixRequest){
 const subset=new Set(suits.filter(x=>x.id!=='mixed'&&!x.stockIssue).slice(0,depth||undefined).map(x=>x.id))
 const groups=availableOutfits(q,{expanded:true})
 const best:GearChoice[]=[],sets=new Set<string>()
 let count=0,legal=0,scored=0
 const current=getEquippedGear(q.input.team[q.slot])
 const held=(p:GearPiece)=>current.some(t=>t.id===p.id&&t.refinement===p.refinement)
 for(const g of groups){
  if(g.patch.suitId)continue
  const options=g.parts.map(pool=>pool.filter(p=>!depth||subset.has(p.suitId)))
  if(options.some(pool=>!pool.length))continue
  let chosen:GearPiece[]|undefined
  const parts:GearPiece[]=[]
  function walk(i:number){
   if(i<GEAR_SLOTS.length){
    for(const p of options[i]){parts[i]=p;walk(i+1)}
    return
   }
   const n=new Map<string,number>()
   for(const p of parts)n.set(p.suitId,(n.get(p.suitId)??0)+1)
   if([...n.values()].sort((a,b)=>b-a).join('+')!==pattern)return
   count++
   for(const p of parts)sets.add(p.suitId)
   if(!chosen&&!parts.every(held))chosen=parts.slice()
  }
  walk(0)
  if(!chosen)continue
  const pick=chosen as GearPiece[],patch=outfit(pick)
  const id='mix-'+pick.map(p=>p.id+'r'+p.refinement).join('-')
  const c:GearChoice={kind:'mixed',id,label:pattern+' · '+pick.map(p=>p.name).join(' / '),
    description:'仅单件属性，未触发四件效果',patch}
  if(gearIssue(q,c))continue
  legal++
  const result=evaluateGear(q,c)
  if(!result.score)continue
  c.quickDps=result.score.totalDamage/q.input.totalSeconds;scored++
  best.push(c);best.sort((a,b)=>b.quickDps!-a.quickDps!)
  if(best.length>32)best.pop()
 }
 return {best,count,legal,scored,sets:sets.size,pattern}
}
