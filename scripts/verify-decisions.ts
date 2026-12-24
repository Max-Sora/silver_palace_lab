import '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createDefaultFormulaConfig,ACTION_MAP,reviewRotation,rankWindowGear,gearChoices,withGear,optimizeWindowGear,REVELATION_MAP,evaluateGear,investmentTracks,CHARACTER_MAP,MOTIVE_MAP,shortlistGear} from '../packages/engine/src'
const [dir,root,...cases]=process.argv.slice(2),config=createDefaultFormulaConfig()
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'))
const data=read(join(root,'index.json')).entries
for(const tag of cases){
 const ex=tag==='example'
 const e=data.find((x:any)=>x.id.startsWith('restore/')&&x.id.includes('/'+tag+'/')&&x.variant==='原装重排')
 if(!e&&!ex){console.log('missing',tag);continue}
 const input=read(ex?join(dir,'example.json'):join(root,'team',e.row.key+'.json'))
 const driverSlot=ex?1:e.row.driver,slot=tag==='D21-0'?(driverSlot+1)%4:driverSlot
 const q={input:ex?input:input.input,config,scope:'theory' as const,driverSlot,slot}
 const m=q.input.team[slot],out:any={tag,slot,team:q.input.team.map((x:any)=>[CHARACTER_MAP.get(x.characterId)?.name,x.constellation,MOTIVE_MAP.get(x.motiveId)?.name,x.motiveRefinement]),steps:q.input.steps.length,ref:e?.id}
 const dump=()=>writeFileSync(join(dir,'study-'+tag+'.json'),JSON.stringify(out))
 out.growth=investmentTracks(m).map(t=>[t.id,t.options.map(c=>{const f=evaluateGear(q,c);return[c.label,f.score?.dps,f.score?.damageBySlot[slot],f.score?.resonanceDamage,f.score?.firstUltimate[slot],f.score?.ultimates,f.problem]})])
 const rank=rankWindowGear(q),pool=gearChoices(q,rank),short=shortlistGear(q,pool)
 out.counts=Object.fromEntries(['motive','book','suit','mixed','note'].map(k=>[k,[pool.filter(c=>c.kind===k).length,pool.filter(c=>c.kind===k&&!c.blocked).length,short.filter(c=>c.kind===k).length]]))
 const ids=ex?['72705135','72805195','72605095','72805235']:(tag.startsWith('C')||tag==='P6R1')?['72805175','72605095','72805205']:[]
 const choices:any[]=[]
 for(const id of ids){
  if(id===m.revelationId)continue
  choices.push({kind:'book',id:'book-'+id,label:REVELATION_MAP.get(id)!.name,patch:{revelationId:id,revelationStudyLevels:m.revelationStudyLevels,revelationResearch:m.revelationResearch}})
 }
 if(tag.startsWith('D')||ex)choices.push(...pool.filter(c=>['motive-12051001','motive-12051002'].includes(c.id)))
 out.books=[];dump()
 if(choices.length){
 const sim=optimizeWindowGear({...q,budget:16,rounds:1,choices},rank)
 for(const x of sim.rows){
  const team=withGear(q.input.team,slot,x.choice),book=REVELATION_MAP.get(team[slot].revelationId!)!
  const record:any={label:x.choice.kind==='current'?book.name+' · '+MOTIVE_MAP.get(m.motiveId)?.name:x.choice.label,id:book.id,study:team[slot].revelationStudyLevels,notes:team[slot].revelationResearch,fixed:x.fixed.score?.dps,reason:x.fixed.problem,planned:x.planned.score?.dps,calls:x.calls,inShort:short.some(c=>c.id===x.choice.id)}
  out.books.push(record)
  record.cross=sim.rows.map(other=>{
    if(!other.planned.steps)return null
    const r=reviewRotation({...q.input,team,steps:other.planned.steps},config)
    return {axis:other.choice.label,score:r.summary?.dps,issue:r.issue?.message}
  })
  if(!x.planned.steps||x.choice.kind==='motive')continue
  const z={...q,input:{...q.input,team,steps:x.planned.steps}}
  const rank2=rankWindowGear(z),notes=gearChoices(z,rank2).filter(c=>c.kind==='note'&&!c.blocked).sort((a,b)=>(b.quickDps??0)-(a.quickDps??0))
  const opts=notes.filter((n,i)=>notes.findIndex(a=>n.label.slice(0,4)===a.label.slice(0,4))===i)
  const ns=optimizeWindowGear({...z,choices:opts,budget:16,rounds:1},rank2)
  record.withNotes=[ns.baseline.planned.score?.dps,ns.best.choice.label,ns.best.planned.score?.dps,notes.length,opts.length,ns.best.choice.patch]
  if(book.id==='72805195'){
   const t=reviewRotation(z.input,config).timeline
   const saved=REVELATION_MAP.get(book.id)!
   let off
   try{
    REVELATION_MAP.set(book.id,{...saved,affixId:0})
    off=reviewRotation(z.input,config)
   }finally{REVELATION_MAP.set(book.id,saved)}
   if(off.issue)throw Error(off.issue.message)
   let casts=0
   out.packets=t.events.flatMap((e,i)=>{
    if(e.slot!==slot)return []
    if(e.skillType==='SelfSkill'&&ACTION_MAP.get(e.actionId)?.isComboStarter)casts++
    const hits=off.timeline.events[i]?.directHits
    return (e.directHits??[]).map((h,j)=>{
      const d=hits?.[j];if(!d||d.tick!==h.tick)throw Error('对照包不齐')
      return [i+1,e.actionName,casts,h.tick,h.damage,d.damage,h.damage-d.damage]
    })
   })
   out.events=t.events.filter(e=>e.slot===slot).map(e=>[e.startTick,e.actionName,e.skillType,e.damage,e.directHits?.map(d=>[d.tick,d.damage])])
   out.spans=t.buffSpans.filter(s=>/黑猫咪|红面具|莫戈街|red_mask|black_cat|mogo/.test(JSON.stringify(s)))
  }
 }
 out.excluded=sim.excluded;dump()
 }
 console.log(tag,out.team,out.counts,out.books.map((r:any)=>[r.label,r.fixed,r.planned,r.withNotes?.slice(0,3)]))
}
