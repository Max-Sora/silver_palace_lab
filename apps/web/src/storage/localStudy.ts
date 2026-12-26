import { studyMember, combineStudies, withTeamStudy, equalReplan, selectProfile,
 catalystChoice, gearIssue, gearKey, choiceFrom, motivePatches, researchPatches, reviewRotation, withGear, trialScore, obeysLocks, type WindowGearInput,
 type StudyRequest, type Proposal, type JointProfile, type PersonalStudy } from '@sp-lab/engine'
import type {JointSnapshot} from './rosterBoard'
import {finishGear} from './finishGear'
import {reserveChoices} from './gearReserve'
import archive from '../data/jointProfiles.json'
import original from '../data/nativeProfiles.json'
import {archiveBooks} from './legacyEquipment'

export type Part=[number,string,Proposal]
export type Pulse={count:number;slot:number;label:string;memo?:Part[]}
export type LocalOptions=Pick<StudyRequest,'input'|'config'|'slot'|'driverSlot'|'scope'|'box'|'locks'|'sameLevel'|'manual'|'ceiling'|'excludeFive'|'excludeMotive'|'family'> & {
 all:boolean; thorough:boolean; budget:number; seed:number; contract:string
}
export type WireInput={source:LocalOptions;reuse?:Part[]}
/** Apply the complete candidate in one transaction. Validate catalyst ownership,
 * prerequisites, power and uniqueness against the new four-person equipment. */
export function equipCatalysts(q:WindowGearInput,ids:string[][]){
 if(ids.length!==q.input.team.length||ids.some(v=>!Array.isArray(v)))throw Error('催化剂队伍不匹配')
 const c={id:'catalyst',label:'全队催化剂',kind:'catalyst' as const,catalysts:ids,patch:{}}
 const problem=gearIssue(q,c)
 if(problem)throw Error(problem)
 return withGear(q.input.team,q.slot,c)
}
export function checkLocked(q:LocalOptions,team:WindowGearInput['input']['team']){
 for(const b of q.input.team){
   const after=team[b.slot]
   if(!after||!obeysLocks(b,after,q))throw Error('候选与当前锁定条件不一致，请重算')
 }
}
/** Cross retained outfits with matching motives and legal note rolls. A distinct pool, rank
 * pattern or type of equipment is never copied from a different book or a personal box.
 * This adds candidates only to a requested deep search. Public ranking budgets are frozen. */
export function jointNoteCandidates(req:StudyRequest, study:PersonalStudy) {
 const member=req.input.team[req.slot]
 if(req.scope==='owned'||req.locks?.note||req.locks?.motivation||!member.revelationResearch?.some(Boolean))return []
 const weapons=motivePatches(member,req)
 if(!weapons.length)return []
 const seen=new Set<string>()
 const out=[]
 for(const candidate of [study.cross,study.winner,study.complete,study.mixed]){
   if(!candidate?.score)continue
   const anchor=candidate.patch
   const terms=researchPatches(member,anchor.revelationId,64)
   for(const note of terms)for(const weapon of [{motiveId:member.motiveId,motiveRefinement:member.motiveRefinement},...weapons]){
     const patch={...anchor,...weapon,...note}
     const k=gearKey(patch)
     if(seen.has(k)||!obeysLocks(member,{...member,...patch},req))continue
     seen.add(k)
     out.push(choiceFrom(patch))
   }
 }
 return out
}
/** Only profile keys are shared. No scores are transferred from the original actor or team. */
export function runStudy({source:q,reuse=[]}:WireInput,push?:(p:Pulse)=>void):JointSnapshot{
 const driver=q.driverSlot??q.slot
 const queue=[q.slot,...(q.all?q.input.team.map(b=>b.slot).filter(i=>i!==q.slot):[])]
 const members:PersonalStudy[]=[]
 let offset=0
 const batch:Part[]=[]
 const send=(slot:number,count:number,label:string)=>push?.({slot,count:count+offset,label,memo:batch.splice(0)})
 for(const slot of queue){
  const m=q.input.team[slot]
  const preferred=!!archiveBooks[m.revelationId??'']
  const a=selectProfile(m,archive as JointProfile[]),n=selectProfile(m,original as JointProfile[])
  const profile=a&&n?{...(preferred?a:n),byBook:{...a.byBook,...n.byBook},leaders:[...a.leaders,...n.leaders]}:a??n
  const memo=new Map(reuse.filter(r=>r[0]===slot).map(r=>[r[1],r[2]]))
  send(slot,0,'校验原装和占用')
  const req:StudyRequest={...q,slot,manual:q.slot===slot?q.manual:undefined,
    profiles:profile?[profile]:[],depth:q.thorough?'exact':'driver',expanded:q.thorough,
    resume:memo,onResult:(key,r)=>{memo.set(key,r);batch.push([slot,key,r])},
    onProgress:(count,name)=>send(slot,count,name)}
  // Test transfer candidates on this roster, with its own book budget and locks.
  const shared=reserveChoices(req)
  if(shared.length)req.manual=[...(req.manual??[]),...shared]
  let study=studyMember(req)
  if(q.thorough){
    const cross=jointNoteCandidates(req,study)
    if(cross.length){
      // Memoize by the whole patch within this exact request. Replay failures are
      // retained too. Re-rank the union so no prior legal winner can be lost.
      const first=study
      const retain=first.options.map(item=>choiceFrom(item.patch))
      const previous=new Set(memo.keys())
      let additional=0
      const second=studyMember({...req,manual:[...(req.manual??[]),...retain,...cross],
        onResult:(key,r)=>{
          req.onResult?.(key,r)
          if(!previous.has(key))additional++
        },onProgress:()=>send(slot,first.tested+additional,'动机与附记交叉')})
      if(second.winner.score!.damage<first.winner.score!.damage)throw Error('交叉候选未保留原结果')
      study=second
    }
  }
  members.push(study)
  send(slot,study.tested,'核对逐人结果')
  offset+=study.tested
 }
 const team=combineStudies(q,members,driver)
 let chosen=withTeamStudy(q,JSON.parse(JSON.stringify(team.edits)))
 let catalysts:JointSnapshot['catalysts']
 if(q.all&&q.locks?.catalyst===false){
   send(q.slot,team.tests,'按联换后的装备分配全队催化剂')
   const extra={...q,input:{...q.input,team:chosen}}
   const option=catalystChoice(extra)
   catalysts={baseline:team.score.damage}
   const issue=gearIssue(extra,option)
   if(issue)catalysts.reason=issue
   else if(option.catalysts){
     const teamWith=equipCatalysts(extra,option.catalysts)
     const review=reviewRotation({...q.input,team:teamWith},q.config)
     team.tests++
     if(review.summary){
       team.legal++
       if(review.summary.totalDamage>team.score.damage){
         catalysts.ids=option.catalysts
         team.score=trialScore(review.timeline)
         chosen=teamWith
       }else catalysts.reason='本轴没有更高分，保留原分配'
     }else catalysts.reason=review.issue?.message??'原操作不适用，保留原分配'
   }
 }
 checkLocked(q,chosen)
 send(q.slot,team.tests,'同预算重排并交叉重放')
 const paired=equalReplan(q.input,chosen,q.config,driver,q.budget,q.seed)
 const runs=paired.runs
 if(runs.some(r=>r.selected<0||!r.grid[0].score))throw Error('重排需要四人出手且主控站场最长。上榜原装和当前轴已保留。')
 const pick=runs[1].grid[runs[1].selected].score!.damage>runs[0].grid[runs[0].selected].score!.damage?1:0
 send(q.slot,team.tests,'同轴复查动机与附记')
 return finishGear(q,{key:q.contract,team,catalysts,personal:members.map(({options,...x})=>x),paired,pick},chosen)
}
