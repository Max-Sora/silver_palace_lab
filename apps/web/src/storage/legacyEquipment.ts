import { REVELATION_MAP, formatGearAttribute, type RevelationDef } from '@sp-lab/engine'
import books from '../data/archiveBooks.json'

// An opt-in historical catalogue. Native family defaults, inventory and saved IDs remain unchanged.
export const archiveBooks: Record<string, (typeof books)[keyof typeof books]> = books
export function registerHistory() {
  const label=(key:string)=>formatGearAttribute({key,value:0}).label
  for(const [id,b] of Object.entries(archiveBooks)){
    const original=REVELATION_MAP.get(b.base)
    if(!original || original.rarity!==5 || original.affixId!==b.effect || b.subs.length!==3) throw Error('历史启示版本不匹配 '+id)
    const book:RevelationDef={...original,id,level:b.level,familyId:id,enchantmentPools:b.pools,
      mainStat:{...b.main,label:label(b.main.key)},substats:b.subs.map(s=>({...s,label:label(s.key)}))}
    const old=REVELATION_MAP.get(id)
    if(old && JSON.stringify(old)!==JSON.stringify(book))throw Error('历史启示 ID 冲突 '+id)
    REVELATION_MAP.set(id,book)
  }
}
registerHistory()
export function bookSource(id?:string|null){
 const b=archiveBooks[id??'']
 if(b)return b.source+(b.conflict?' · 旧效果 ID 冲突，按核对后的系列转制':'')+' · 历史属性，采用现版被动'
 const old=Object.values(archiveBooks).find(x=>x.base===id)
 return old?'同系列历史记录 · '+old.source+'，此版本掉落未核实':'来源待核实'
}
