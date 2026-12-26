/** Sensitivity only, never changes the ranked score. Retain each winning setup
 * and every command timestamp, keep a single strongest copy of each team aura.
 * No re-selection, no replacement, no compensation for lost damage. */
import {readFileSync,existsSync}from'node:fs'
import {join}from'node:path'
import assert from'node:assert/strict'
import {createDefaultFormulaConfig,withTeamStudy,type ReviewInput}from'@sp-lab/engine'
import {read,hash,atomic,catalog}from'./joint-io'
import {chosenEdits}from'../apps/web/src/storage/finishGear'
import {singleAura}from'../apps/web/src/storage/stackProof'
const [root,rawRules,...flags]=process.argv.slice(2)
const m=read(readFileSync(join(root,'gear.path'),'utf8').trim())
assert.equal(m.rules,rawRules);assert.equal(m.catalog,catalog)
const engine=hash(readFileSync(process.argv[1]))
const folder=join(root,'auras',engine,m.version)
const config=createDefaultFormulaConfig()
function audit(i:number){
 const b=m.blocks[i],k=b.key
 const path=join(root,'gear',m.gearEngine,k+'.gz')
 if(!existsSync(path))return
 const dest=join(folder,k+'.json')
 const g=hash(readFileSync(path))
 if(existsSync(dest)){
   assert.equal(read(dest).source,g)
   return true
 }
 const src=read(path)
 const base=read(join(root,'axes',m.axisEngine,k+'.gz'))
 assert.equal(src.version,m.version);assert.equal(base.version,m.axisVersion)
 const results:any[]=[]
 let checks=0
 for(const row of base.rows){
  const values=src.rows.find((x:any)=>x.id===row.id)
  const {input,driver}=row.plans[0].file as {input:ReviewInput;driver:number}
  const paired=!input.team.some((n,j)=>j!==driver && (n.characterId==='1501'||n.characterId==='1001'))
  const k3=input.team.map(v=>v.characterId).filter((_,i)=>i!==driver).sort().join('/')
  const paths=row.plans.map((p:any,r:number)=>{
    const proof=values.plans[r]
    assert.equal(p.file.key,proof.key)
    const test=proof.paired.runs[proof.pick]
    return {r,stock:p.row.damage,fixed:proof.team.score.damage,higher:test.grid[test.selected].score.damage}
  })
  const seen=new Map<string,any>()
  const stages:any={},sensitivity:Record<string,[string,number|null]>[]=[]
  for(const best of paths){
   const warnings:Record<string,[string,number|null]>={}
   for(const which of ['stock','fixed','higher']){
    const p=row.plans[best.r], j=values.plans[best.r]
    const side=which==='higher'?j.pick:which==='stock'?0:1
    const route=which==='higher'?j.paired.runs[side].selected:0
    const key=best.r+'|'+side+'|'+route
    if(!seen.has(key)){
      const original=p.file.input
      const team=side?withTeamStudy({input:original,slot:driver,config,scope:'theory'},chosenEdits(j,route)):original.team
      const ideal={...original,team,steps:j.paired.steps[route]}
      const probe=singleAura(ideal,config)
      if(probe)checks++
      seen.set(key,{key,score:best[which],single:probe?probe.damage:best[which],label:probe?.label??'',issue:probe?.error})
    }
    const result=seen.get(key)
    assert.equal(result.score,best[which])
    if(!stages[which]||result.score>stages[which].score)stages[which]=result
    if(result.label)warnings[which==='higher'?'paired':which]=[result.label,result.single??null]
   }
   sensitivity.push(warnings)
  }
  results.push({id:row.id,team:k3,stages,paired,sensitivity:sensitivity.some(x=>Object.keys(x).length)?sensitivity:undefined})
 }
 atomic(dest,JSON.stringify({source:g,engine,version:m.version,key:k,group:b.group,checks,rows:results}))
 console.log(i,b.group,checks,results.length)
 return true
}
let total=0,confirmed=0
for(const [i]of m.blocks.entries()){
 total++;if(audit(i))confirmed++
}
atomic(join(root,'auras.path'),folder)
console.log('coverage',confirmed,total)
if(flags.includes('--complete'))assert.equal(confirmed,total)
