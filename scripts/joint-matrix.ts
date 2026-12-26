import {archiveBooks} from '../apps/web/src/storage/legacyEquipment'
import {createDefaultFormulaConfig, gearIssue,withGear,reviewRotation,REVELATION_MAP,type GearChoice} from '../packages/engine/src'
import {publicOutfits,outfit, equivalentPieces} from '../packages/engine/src/jointOutfits'
import {readFileSync,writeFileSync,renameSync}from'node:fs'
import {join}from'node:path'
import assert from 'node:assert/strict'
const [inputPath,dir,index,mode]=process.argv.slice(2)
const s=JSON.parse(readFileSync(inputPath,'utf-8'))[Number(index)]
const {input,driver:slot}=s.p.file
const m=input.team[slot],config=createDefaultFormulaConfig()
const q={scope:'theory' as const,input,slot,config}
const outfits=publicOutfits(m)
const base=reviewRotation(input,config)
console.log(index,s.slug,m.characterId,outfits.length,base.summary?.totalDamage,base.issue)
if(mode==='old'||mode==='native')assert.equal(base.summary?.totalDamage,s.p.row.damage)
const books=mode==='native'?[...REVELATION_MAP.values()].filter(b=>b.rarity===5&&b.substats.length!==3).map(b=>b.id):Object.keys(archiveBooks)
assert.equal(outfits.length,178)
assert.equal(books.length,29)
assert.equal(outfits.reduce((n,x)=>n+x.count,0),16**4)
const entries:any[]=[],t0=performance.now()
let checks=0
for(const revelationId of books){
  const book=REVELATION_MAP.get(revelationId)!
  const bookRows:any[]=[]
  for(const o of outfits){
    const c:GearChoice={kind:'quick',label:book.name,id:o.key+'-'+revelationId,patch:{...o.patch,revelationId,revelationResearch:m.revelationResearch,revelationStudyLevels:m.revelationStudyLevels}}
    const error=gearIssue(q,c)
    const item={key:o.key,patch:c.patch,error}as any
    if(!error){
      const team=withGear(input.team,slot,c)
      const r=reviewRotation({...input,team},config,{compactHud:true})
      if(r.issue)item.failure=r.issue
      else Object.assign(item,{damage:r.summary!.totalDamage,direct:r.timeline.directDamage,own:r.timeline.slotDamage[slot]})
    }
    bookRows.push(item)
  }
  bookRows.sort((a,b)=>(b.damage??-1)-(a.damage??-1))
  const best=bookRows[0]
  if(best.damage!=null){
    const g=outfits.find(x=>x.key===best.key)!
    const c=JSON.parse(JSON.stringify({id:'roundtrip',label:'check',kind:'quick',patch:best.patch}))
    assert.equal(gearIssue(q,c),undefined)
    const test=(candidate:GearChoice)=>reviewRotation({...input,team:withGear(input.team,slot,candidate)},config).summary?.totalDamage
    assert.equal(test(c),best.damage)
    const choices=equivalentPieces(g)
    best.alternatives=choices.map(a=>a.map(x=>x.id))
    for(let i=0;i<4;i++){
      if(choices[i].length<=1)continue
      const other=choices.map((a,j)=>i===j?a[(Number(index)+entries.length+1)%a.length]:a.find(x=>x.id===best.patch.gearIds[j])!)
      const alt={...c,patch:{...c.patch,...outfit(other)}}
      assert.equal(gearIssue(q,alt),undefined)
      assert.equal(test(alt),best.damage);checks++
    }
  }
  entries.push(...bookRows)
}
entries.sort((a,b)=>(b.damage??-1)-(a.damage??-1))
const elapsed=performance.now()-t0
const report={id:s.id,route:s.route,base:base.summary?.totalDamage,issue:base.issue,slot,checks,elapsed,entries}
const target=join(dir,index+'.json')
writeFileSync(target+'.tmp',JSON.stringify(report));renameSync(target+'.tmp',target)
console.log(index,'matrix',entries.length,'legal',entries.filter(x=>x.damage!=null).length,'winner',entries[0].damage,entries[0].patch.gearIds,entries[0].patch.revelationId,'ms',elapsed,'rss',process.memoryUsage().rss)
