import { reviewRotation, withTeamStudy, type Patch, type ReviewInput, type TeamMemberBuild, type WindowGearInput, type TimelineResult } from '@sp-lab/engine'

export interface ControlReplay {
  key: 'motive' | 'notes' | 'both'
  title: string
  slots: number[]
  damage?: number
  blocked?: string
}
function noteKey(build: TeamMemberBuild) {
  return JSON.stringify(Array.from({length:4}, (_,i) => {
    const t = build.revelationResearch?.[i]
    return t ? [t.id,t.level] : null
  }))
}

/** Local conditional differences, not independent or additive contributions.
 * Only restore the selected part. Keep every other winner field, actuator and timestamp.
 * Re-run allocation on the complete lineup before evaluating an owned-inventory counterfactual. */
export function controlReplays(request: WindowGearInput, winner: ReviewInput,
  observe?: (control: ControlReplay, team: TeamMemberBuild[], timeline: TimelineResult)=>void): ControlReplay[] {
  const stock=request.input.team
  const motives:number[]=[], notes:number[]=[]
  winner.team.forEach((b,i)=>{
    const old=stock[i]
    if(!old || b.characterId!==old.characterId || b.slot!==i || old.slot!==i) throw Error('队员或槽位已变化')
    if(b.motiveId!==old.motiveId || b.motiveRefinement!==old.motiveRefinement) motives.push(i)
    if(noteKey(b)!==noteKey(old)) notes.push(i)
  })
  const controls:ControlReplay[]=[]
  if(motives.length) controls.push({key:'motive',title:'只换回原动机',slots:motives})
  if(notes.length) controls.push({key:'notes',title:'只换回原附记',slots:notes})
  if(motives.length && notes.length) controls.push({key:'both',title:'动机和附记都换回',slots:[...new Set([...motives,...notes])]})
  for(const c of controls) {
    let accepted: {team:TeamMemberBuild[], timeline:TimelineResult}|undefined
    try {
      const edits:Record<number,Patch>={}
      for(const slot of c.slots) {
        const old=stock[slot]
        edits[slot]={
          ...(c.key!=='notes' && motives.includes(slot) ? {motiveId:old.motiveId, motiveRefinement:old.motiveRefinement} : {}),
          ...(c.key!=='motive' && notes.includes(slot) ? {revelationResearch:old.revelationResearch} : {})
        }
      }
      const team=withTeamStudy({...request,input:winner},edits)
      const result=reviewRotation({...winner,team},request.config,{compactHud:true})
      if(result.summary) {
        c.damage=result.summary.totalDamage
        accepted={team,timeline:result.timeline}
      }
      else c.blocked=(result.issue?.step?'第 '+result.issue.step+' 步 · ':'')+(result.issue?.message??'无法沿用当前轴')
    }catch(error) {
      c.blocked=error instanceof Error?error.message:'装备不满足约束'
    }
    if(accepted && observe) observe(c,accepted.team,accepted.timeline)
  }
  return controls
}
