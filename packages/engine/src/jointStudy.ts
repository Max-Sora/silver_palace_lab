import { gearIssue, inventoryIssue, withGear, type GearChoice, type WindowGearInput } from './windowLoadouts'
import { reviewRotation, type ReviewInput } from './rotationReview'
import { availableOutfits,bookPart,candidateBooks,choiceFrom,gearKey,gearPatch,
  motivePatches,obeysLocks,outfitPart,outfitsForBook,researchPatches,selectProfile,
  type JointOptions,type Patch } from './jointCandidates'
import type {TeamMemberBuild,TimelineResult}from'./types'
import { MOTIVE_MAP, SUIT_MAP } from './catalog'

export interface TrialScore {damage:number;direct:number;resonance:number;count:number;own:number[]}
export type Proposal={patch:Patch;score?:TrialScore;failure?:{message:string;step?:number};route:string}
export type PersonalStudy={
  slot:number;tested:number;legal:number;blocked:number;cached:number
  reasons:Record<string,number>;winner:Proposal;simple?:Proposal;cross:Proposal;a:Proposal;b:Proposal
  complete?:Proposal;mixed?:Proposal;motivation?:Proposal;note?:Proposal
  options:Proposal[]
}
export interface StudyRequest extends WindowGearInput,JointOptions{
  depth?:'driver'|'ally'|'exact'|'reference'
  onProgress?:(count:number,phase:string)=>void
  /** Optional per-request memo, bound to the exact input, rules and option set by the worker. */
  resume?:Map<string,Proposal>
  onResult?:(key:string,value:Proposal)=>void
}
export function trialScore(t:TimelineResult):TrialScore{
 return {damage:t.totalDamage,direct:t.directDamage,resonance:t.resonanceDamage,
   count:t.resonanceCount,own:[0,1,2,3].map(i=>t.slotDamage[i]??0)}
}
const points=(p:Proposal|undefined)=>p?.score?.damage??-1
const compare=(a:Proposal,b:Proposal)=>points(b)-points(a)
const parts=(b:Patch)=>b.gearIds?.join(',')??String(b.suitId)
const notes=(b:Patch)=>JSON.stringify(b.revelationResearch??[])
export function changes(m:TeamMemberBuild,t:Patch){
 const b={...m,...t}
 return Number(m.motiveId!==b.motiveId||m.motiveRefinement!==b.motiveRefinement)+
   Number(parts(m)!==parts(b)||JSON.stringify(m.gearRefinements)!==JSON.stringify(b.gearRefinements))+
   Number(m.revelationId!==b.revelationId||JSON.stringify(m.revelationStudyLevels)!==JSON.stringify(b.revelationStudyLevels))+
   Number(notes(m)!==notes(b))
}

/** Score actual team damage. Never prune on personal ATK / sheet DPS. This is deliberately
 * bounded: a per-book front from offline enumeration, then reverse and cross passes.
 * All failures are distinct from a score of zero. */
export function studyMember(q:StudyRequest):PersonalStudy{
 const {slot,input,config}=q,m=input.team[slot],depth=q.depth??'driver'
 const profile=selectProfile(m,q.profiles)
 const cache=new Map<string,Proposal>(),reasons:Record<string,number>={}
 let tested=0,legal=0,blocked=0,cached=0
 function run(delta:Patch,route:string){
  const next={...m,...delta},key=gearKey(next)
  const prior=cache.get(key)
  if(prior){cached++;return prior}
  const memo=q.resume?.get(key)
  if(memo&&gearKey(memo.patch)===key){
    cache.set(key,memo);cached++;tested++
    if(memo.score)legal++
    if(memo.failure)reasons[memo.failure.message]=(reasons[memo.failure.message]??0)+1
    return memo
  }
  const patch=gearPatch(next),p:Proposal={patch,route}
  cache.set(key,p)
  const c:GearChoice={id:'trial',label:route,kind:'quick',patch}
  const issue=!obeysLocks(m,next,q)?'已锁定或不同等级':gearIssue(q,c)
  if(issue){p.failure={message:issue};blocked++}
  else{
    tested++
    const team=withGear(input.team,slot,c)
    const r=reviewRotation({...input,team},config,{compactHud:true})
    if(r.issue)p.failure=r.issue
    else{legal++;p.score=trialScore(r.timeline)}
    q.onResult?.(key,p)
    if(tested===1||tested%12===0)q.onProgress?.(tested,route)
  }
  if(p.failure)reasons[p.failure.message]=(reasons[p.failure.message]??0)+1
  return p
 }
 const base=run({},'原装')
 if(!base.score)throw Error(base.failure?.message??'原装未通过')
 const ranked=()=>[...cache.values()].filter(x=>x.score).sort(compare)
 const sets=availableOutfits(q,q)
 const reference=depth==='reference'
 const books=candidateBooks(q,q).filter(b=>!reference||!profile||b.revelationId===m.revelationId||profile.leaders.slice(0,3).includes(b.revelationId!))
 const extended=depth==='driver'||depth==='exact'
 const sameBook=bookPart(m)
 const changeMotives=q.scope==='owned'&&!q.locks?.motivation?
   (q.box?.motives??[]).filter(c=>!q.excludeFive||(MOTIVE_MAP.get(c.motiveId)?.rarity??5)<5)
   .filter(c=>MOTIVE_MAP.get(c.motiveId)?.profession===MOTIVE_MAP.get(m.motiveId??'')?.profession||!m.motiveId)
   .map(c=>({motiveId:c.motiveId,motiveRefinement:c.refinement})):motivePatches(m,q)
 const fixedNotes=q.locks?.note||q.scope==='owned'
 function notesForBuild(book:Patch){
  const choices=researchPatches(m,book.revelationId)
  if(!reference||choices.length<=5)return choices
  // A research stratum keeps a small, diverse front of equal-rank notes. All proposals
  // still come from that version's positive-weight pool. Test distinct skill, energy
  // and offensive profiles even if the opening stats look weaker.
  const wanted=['allSkillLevels','ultChargeEff','skillLevel','ultimateLevel','chainLevel']
  const best=new Set<Patch>()
  for(const id of wanted){
   const options=choices.filter(o=>o.revelationResearch?.some(n=>n?.id===id))
   const offensive=(o:Patch)=>o.revelationResearch?.filter(n=>n&&['critRate','critDmg','atkPct','ampRate','ampMult','flatAtk','allSkillLevels'].includes(n.id)).length??0
   const pick=options.sort((a,b)=>offensive(b)-offensive(a)).find(n=>!best.has(n))
   if(pick)best.add(pick)
  }
  for(const n of choices)if(best.size<5)best.add(n)
  return [...best]
 }
 const mixedKeys=new Set(profile?.byBook[m.revelationId??'']?.mixed)
 if(!reference)for(const g of sets){
   if(!g.patch.suitId&&depth!=='exact'&&!mixedKeys.has(g.key)&&q.scope!=='owned')continue
   run(g.patch,g.patch.suitId?'完整四件':'原书混搭')
 }
 for(const c of q.manual??[])if(!c.blocked&&!c.catalysts&&!gearIssue(q,c))run(c.patch,'指定候选')
 for(const book of books){
   // A role profile can never eliminate a book. Test the current outfit as well
   // as the per-book representatives for the driver, across every legal book.
   if(extended||!profile||q.locks?.gear?.every(Boolean))run(book,'仅换启示')
   // Native research rows use both fronts of the three joint calibration leaders
   // plus the current book. They never compete against the archive ranking.
   const combos=reference?outfitsForBook(q,q,sets,book,'driver').slice(0,2):outfitsForBook(q,q,sets,book,depth)
   if(!combos.length)run(book,'仅换启示')
   for(const set of combos)run({...set,...book},'行装与启示')
 }
 const primary=ranked(),front=primary[0]
 const full=(p:Proposal)=>p.patch.suitPieceCount===4&&!!p.patch.suitId
 const crossOnly=(p:Proposal)=>p.patch.motiveId===m.motiveId&&(reference||notes(p.patch)===notes(m))
 if(extended&&depth!=='exact'){
   // Reverse search with a complete and a mixed set. A winning item is not
   // required to come from a high-ranking complete suit.
   const leaders=[primary.find(full),primary.find(p=>!full(p))]
   for(const leader of leaders)if(leader){
     for(const b of books)run({...outfitPart(leader.patch),...b},'反查启示')
   }
   for(const g of sets)if(g.patch.suitId)run({...g.patch,...bookPart(front.patch)},'反查套装')
 }
 const dress=ranked().filter(crossOnly)
 const cross=dress[0]??front
 const a=run({...outfitPart(cross.patch),...sameBook},'仅行装')
 const b=run(bookPart(cross.patch),notes(cross.patch)===notes(m)?'仅启示':'启示与合法附记')
 const complete=dress.find(full),mixed=dress.find(p=>!full(p))
 const paths=[cross,...(extended?[base]:[])]
 if(q.expanded){
   for(const v of [complete,mixed,...dress.filter(p=>profile?.leaders.includes(p.patch.revelationId!)).slice(0,4)])if(v)paths.push(v)
 }
 // Keep all eligible motives, including team utility and low personal damage.
 for(const anchor of new Set(paths)){
   for(const mot of changeMotives)run({...anchor.patch,...mot},'动机联换')
   if(!fixedNotes)for(const n of notesForBuild(anchor.patch))run({...anchor.patch,...n},'附记联换')
 }
 const withWeapon=ranked()
 const motivation=withWeapon.find(v=>v.patch.motiveId!==m.motiveId)
 const note=withWeapon.find(v=>notes(v.patch)!==notes(m))
 // Retain a non-winning branch so a pair of individually negative changes can win.
 const roots=[withWeapon[0],...(extended?[motivation,withWeapon.find(v=>full(v)!==full(cross))]:[])]
 if(!fixedNotes)for(const v of new Set(roots))if(v)for(const n of notesForBuild(v.patch))run({...v.patch,...n},'动机与附记')
 if(extended&&note)for(const mot of changeMotives)run({...note.patch,...mot},'附记与动机')
 const final=ranked()
 const simple=final.find(p=>changes(m,p.patch)===1&&points(p)>points(base))
 const helpful=new Set([...SUIT_MAP.values()].filter(s=>/友|全队|队伍|其他角色|治疗|护盾|准备效率|减抗|降低/.test(s.effectText)).map(s=>s.id))
 const assist=final.filter(v=>helpful.has(v.patch.suitId??'')||/队友|全队|队伍|其他角色/.test(MOTIVE_MAP.get(v.patch.motiveId??'')?.refinements[0]?.desc??''))
 const distinct=(rows:Proposal[],key:(c:Patch)=>string,n:number)=>{
   const keys=new Set<string>(),result:Proposal[]=[]
   for(const p of rows)if(!keys.has(key(p.patch))){keys.add(key(p.patch));result.push(p);if(result.length>=n)break}
   return result
 }
 const options=[...new Set([final[0],cross,...(reference?[motivation,note]:[complete,mixed,motivation,note,simple]),...distinct(assist,c=>String(c.suitId),reference?1:3),
    ...distinct(final,c=>String(c.revelationId),reference?1:3)])].filter((p):p is Proposal=>!!p)
 return {slot,tested,legal,blocked,cached,reasons,winner:final[0],simple,cross,a,b,complete,mixed,motivation,note,options}
}
export interface JointTeam {
  edits:Partial<Record<number,Patch>>;score:TrialScore;tests:number;legal:number;rejected:number
}
export function withTeamStudy(q:WindowGearInput,edits:JointTeam['edits']){
 let team=q.input.team
 for(const [index,patch]of Object.entries(edits)){
   if(!patch)continue
   const slot=Number(index),c=choiceFrom(patch)
   const issue=gearIssue({...q,input:{...q.input,team},slot,scope:q.scope==='owned'?'owned':q.scope},c)
   if(issue&&q.scope!=='owned')throw Error(issue)
   if(q.scope==='owned'&&Object.keys(patch).some(k=>!Object.keys(gearPatch(team[slot])).includes(k)))throw Error('不能跨角色更换养成项')
   team=withGear(team,slot,c)
 }
 if(q.scope==='owned'){
    const problem=q.box?inventoryIssue(team,q.box):'缺少仓库'
    if(problem)throw Error(problem)
 }
 return team
}
export function combineStudies(q:WindowGearInput,studies:PersonalStudy[],driver:number):JointTeam{
 const base=reviewRotation(q.input,q.config,{compactHud:true})
 if(!base.summary)throw Error(base.issue?.message)
 let best:JointTeam={edits:{},score:trialScore(base.timeline),tests:0,legal:0,rejected:0}
 let tests=0,legal=0,rejected=0
 const seen=new Set<string>()
 function consider(parts:JointTeam['edits']){
   const edits:JointTeam['edits']={}
   for(const [i,b]of Object.entries(parts))if(b&&changes(q.input.team[+i],b))edits[+i]=b
   const key=Object.entries(edits).map(([i,b])=>i+gearKey(b!)).join(';')
   if(!key||seen.has(key))return
   seen.add(key)
   let team:TeamMemberBuild[]
   try{team=withTeamStudy(q,edits)}catch{rejected++;return}
   const result=reviewRotation({...q.input,team},q.config,{compactHud:true})
   tests++
   if(!result.summary)return
   legal++
   if(result.summary.totalDamage>best.score.damage)best={...best,edits,score:trialScore(result.timeline)}
 }
 const all=Object.fromEntries(studies.map(s=>[s.slot,s.winner.patch]))
 consider(all)
 for(const s of studies){
   consider({[s.slot]:s.winner.patch})
   consider({...all,[s.slot]:undefined})
 }
 // Pool two starts. Try coordinated changes even when self-only damage falls.
 const order=[...studies].sort((a,b)=>Number(b.slot===driver)-Number(a.slot===driver))
 for(const s of order){
   const before=best.edits
   for(const alt of s.options)consider({...before,[s.slot]:alt.patch})
 }
 for(const s of order.slice(1))consider({...best.edits,[s.slot]:undefined})
 return {...best,tests,legal,rejected}
}
