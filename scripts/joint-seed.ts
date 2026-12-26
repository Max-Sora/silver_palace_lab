import {archiveBooks} from '../apps/web/src/storage/legacyEquipment'
import {createDefaultFormulaConfig,reviewRotation,searchBattleWindow,ENEMY_MAP}from '@sp-lab/engine'
import {migrateWindow,qualifies} from '../packages/engine/src/migrateWindow'
import {readFileSync,writeFileSync} from 'node:fs'
const dir=process.argv[2],a=JSON.parse(readFileSync(dir+'/samples.json','utf8'))
const c=createDefaultFormulaConfig()
console.log('books',Object.keys(archiveBooks).length)
for(const [i,s] of a.entries()){
 const {input,driver:d}=s.p.file
 const r=migrateWindow(input,c,d,56)
 const ok=r.plan&&qualifies(r.plan,d)
 console.log(i,input.team[d].characterId,r.calls,ok?'OK':'FAIL',s.p.row.damage,r.plan?.score.totalDamage,r.plan?.steps.length,r.plan?.score.overlap)
 s.edits=r.edits
 if(!ok||i>=7){
   const z=searchBattleWindow({budget:140,seed:103,requireAll:true,team:input.team,enemy:ENEMY_MAP.get(input.enemyId)!,config:c,battleTicks:600,startResources:input.rotationSettings.startResources,driverSlot:d,warmStarts:ok?[r.plan!.steps]:[]})
   if(z.best){input.steps=z.best.steps;s.valid=reviewRotation(input,c).summary?.totalDamage}
 }else {input.steps=r.plan!.steps;s.valid=reviewRotation(input,c).summary?.totalDamage}
 if(!s.valid)throw Error('seed failed '+i)
}
writeFileSync(dir+'/basis.json',JSON.stringify(a))
