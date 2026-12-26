/** Conditional motive and note controls on each matched team, without changing inputs
 * or crediting a different rotation to one component. No inventory data. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync,existsSync } from 'node:fs'
import { createDefaultFormulaConfig,reviewRotation,withTeamStudy,type ReviewInput } from '@sp-lab/engine'
import { chosenEdits } from '../apps/web/src/storage/finishGear'
import { controlReplays } from '../apps/web/src/storage/gearAttribution'
import { atomic,read,hash,catalog } from './joint-io'

const [root,live,...flags]=process.argv.slice(2)
const m=read(readFileSync(join(root,'gear.path'),'utf8').trim())
const binding=join(root,'versioning/basis-change.json')
const pin=existsSync(binding)?read(binding):{publish:m.rules,rules:m.rules}
assert.equal(live,pin.publish)
assert.equal(m.catalog,catalog)
assert.equal(m.rules,pin.rules)
const engine=hash(readFileSync(process.argv[1]))
const dest=join(root,'control-scores',engine,m.version,live)
const config=createDefaultFormulaConfig()
let blocks=0
for(const task of m.blocks){
  if(![0,1,2,3,4,5,14,15,16,40,41,42,43,67].includes(task.group))continue
  const a=join(root,'axes',m.axisEngine,task.key+'.gz')
  const g=join(root,'gear',m.gearEngine,task.key+'.gz')
  const file=join(dest,task.key+'.json')
  const digest=hash(hash(readFileSync(a))+hash(readFileSync(g)))
  blocks++
  if(existsSync(file)){
    assert.equal(read(file).digest,digest)
    continue
  }
  const rows=[]
  const source=read(a),alternatives=read(g)
  assert.equal(source.version,m.axisVersion)
  assert.equal(alternatives.version,m.version)
  const planned=new Map<string,any>(alternatives.rows.map((v:any)=>[v.id,v.plans]))
  for(const row of source.rows){
    const plans=planned.get(row.id)
    const {input,driver}=row.plans[0].file as {input:ReviewInput,driver:number}
    if(input.team.some((b,i)=>i!==driver && ['1501','1001'].includes(b.characterId??''))) continue
    const team=input.team.filter(b=>b.slot!==driver).map(b=>b.characterId!).sort().join('/')
    const held=new Map<string,any>()
    const cases=[]
    for(const stage of ['fixed','paired']){
      const choices=row.plans.map((p:any,index:number)=>{
        const joint=plans[index]
        assert.equal(p.file.key,joint.key)
        const side=stage==='fixed'?1:joint.pick
        const run=joint.paired.runs[side]
        const axis=stage==='fixed'?0:run.selected
        return {p,index,joint,side,axis,damage:run.grid[axis].score.damage}
      })
      const {p,index,joint,side,axis,damage}=choices.sort((a:any,b:any)=>b.damage-a.damage||a.index-b.index)[0]
      const key=[index,side,axis].join('/')
      if(!held.has(key)){
        const original:ReviewInput=p.file.input
        const request={input:original,slot:driver,config,scope:'theory' as const}
        const selected=side?withTeamStudy(request,chosenEdits(joint,axis)):original.team
        const winner={...original,team:selected,steps:joint.paired.steps[axis]}
        assert.equal(winner.totalSeconds,60)
        assert.equal(winner.enemyId,'standard_boss_80')
        const r=reviewRotation(winner,config)
        assert.equal(r.summary?.totalDamage,damage,r.issue?.message)
        const controls=controlReplays(request,winner)
        if(m.primary)for(const c of controls)if(c.damage!==undefined)assert(c.damage<=damage,'restoration improves '+row.id+' '+c.key)
        const edits=controls.length?selected.map((b,i)=>({
          who:b.characterId,
          motive:[original.team[i].motiveId,b.motiveId],
          notes:[original.team[i].revelationResearch,b.revelationResearch]
        })):[]
        held.set(key,{index,side,axis,damage,controls,edits})
      }
      cases.push({stage,...held.get(key)})
    }
    rows.push({id:row.id,driver:input.team[driver].characterId,team,cases})
  }
  atomic(file,JSON.stringify({engine,live,digest,group:task.group,opening:task.opening,rows}))
  if(blocks%10===0)console.log('conditional controls',blocks,'of 476')
  if(flags.includes('--one'))break
}
if(!flags.includes('--one')){
  assert.equal(blocks,476)
  atomic(join(root,'control-scores.path'),dest)
  console.log('checked',blocks)
}
