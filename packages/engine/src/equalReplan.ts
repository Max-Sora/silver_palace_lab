import { ENEMY_MAP } from './catalog'
import { searchBattleWindow,inputKey } from './windowSearch'
import { reviewRotation,type ReviewInput } from './rotationReview'
import { describeWindow,type WindowPlan } from './windowMetrics'
import { qualifies } from './migrateWindow'
import type { FormulaConfig, RotationStep, TeamMemberBuild } from './types'
import { trialScore } from './jointStudy'

/** Independent runs with identical seeds/allowances; cross-score both search outputs
 * on both builds. Do not debit equipment with gains from finding a better rotation. */
export function equalReplan(input:ReviewInput,candidate:TeamMemberBuild[],config:FormulaConfig,driver:number,
   budget:number,seed=103,moreStarts:RotationStep[][]=[]){
 const common={enemy:ENEMY_MAP.get(input.enemyId)!,battleTicks:input.rotationSettings.battleWindowTicks!,
   config,driverSlot:driver,startResources:input.rotationSettings.startResources,seed,budget,requireAll:true,
   warmStarts:[input.steps,...moreStarts]}
 const builds=[input.team,candidate]
 const reports=builds.map(team=>searchBattleWindow({...common,team}))
 const starts=new Map<string,RotationStep[][][number]>()
 for(const steps of [...common.warmStarts,...reports.flatMap(r=>r.best?[r.best.steps]:[])])starts.set(inputKey(steps),steps)
 const list=[...starts.values()]
 const runs=builds.map((team,index)=>{
    const search=reports[index]
    let win:WindowPlan|undefined,selected=-1
    const grid=list.map((steps,i)=>{
      const r=reviewRotation({...input,steps,team},config)
      if(!r.summary)return {issue:r.issue}
      const p={steps,score:describeWindow(r.timeline)}
      if(!qualifies(p,driver))return {issue:{message:'不满足四人出场和主控站场条件'}}
      if(!win||p.score.totalDamage>win.score.totalDamage){win=p;selected=i}
      return {score:trialScore(r.timeline)}
    })
    if(search.best&&search.best.score.totalDamage>(win?.score.totalDamage??-1))throw Error('重排与逐事件复核不一致')
    return {selected,grid,calls:search.calls,legal:search.legal,independent:search.best?.score.totalDamage,issue:search.error}
 })
 return {seed,budget,steps:list,runs}
}
