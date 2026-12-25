import {GEAR_MAP,GEAR_SLOTS,getStandardSuitGear,evaluateGear,gearIssue,type GearChoice,type WindowGearInput,type CharacterLoadoutRankingResult} from '@sp-lab/engine'
export type Pattern='3+1'|'2+2'|'2+1+1'|'1+1+1+1'
export interface MixRequest {q:WindowGearInput;suits:CharacterLoadoutRankingResult['suits'];pattern:Pattern;depth:number}
// One verified, slot-specific item per suit; never counterfeit a refinement for a missing slot.
export function mixWindow({q,suits,pattern,depth}:MixRequest){
 const options=suits.filter(s=>s.id!=='mixed'&&!s.stockIssue).slice(0,depth||undefined).map(s=>{
  const pieces=s.gearIds?.length?s.gearIds.map(id=>GEAR_MAP.get(id)):getStandardSuitGear(s.id)
  return {s,pieces:GEAR_SLOTS.map(slot=>pieces.find(p=>p?.slot===slot))}
 })
 const best:GearChoice[]=[]
 let count=0,legal=0,scored=0
 const used=new Set<string>()
 const ids:string[]=[],refs:number[]=[],sets:string[]=[]
 function walk(i:number){
  if(i===4){
   const counts=[...new Set(sets)].map(x=>sets.filter(y=>x===y).length).sort((a,b)=>b-a)
   if(counts.join('+')!==pattern)return
   const id='mix-'+ids.join('-')+'-'+refs.join('')
   if(used.has(id))return
   used.add(id);count++
   const c:GearChoice={kind:'mixed',id,label:pattern+' · '+ids.map(x=>GEAR_MAP.get(x)!.name).join(' / '),
    description:'仅单件属性，未触发四件效果',patch:{gearIds:ids.slice(),suitId:null,suitPieceCount:0,gearRefinements:Object.fromEntries(GEAR_SLOTS.map((k,j)=>[k,refs[j]]))}}
   if(gearIssue(q,c))return
   legal++
   const result=evaluateGear(q,c)
   if(!result.score)return
   c.quickDps=result.score.dps;scored++
   best.push(c);best.sort((a,b)=>b.quickDps!-a.quickDps!)
   if(best.length>32)best.pop()
   return
  }
  for(const {s,pieces} of options){
   const piece=pieces[i]
   if(!piece)continue
   ids[i]=piece.id;refs[i]=s.gearRefinements?.[piece.slot]??0;sets[i]=piece.suitId;walk(i+1)
  }
 }
 walk(0)
 return {best,count,legal,scored,sets:options.length,pattern}
}
