import { CHARACTER_MAP, GEAR_MAP, GEAR_SLOTS, MOTIVE_MAP, REVELATION_MAP, SUIT_MAP,
 getEquippedGear, getRevelationResearchEffects, type GearPiece, type TeamMemberBuild, type Patch
} from '@sp-lab/engine'
import { archiveBooks } from './legacyEquipment'
import origins from '../data/gearOrigins.json'
import sources from '../data/release-motive-sources.json'

const formatter=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export const decimal=(n:number)=>formatter.format(n)
// Do not use the rounded compatibility field for UI comparisons or exports.
export const resultDps=(r:{totalDamage:number;totalSeconds:number})=>r.totalSeconds>0?r.totalDamage/r.totalSeconds:0
export const signed=(n:number)=>(n>=0?'+':'')+decimal(n)
export const percent=(n:number,base:number)=>base?signed(100*(n-base)/base)+'%':'—'
export const who=(m:TeamMemberBuild)=>CHARACTER_MAP.get(m.characterId??'')?.name??'空位'
export const idOf=(m:TeamMemberBuild)=>m.characterId??''
export const motive=(id?:string|null)=>MOTIVE_MAP.get(id??'')
export const revelation=(id?:string|null)=>REVELATION_MAP.get(id??'')
export const suit=(m:TeamMemberBuild)=>m.suitPieceCount===4?SUIT_MAP.get(m.suitId??''):undefined
export const noteText=(m:Patch)=>getRevelationResearchEffects(m.revelationResearch).map(z=>z.label).join('、')||'无附记'
export function bookVersion(id?:string|null){
 const b=revelation(id)
 return !b?'无启示':b.rarity+'★ Lv.'+b.level+' · '+(archiveBooks[b.id]?'历史三副属性':'原生 '+b.substats.length+' 副属性')
}
export function icon(g:GearPiece){
 const items=origins.items[g.suitId as keyof typeof origins.items]
 const id=items?.[String(GEAR_SLOTS.indexOf(g.slot)+1) as '1'|'2'|'3'|'4']
 const item=id?GEAR_MAP.get(id):undefined
 return item?.name===g.name?'/game-icons/Icon/Gear/'+id+'.webp':SUIT_MAP.get(g.suitId)?.iconUrl
}
export function dungeon(id?:string|null){
 const routes=origins.dungeons[(id??'') as keyof typeof origins.dungeons]
 return routes?.map(p=>p.name).join(' / ')||'副本待核实'
}
export function motiveSource(id?:string|null){
 const keys=(sources.sources as Record<string,string[]>)[id??'']??[]
 return keys.map(k=>{
  const a=(sources.methods as Record<string,{category:string;label?:string}>)[k]
  if(k==='shopBundle'&&id==='12051001')return '启幕珍赏 · 国区 iOS ¥6（1.0，限购一次）'
  return a?.label??a?.category
 }).filter(Boolean).join(' / ')||'获取方式待核实'
}
export const provenance={wiki:origins.source,ver:origins.version,motives:sources.version,
 detective:'https://www.sina.cn/news/detail/5374984374718482.html',
 price:'https://apps.apple.com/cn/app/id6758292180',
 inn:'https://gachaowl.com/zh/games/silver-palace/guides/epiphanies/'}
export function outfitLabel(m:TeamMemberBuild){
 const set=suit(m)
 if(set)return set.name+'四件'
 const gear=getEquippedGear(m)
 const counts=new Map<string,number>()
 for(const p of gear)counts.set(p.suitId,(counts.get(p.suitId)??0)+1)
 const leader=[...counts].sort((a,b)=>b[1]-a[1])[0]
 if(leader?.[1]===3&&gear.length===4)return SUIT_MAP.get(leader[0])?.name+'三件＋'+gear.find(p=>p.suitId!==leader[0])?.name
 if(!gear.length)return '未装备行装'
 return gear.map(p=>p.name).join(' / ')
}
export function changesText(m:TeamMemberBuild,p:Patch){
 const target={...m,...p},out:string[]=[]
 if(m.motiveId!==target.motiveId||m.motiveRefinement!==target.motiveRefinement)out.push((motive(target.motiveId)?.name??'卸下动机')+' R'+target.motiveRefinement)
 if(getEquippedGear(m).map(x=>x.id+':'+x.refinement).join()!==getEquippedGear(target).map(x=>x.id+':'+x.refinement).join())out.push(outfitLabel(target))
 if(target.revelationId!==m.revelationId)out.push('《'+(revelation(target.revelationId)?.name??'空')+'》')
 const old=new Set(getRevelationResearchEffects(m.revelationResearch).map(x=>x.label))
 if(noteText(m)!==noteText(target)){
   const names=getRevelationResearchEffects(target.revelationResearch).map(x=>x.label).filter(x=>!old.has(x))
   if(names.length)out.push('附记 '+names.join('、'))
 }
 return out
}
