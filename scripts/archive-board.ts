// Offline only. No raw inventory, author data or saved plans enter the catalogue.
import { readFileSync,writeFileSync,existsSync,renameSync,mkdirSync } from 'node:fs'
import { gzipSync,gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { archiveBooks } from '../apps/web/src/storage/legacyEquipment'
import { inspectPlan,keyMaterial,canonical } from '../apps/web/src/storage/teamReview'
import { reviewRotation,alignCoaxialSwitches,describeWindow,computeTeamStats,createDefaultFormulaConfig,searchBattleWindow,ENEMY_MAP,REVELATION_MAP } from '../packages/engine/src'
const [root,src,...args]=process.argv.slice(2)
const hash=(b:any)=>createHash('sha256').update(b).digest('hex')
const get=(f:string)=>JSON.parse((f.endsWith('.gz')||f.endsWith('.bin')?gunzipSync(readFileSync(f)):readFileSync(f)).toString())
const atom=(path:string,v:any)=>{
 const b=Buffer.from(JSON.stringify(v));writeFileSync(path+'.tmp',path.endsWith('.gz')?gzipSync(b,{level:2}):b);renameSync(path+'.tmp',path)
}
const data=get(join(src,'index.json')),rules=data.rules,cfg=createDefaultFormulaConfig()
const ver=hash(canonical([rules,data.board.version,archiveBooks,'restored.fixed.2']))
const output=join(root,'rebuild',ver);mkdirSync(output,{recursive:true})
const blob=(v:any,ext:string)=>{
 const b=Buffer.from(JSON.stringify(v)),bytes=ext==='bin'?gzipSync(b,{level:4}):b
 const id=hash(bytes);writeFileSync(join(output,id+'.'+ext),bytes);return id
}
function restore(original:any,team:any[]){
 if(!original || !team || original.team.length!==4)throw Error('无原装')
 return team.map(m=>{
  const x=original.team.find((v:any)=>String(v.id)===m.characterId)
  const id=String(x?.book),b=archiveBooks[id]
  if(!x||!b||m.motiveId!==String(x.weapon)||m.motiveRefinement!==x.rank||m.constellation!==x.psyche||
    m.level!==x.level||m.motiveLevel!==x.weaponLevel||m.catalystIds.length||x.instances.length||Object.keys(x.panel).length||
    String(m.gearIds)!==String(x.parts)||String(x.study)!=='5,5,5'||b.base!==m.revelationId||
    !x.parts.every((p:number,i:number)=>m.gearRefinements[['头部','项链','副武器','饰品'][i]]===x.refine[i]))
     throw Error('历史配置不匹配 '+id+' '+m.characterId)
  return {...m,revelationId:id,revelationStudyLevels:x.study}
 })
}
function bake(row:any,input:any,route:string,method:string){
 const {driver,opening}=row,key=hash(keyMaterial(rules,driver,input))
 const a=inspectPlan(input,{driver,opening,route,method,source:'历史实装 · V6 转制',plans:1},key)
 const s=describeWindow(a.timeline)
 return {row:a.row,overlap:s.overlap,ultimates:s.ultimates,own:s.damageBySlot[driver],field:s.field[driver],file:{key,rules,input,driver,summary:a.summary}}
}
function direct(t:any,old:any,first:number,src:any){
 const record:any={first,old:t.old}
 if(!t.old)return {...record,error:t.why}
 const team=src.team
 const order=[first,...[0,1,2,3].filter(i=>i!==first)]
 const steps=t.tape.map(([slot,actionId,startTick]:any[],i:number)=>({id:'a'+i,slot:team.findIndex((m:any)=>m.characterId===String(old.team[order[slot]].id)),actionId,startTick,timeBasis:'display'}))
 record.offset=t.offset
 if(team[0].characterId!==String(old.team[first].id))return {...record,error:'首位次序不同，不跨序套用'}
 const gap=t.tape.find((z:any)=>z[2]===null)?.[3]
 const stop=Math.min(t.first?.[0]??Infinity,gap??Infinity)
 const prefix=steps.slice(0,t.tape.filter((z:any)=>z[3]<stop).length)
 if(prefix.length){
  const r=reviewRotation({...src,steps:prefix},cfg)
  if(r.issue){
   record.error=r.issue.message;record.step=t.tape[(r.issue.step??1)-1]?.[3]
  }else if(stop===Infinity){record.direct=r.summary?.dps;record.seed=steps}
  if(!record.seed && stop===Infinity){
   const aligned=alignCoaxialSwitches(steps,cfg,0).steps
   const rep=reviewRotation({...src,steps:aligned},cfg)
   if(rep.summary){record.repaired=rep.summary.dps;record.seed=aligned}
  }
 }
 if(!record.error&&stop!==Infinity){record.error=stop===gap?'合并动作缺子键时点':t.first[2];record.step=stop}
 if(record.step)record.ms=old.paths[record.mode??0]?.[record.step-1]?.[0]
 return record
}
function run(group:any,file:string){
 const dest=join(output,file+'.json')
 if(existsSync(dest)&&!get(dest).failed)return
 const hist=get(join(root,'history',file+'.gz')),origin=get(join(root,'origin',file+'.gz'))
 const rows=get(join(src,'roster',group.index+'.json')).rows
 const parts=new Map(),idx:any[]=[],log:any[]=[],raws:any[]=[]
 for(const row of rows){const k=row[5];if(!parts.has(k))parts.set(k,[]);parts.get(k).push(row)}
 const start=Date.now()
 for(const [block,list] of parts){
  const destBlock=join(output,block+'.gz')
  if(!existsSync(destBlock)||get(destBlock).reports.some((r:any)=>r.error)){
   const bytes=readFileSync(join(src,'roster',block+'.bin'));if(hash(bytes)!==block)throw Error('block digest')
   const old=get(join(src,'roster',block+'.bin'))
   const out=[],reports=[],links=[],privateRows=[]
   for(const [id,slots,driver]of list){
    const o=hist.rows[id],item=old.rows.find((x:any)=>x.id===id),raw=item.plans[0].file.input
    const team=restore(o,raw.team),input={...raw,team}
    const audit:any={id,source:o.id,previous:item.plans.map((z:any)=>z.row.dps),history:[],books:team.map((m:any)=>m.revelationId)}
    const candidates:any[]=[],seeds:any[]=[]
    for(const [i,t]of origin[id].entries()){
     let a
     try{a=direct(t,o,o.firsts[i],input)}catch(e){a={old:t.old,error:String(e)}}
     if(a.step)a.ms=o.paths[i][a.step-1]?.[0]
     if(a.seed){seeds.push(a.seed);delete a.seed}
     audit.history.push({...a,v5:o.scores[i].dps})
    }
    const test=(steps:any,method:string)=>{
     try{const p=bake(item.plans[0].row,{...input,steps},'regular',method);candidates.push(p);return p.row.dps}
     catch(e){return String(e)}
    }
    audit.held=item.plans.map((p:any)=>test(p.file.input.steps,'公网搜轴 · 原装复验'))
    audit.seeds=seeds.map(s=>test(s,'V5 毫秒轴转制 · 时点适配'))
    let calls=0
    if(seeds.length || !candidates.length){
     const request={team,enemy:ENEMY_MAP.get(input.enemyId)!,config:cfg,battleTicks:600,startResources:input.rotationSettings.startResources,driverSlot:driver,requireAll:true,budget:12,seed:103}
     for(const [label,warmStarts]of [['blind',[]],['warm',seeds]] as const){
      if(label==='warm'&&!seeds.length)continue
      const z=searchBattleWindow({...request,warmStarts:[...warmStarts]})
      calls+=z.calls
      audit[label]={calls:z.calls,rejected:z.rejectedSeeds,dps:z.best&&test(z.best.steps,label==='warm'?'原装修复热启':'原装独立重排')}
     }
    }
    if(!candidates.length){
     for(const budget of [112,448,1792]){
      const retry=searchBattleWindow({team,enemy:ENEMY_MAP.get(input.enemyId)!,config:cfg,battleTicks:600,startResources:input.rotationSettings.startResources,driverSlot:driver,requireAll:true,budget,seed:103})
      calls+=retry.calls;audit.retry=budget
      if(retry.best)test(retry.best.steps,'原装增量重排')
      if(candidates.length)break
     }
    }
    if(!candidates.length){audit.error='原装无合法轴';reports.push(audit);continue}
    const top=candidates.sort((a,b)=>b.row.damage-a.row.damage)[0]
    const normal=candidates.filter(z=>z.row.damage>=top.row.damage*.99).sort((a,b)=>a.row.switches-b.row.switches||a.row.steps-b.row.steps)[0]
    const plans=[normal]
    if(top.file.key!==normal.file.key)plans.push({...top,row:{...top.row,route:'advanced'}})
    const ms=plans.map(p=>[p.row.damage,p.row.switches,p.row.steps,p.overlap,p.ultimates,p.row.dps,p.own,p.field])
    const key=hash(ver+id)
    links.push([key,slots,driver,ms[0],ms[1]??null])
    audit.key=key;audit.result=plans.map(p=>p.row.dps)
    const stats=computeTeamStats(team,ENEMY_MAP.get(input.enemyId)).members
    privateRows.push([id,team.map((m:any)=>[m,stats.get(m.slot)?.displayPanel])])
    out.push({id:key,plans,calls:item.calls+calls,budget:item.budget+(calls?12:0)+(audit.retry??0)})
    reports.push(audit)
   }
   const fileId=blob({rule:data.board.version,rows:out},'bin')
   atom(destBlock,{reports,privateRows,links:links.map(x=>[...x,fileId])})
  }
  const {reports,links,privateRows}=get(destBlock)
  idx.push(...links);log.push(...reports);raws.push(...privateRows)
 }
 const entry={...group,slug:'restored/'+group.slug,teams:idx.length,count:idx.length,index:blob({version:data.board.version,rules,rows:idx},'json')}
 atom(join(output,file+'.audit.gz'),{log,raws})
 atom(dest,{entry,ver,failed:log.filter(a=>a.error).length})
 console.log(file,idx.length,(Date.now()-start)/1000)
}
for(const file of args){
 const [_,slug,n,family]=file.match(/^(.+)-(100|0)-(gear|latest)$/)!
 run(data.board.groups.find((g:any)=>g.slug===family+'/'+slug&&g.opening===Number(n)),file)
}
