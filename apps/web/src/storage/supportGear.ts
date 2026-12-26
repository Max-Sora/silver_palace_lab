import {chosenEdits} from './finishGear'
import {createDefaultFormulaConfig,describeWindow,withTeamStudy}from '@sp-lab/engine'
import {inspectPlan,keyMaterial}from './teamReview'
import {shaText}from './presetCatalog'
import {loadBoardPlan,type Board,type Division,type Result}from './rosterBoard'
import {stages}from './pairedTeams'
import type {RankMode}from './teamRank'

export function supportObservation(r:Result,advanced:boolean,mode:RankMode){
 const a=advanced?r.advanced:r.regular
 if(!a)return
 const d=mode==='paired'?a[9]:mode==='fixed'?a[8]:a[0]
 const own=mode==='paired'?a[11]:mode==='fixed'?a[10]:a[6]
 if(d==null||own==null)return
 return {r,team:d/60,own:own/60}
}
/** Read the stock input first, then rebuild the selected study and validate it
 * against both the team total and the locked carry's contribution. */
export async function loadSupportPlan(board:Board,g:Division,r:Result,advanced:boolean,mode:RankMode,signal:AbortSignal){
 const base=await loadBoardPlan(board,g,r,advanced,signal)
 if(mode==='stock')return base
 const entry=supportObservation(r,advanced,mode)
 const joint=base.joint
 if(!entry||!joint)throw Error('该档缺少完整配装结果，请切回上榜原装')
 const original=base.check.input,driver=base.preset.row.driver
 const useNew=mode==='fixed'||joint.pick===1
 const team=useNew?withTeamStudy({input:original,slot:driver,scope:'theory',config:createDefaultFormulaConfig()},mode==='paired'?chosenEdits(joint):joint.team.edits):original.team
 const chosen=joint.paired.runs[joint.pick].selected
 const input={...original,team,steps:mode==='paired'?joint.paired.steps[chosen]:original.steps}
 const key=await shaText(new TextEncoder().encode(keyMaterial(board.rules,driver,input)))
 const checked=inspectPlan(input,{driver,opening:g.opening,route:advanced?'advanced':'regular',method:stages[mode],source:'辅助榜',plans:1},key)
 const actual=describeWindow(checked.timeline)
 if(actual.totalDamage/60!==entry.team||actual.damageBySlot[driver]/60!==entry.own)throw Error('重放伤害与对应辅助榜摘要不一致')
 const route=actual.overlap>0?'advanced' as const:'regular' as const
 const row={...checked.row,route}
 return {...base,preset:{...base.preset,id:base.preset.id+'/'+mode,row,form:route},check:{...checked,input,row}}
}
