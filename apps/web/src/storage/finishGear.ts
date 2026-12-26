import { changes,describeWindow,gearPatch,trialScore,withTeamStudy,
 type ReviewInput,type TeamMemberBuild,type TrialScore,type WindowGearInput } from '@sp-lab/engine'
import type {JointSnapshot} from './rosterBoard'
import {controlReplays} from './gearAttribution'

export function chosenEdits(data:JointSnapshot,step=data.paired.runs[1].selected){
  return data.finish?.byAxis?.[step] ?? data.team.edits
}

/** Complete the shared grid after the two searches. Each column uses precisely
 * its own timestamps and skills. Test restoring every changed motive, every
 * changed note, and both sets at once. There are no additional rotation attempts.
 * The input must be a fresh, private result. Only this local object is revised. */
export function finishGear(q:WindowGearInput,data:JointSnapshot,selected?:TeamMemberBuild[]):JointSnapshot {
  if(data.finish)throw Error('配装已完成同轴复查')
  const driver=q.driverSlot??q.slot
  const joint=data.team,paired=data.paired
  const [stock,trial]=paired.runs
  const oldStock=stock.grid[stock.selected].score!.damage
  const oldJoint=trial.grid[trial.selected].score!.damage
  const base=selected??withTeamStudy(q,joint.edits)
  const finish:NonNullable<JointSnapshot['finish']>={checks:0,valid:0,fixedBefore:joint.score.damage,
    pairedBefore:oldJoint,bestBefore:Math.max(oldStock,oldJoint),byAxis:{},reason:[]}
  const before=joint.edits
  for(const [index,steps] of paired.steps.entries()){
    const initial=trial.grid[index].score
    let best:TrialScore|undefined=initial
    let edits=before,why=''
    const proposal:ReviewInput={...q.input,steps,team:base}
    const controls=controlReplays(q,proposal,(control,team,timeline)=>{
      const state=describeWindow(timeline)
      if(!state.casts.every(Boolean) || state.field[driver]!==Math.max(...state.field))return
      finish.valid++
      if(state.totalDamage<=(best?.damage??-1))return
      best=trialScore(timeline)
      edits={}
      for(const [slot,build] of team.entries()){
        const patch=gearPatch(build)
        if(changes(q.input.team[slot],patch))edits[slot]=patch
      }
      why=control.key
    })
    finish.checks+=controls.length
    finish.reason.push(why)
    if(!best)continue
    if(!initial||best.damage>initial.damage)trial.grid[index]={score:best}
    if(index===0){
      if(best.damage<joint.score.damage)throw Error('同轴复查分数退化')
      joint.score=best
      joint.edits=edits
    }else if(JSON.stringify(edits)!==JSON.stringify(joint.edits)){
      finish.byAxis[index]=edits
    }
  }
  trial.selected=trial.grid.reduce((pos,candidate,index)=>
    (candidate.score?.damage??-1)>(trial.grid[pos].score?.damage??-1)?index:pos,0)
  const actual=trial.grid[trial.selected].score!.damage
  if(actual<Math.max(oldJoint,joint.score.damage))throw Error('联换重排分数退化')
  data.pick=actual>oldStock?1:0
  data.finish=finish
  return data
}
