import '../apps/web/src/storage/legacyEquipment'
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {gunzipSync,gzipSync} from 'node:zlib'
import {alignCoaxialSwitches,createDefaultFormulaConfig,ENEMY_MAP,reviewRotation,searchBattleWindow,describeWindow,type RotationStep} from '../packages/engine/src'
import {inspectPlan} from '../apps/web/src/storage/teamReview'

const [old,build,out,tag,max='34']=process.argv.slice(2)
const read=(p:string)=>JSON.parse((p.endsWith('.gz')||p.endsWith('.bin')?gunzipSync(readFileSync(p)):readFileSync(p)).toString())
const hash=(s:any)=>createHash('sha256').update(JSON.stringify(s)).digest('hex')
const dir=join(out,'fair',tag),base=join(old,'public/site/presets')
mkdirSync(dir,{recursive:true})
const cfg=createDefaultFormulaConfig(),budget=64,seed=103
const prior=read(join(build,tag+'.audit.gz')),origin=read(join(old,'origin',tag+'.gz')),src=read(join(old,'history',tag+'.gz')).rows
const byKey=new Map<string,any>(prior.log.map((r:any)=>[r.key,r]))
const group=read(join(build,tag+'.json')).entry,index=read(join(base,'index.json'))
const g=index.board.groups.find((x:any)=>x.slug===group.slug&&x.opening===group.opening)
const parts=[...new Set<string>(read(join(base,'roster',g.index+'.json')).rows.map((r:any)=>r[5]))]
const t0=Date.now()
function score(job:any){
 const prev=byKey.get(job.id),hist=src[prev.id],p=job.plans[0],input=p.file.input,driverSlot=p.row.driver
 const {team,rotationSettings}=input
 const q={team,enemy:ENEMY_MAP.get(input.enemyId)!,config:cfg,battleTicks:600,startResources:rotationSettings.startResources,driverSlot,budget,seed,requireAll:true}
 const seeds:RotationStep[][]=[],records:any[]=[],hints:RotationStep[][]=[]
 for(const [i,t]of origin[prev.id].entries()){
   const first=hist.firsts[i],order=[first,...[0,1,2,3].filter(k=>k!==first)]
   const steps:RotationStep[]=t.tape.map(([s,a,tick]:any[],j:number)=>({
     slot:team.findIndex((m:any)=>m.characterId===String(hist.team[order[s]].id)),actionId:a,startTick:tick??0,id:'v'+j,timeBasis:'display'}))
   const record:any={raw:hash(hist.paths[i]),moves:steps.length}
   records.push(record)
   if(!steps.length)continue
   hints.push(steps)
   // No child timestamps are assigned to a merged button. Only a contiguous
   // prefix with known times may enter a timed seed.
   const end=t.tape.findIndex((z:any)=>z[2]==null||t.first&&z[3]>=t.first[0])
   const known=steps.slice(0,end<0?steps.length:end)
   if(!known.length)continue
   let moved=alignCoaxialSwitches(known,cfg,0).steps
   for(let n=0;n<4&&moved.length;n++){
    const r=reviewRotation({...input,steps:moved},cfg)
    if(!r.issue){
     record.length=moved.length;record.whole=end<0&&moved.length===steps.length&&!t.first&&String(hist.team[first].id)===team[0].characterId
     record.shift=moved.map((x,j)=>x.startTick*100-hist.paths[i][t.tape[j][3]-1][0])
     record.seed=hash(moved);seeds.push(moved)
     if(record.whole)record.steps=moved
     break
    }
    record.failure??=r.issue.message
    if(!r.issue.step)break
    moved=moved.slice(0,r.issue.step-1)
   }
 }
 const cold=searchBattleWindow(q)
 const priorPlans=job.plans.map((x:any)=>x.file.input.steps)
 const warm=searchBattleWindow({...q,warmStarts:[...priorPlans,...seeds],actionHints:hints[0]})
 const report=(z:any)=>({calls:z.calls,dps:z.best?.score.dps,legal:z.legal,rejected:z.rejectedSeeds,error:z.error,used:z.best&&hash(z.best.steps)})
 const choices:any[]=[]
 for(const [label,z] of [['盲搜',cold],['历史热启',warm]]as const)for(const r of [z.best,z.regular]){
   if(!r||choices.some(c=>hash(c.steps)===hash(r.steps)))continue
   const checked=inspectPlan({...input,steps:r.steps},{driver:driverSlot,opening:g.opening,source:'同预算',method:label,plans:1,route:'regular'},'')
   if(r.score.totalDamage!==checked.summary.totalDamage)throw Error('replay '+job.id)
   choices.push({steps:r.steps,damage:r.score.totalDamage,switches:r.score.switches,label})
 }
 for(const prev of job.plans)if(!choices.some(c=>hash(c.steps)===hash(prev.file.input.steps)))choices.push({steps:prev.file.input.steps,damage:prev.row.damage,switches:prev.row.switches,label:'历史保底'})
 choices.sort((a,b)=>b.damage-a.damage)
 const best=choices[0]
 const normal=choices.filter(x=>x.damage>=best.damage*.99).sort((a,b)=>a.switches-b.switches||a.steps.length-b.steps.length)[0]
 if(!best||best.damage<Math.max(...job.plans.map((x:any)=>x.row.damage)))throw Error('regression')
 return {id:job.id,raw:prev.id,records,cold:report(cold),warm:report(warm),old:prev.result,hint:hints[0]?.length,plans:normal.damage===best.damage?[normal]:[normal,best]}
}
for(const [i,block]of parts.slice(0,+max).entries()){
 const dst=join(dir,i+'.gz')
 if(existsSync(dst)){if(read(dst).block!==block)throw Error('stale');continue}
 const rows=read(join(base,'roster',block+'.bin')).rows.map(score)
 const tmp=dst+'.part'
 writeFileSync(tmp,gzipSync(JSON.stringify({block,rows,seed,budget}),{level:2}));renameSync(tmp,dst)
 console.log(tag,i,rows.length,Date.now()-t0,rows.filter((r:any)=>r.cold.dps).length)
}