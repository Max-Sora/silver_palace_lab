import '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import {createDefaultFormulaConfig,reviewRotation} from '../packages/engine/src'
const [root,base]=process.argv.slice(2)
const get=(p:string)=>JSON.parse(readFileSync(p,'utf8'))
const cases=get(join(root,'extra.json')),groups=get(join(base,'index.json')).board.groups
for(const z of cases){
 const g=groups.find((g:any)=>g.slug==='restored/gear/'+z.tag&&g.opening===100)
 const expected=get(join(root,'paired.json'))[z.tag][z.trio]
 const row=get(join(base,'roster',g.index+'.json')).rows.find((a:any)=>a[0]===expected.key)
 const pack=JSON.parse(gunzipSync(readFileSync(join(base,'roster',row[5]+'.bin'))).toString())
 const plans=pack.rows.find((a:any)=>a.id===row[0]).plans
 const input=structuredClone(plans[0].file.input)
 for(const [id,k,v,prev]of z.diff){
  const m=input.team.find((m:any)=>m.characterId===String(id))
  const key=k==='weapon'?'motiveId':k==='book'?'revelationId':null
  if(!key||m[key]!==String(prev))throw Error('历史实装不符')
  m[key]=String(v)
 }
 const r=reviewRotation(input,createDefaultFormulaConfig())
 if(r.issue||!r.summary)throw Error(JSON.stringify(r.issue))
 z.actual=r.summary.dps;z.input=input;console.log(z.trio,expected.v6,z.actual)
}
writeFileSync(join(root,'actual.json'),JSON.stringify(cases))
