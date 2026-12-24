import { archiveBooks } from '../apps/web/src/storage/legacyEquipment'
import { canonical,inspectPlan,keyMaterial } from '../apps/web/src/storage/teamReview'
import { createDefaultFormulaConfig,computeTeamStats,describeWindow,ENEMY_MAP,reviewRotation,searchBattleWindow,rankWindowGear,gearChoices,withGear,optimizeWindowGear,REVELATION_MAP } from '../packages/engine/src'
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync}from 'node:fs'
import {createHash} from 'node:crypto'
import {join}from 'node:path'
const [root,src,local,start,inc]=process.argv.slice(2)
const read=(d:string,n:string)=>JSON.parse(readFileSync(join(d,n+'.json'),'utf8'))
const hash=(t:string)=>createHash('sha256').update(t).digest('hex')
const dest=join(root,'copies')
for(const folder of ['team','original','jobs'])mkdirSync(join(dest,folder),{recursive:true})
const write=(k:string,data:any)=>{
 const file=join(dest,k+'.json'),tmp=file+'.'+start+'.tmp'
 writeFileSync(tmp,JSON.stringify(data));renameSync(tmp,file)
}
const original=read(local,'index'),idx=read(src,'index'),cfg=createDefaultFormulaConfig()
const visible=new Map(idx.entries.map((e:any)=>[e.id,e]))
const groups=new Map<string,any[]>()
for(const e of original.entries){
 if(!visible.has(e.id)||!e.archive)continue
 const v=groups.get(e.archive)??[];v.push(visible.get(e.id));groups.set(e.archive,v)
}
const audits=[]
for(const [n,[archive,items]] of [...groups].entries()){
 if(n%+inc!==+start||existsSync(join(dest,'jobs',archive+'.json')))continue
 const old=read(local,'original/'+archive)
 if(!['5301','5201','旧档'].includes(old.source)||old.team.some((x:any)=>x.instances.length||Object.keys(x.panel).length||!archiveBooks[String(x.book)]))throw Error('非公开档')
 const e=items[0],driver=e.row.driver,raw=read(src,'team/'+e.row.key).input
 const team=raw.team.map((m:any)=>{
  const a=old.team.find((z:any)=>String(z.id)===m.characterId)
  if(!a||String(a.parts)!==String(m.gearIds)||String(a.weapon)!==m.motiveId||archiveBooks[String(a.book)].base!==m.revelationId||m.catalystIds.length)throw Error('原装不符 '+e.id)
  return {...m,revelationId:String(a.book),revelationStudyLevels:a.study}
 })
 const safe={source:old.source,actions:old.actions,dps:old.dps,reason:'V5 历史规则 · 仅供对照。'+old.reason,team:old.team.map(({id,parts,refine,book,study,notes,weapon,rank,skills,psyche,level,weaponLevel,nodes}:any)=>({id,parts,refine,book,study,notes,weapon,rank,skills,psyche,level,weaponLevel,nodes})),first:old.first}
 const link=hash(JSON.stringify(safe));write('original/'+link,safe)
 const result:any={ref:e.ref,old:old.dps,original:link,previous:items.map(x=>x.id),entries:[],problems:[],stats:[],history:e.row.dps}
 const emit=(input:any,id:string,method:string,form:string,plans=1)=>{
  try{
   const key=hash(keyMaterial(idx.rules,driver,input))
   const {row,summary,timeline}=inspectPlan(input,{driver,opening:e.row.opening,route:form==='advanced'?'advanced':'regular',source:'历史实装',method,plans},key)
   const d=describeWindow(timeline)
   const title=e.title
   const card={...e,row,form,archive:link,title,id:'restore/'+e.id+'/'+id,ref:'restore/'+e.ref,note:'历史装备与研读 · V6 规则重放。原版分数只适用于旧版。',variant:method}
   write('team/'+key,{input,key,rules:idx.rules,summary,driver})
   result.entries.push(card)
   result.stats.push({method,dps:d.dps,damage:d.totalDamage,slots:d.damageBySlot,ult:d.ultimates,direct:d.directDamage,resonance:d.resonanceDamage,first:d.firstUltimate,field:d.field})
   return card
  }catch(err){result.problems.push([method,String(err)])}
 }
 const repaired=items.find(x=>x.form!=='search')
 const input={...raw,team}
 if(repaired)emit(input,'repair','原装修复轴',repaired.form)
 const enemy=ENEMY_MAP.get(input.enemyId)!
 const q={team,enemy,config:cfg,driverSlot:driver,battleTicks:600,budget:24,seed:103,requireAll:true,startResources:input.rotationSettings.startResources}
 const blind=searchBattleWindow(q)
 const warm=repaired?searchBattleWindow({...q,warmStarts:[input.steps]}):null
 result.search={sent:!!warm,rejected:warm?.rejectedSeeds,budget:q.budget,warm:warm?.best?.score.dps,blind:blind.best?.score.dps,calls:[warm?.calls,blind.calls]}
 const options=items.map(i=>read(src,'team/'+i.row.key).input.steps).concat([warm?.best?.steps,blind.best?.steps]).filter(Boolean)
 const best=options.map(steps=>({steps,v:reviewRotation({...input,steps},cfg).summary?.totalDamage??-1})).sort((a,b)=>b.v-a.v)[0]
 if(best.v>0)emit({...input,steps:best.steps},'planned','原装重排','search',options.length)
 result.search.kept=best.steps===warm?.best?.steps
 const map=computeTeamStats(team,enemy).members
 result.panel=team.map((m:any)=>map.get(m.slot)?.displayPanel)
 if(result.entries.length && (e.title.includes('综合首选')||!n||e.title.includes('常规原榜首'))){
  try{
   const q={input:{...input,steps:best.steps},slot:driver,driverSlot:driver,config:cfg,scope:'theory' as const}
   const rank=rankWindowGear(q),choices=gearChoices(q,rank)
   result.research=choices.filter(c=>!c.blocked).map(c=>[c.kind,c.label,c.quickDps,c.id])
   const chosen=['motive','suit','mixed','book','note','quick'].map(k=>choices.find(c=>c.kind===k&&!c.blocked)).filter(Boolean)
   const joint=optimizeWindowGear({...q,choices:chosen as any,budget:8,rounds:1},rank)
   result.joint=joint.rows.map(r=>[r.choice.label,r.fixed.score?.dps,r.planned.score?.dps,r.calls])
   const winner=joint.best
   if(winner.planned.steps)emit({...input,team:withGear(team,driver,winner.choice),steps:winner.planned.steps},'joint','V6 联合优化','search',joint.rows.length)
  }catch(err){result.problems.push(['joint',String(err)])}
 }
 write('jobs/'+archive,result)
 if(n%50===+start)console.log(n,result.entries.length,result.problems)
}
