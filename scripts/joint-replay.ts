import {createDefaultFormulaConfig,reviewRotation,withGear,REVELATION_MAP} from '@sp-lab/engine'
import {archiveBooks} from '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync}from'node:fs'
import {join}from'node:path'
const [dir,mode,tag]=process.argv.slice(2)
const samples=JSON.parse(readFileSync(join(dir,'samples.json'),'utf8'))
const config={...createDefaultFormulaConfig(),captureActionDetails:true}
const results:any[]=[]
function probe(s:any,index:number,input=s.p.file.input,name='base'){
 const slot=s.p.file.driver
 const id=s.id
 let err,r
 try{r=reviewRotation(input,config)}catch(e){err=String(e)}
 const events=r?.timeline.events.map((e:any,i:number)=>({i:i+1,id:e.actionId,slot:e.slot,tick:e.startTick,end:e.endTick,reactor:e.reactorAfter,pay:e.reactorPayment,ult:e.ultAfter,resources:e.weaponResourceAfter,buffs:e.activeBuffs?.map((b:any)=>[b.id,b.stackCount]),hits:e.directHits?.map((h:any)=>[h.tick,h.damage]),dmg:e.damage,warnings:e.warnings}))
 const issue=err??r?.issue
 let result={index,id,name,slot,events,issue,summary:r?.summary,duration:r?.timeline.totalTicks,buffs:r?.timeline.buffSpans}
 results.push(result)
 if(index<=6||issue)console.log(index,name,s.p.row.damage,r?.summary?.totalDamage??JSON.stringify(issue))
}
if(mode==='replay'){
 samples.forEach((s:any,index:number)=>{
  const input=s.p.file.input
  probe(s,index)
  if(index===5||index===6)for(const actionId of ['1003_10032011_short_SelfSkill','1003_10032011_SelfSkill','1003_10032010_SelfSkill']){
    probe(s,index,{...input,steps:input.steps.map((st:any)=>st.actionId.startsWith('1003_10032')?{...st,actionId}:st)},actionId)
  }
  if(index===1){
   const slot=s.p.file.driver,m=input.team[slot]
   for(const id of ['72705135','72605095','72805215','72805195']){
    const book=REVELATION_MAP.get(id)
    if(!book)continue
    const patch={revelationId:id,revelationResearch:m.revelationResearch,revelationStudyLevels:m.revelationStudyLevels,...(id==='72605095'?{gearIds:['71705011','71705012','71705013','71705064'],suitId:null,suitPieceCount:0,gearRefinements:m.gearRefinements}:{})}
    const team=withGear(input.team,slot,{patch,kind:'quick',id,label:'test'})
    probe(s,index,{...input,team},id)
    const affix=book.affixId
    book.affixId=0
    try{probe(s,index,{...input,team},id+'-without')}finally{book.affixId=affix}
   }
  }
 })
 writeFileSync(join(dir,tag+'-replays.json'),JSON.stringify(results))
}else{
 const rounds=Number(mode)
 const books=Object.keys(archiveBooks)
 const examples=samples.filter((s:any)=>{try{return reviewRotation(s.p.file.input,config).summary}catch{return false}})
 if(examples.length===0)throw Error('no legal input')
 let valid=0,sum=0,failures=0
 const start=performance.now()
 for(let i=0;i<rounds;i++){
  const {input,driver:slot}=examples[(i+Number(tag))%examples.length].p.file
  const m=input.team[slot]
  const id=books[(i+Number(tag))%books.length]
  const r=reviewRotation({...input,team:withGear(input.team,slot,{patch:{revelationId:id,revelationStudyLevels:m.revelationStudyLevels,revelationResearch:m.revelationResearch},kind:'quick',id,label:'probe'})},createDefaultFormulaConfig())
  if(r.summary){valid++;sum+=r.summary.totalDamage}else failures++
 }
 console.log(JSON.stringify({valid,failures,sum,ms:performance.now()-start,rss:process.resourceUsage().maxRSS}))
}
