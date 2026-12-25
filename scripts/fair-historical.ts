import '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync} from 'node:fs'
import {join}from 'node:path'
import {createDefaultFormulaConfig,ENEMY_MAP,searchBattleWindow} from '../packages/engine/src'
import {inspectPlan}from '../apps/web/src/storage/teamReview'
const [old,out]=process.argv.slice(2)
const rows=JSON.parse(readFileSync(join(old,'actual.json'),'utf8'))
const config=createDefaultFormulaConfig()
for(const r of rows){
 const {input}=r,driver=input.team.findIndex((x:any)=>x.characterId===(r.tag==='D21'?'1001':'1501'))
 const label={driver,opening:100,source:'680',method:'独立实装',route:'regular' as const,plans:1}
 const score=inspectPlan(input,label,'')
 if(score.row.dps!==r.actual)throw Error('历史复验失败')
 const q={team:input.team,enemy:ENEMY_MAP.get(input.enemyId)!,config,driverSlot:driver,seed:103,budget:64,battleTicks:600,startResources:input.rotationSettings.startResources,requireAll:true}
 const cold=searchBattleWindow(q),warm=searchBattleWindow({...q,warmStarts:[input.steps]})
 if(cold.calls!==64||warm.calls!==64)throw Error('budget')
 const compare=[score.row]
 for(const z of [cold,warm]){
  for(const a of [z.best,z.regular]){
   if(!a)continue
   const v=inspectPlan({...input,steps:a.steps},label,'')
   if(v.row.damage!==a.score.totalDamage)throw Error('score')
   compare.push(v.row)
  }
 }
 const best=compare.sort((a,b)=>b.damage-a.damage)[0]
 const regular=compare.filter(a=>a.damage>=.99*best.damage).sort((a,b)=>a.switches-b.switches||a.steps-b.steps)[0]
 Object.assign(r,{cold:cold.best?.score.dps,warm:warm.best?.score.dps,regular:regular.dps,best:best.dps,paths:[cold.best?.steps,warm.best?.steps,cold.regular?.steps,warm.regular?.steps]})
 console.log(r.tag,r.trio,r.actual,regular.dps,best.dps)
}
writeFileSync(join(out,'actual.json'),JSON.stringify(rows))
