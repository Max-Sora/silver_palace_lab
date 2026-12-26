/** Compare the two Firtho examples and a no-Firtho control. Never auto-fix a fixed replay. */
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createDefaultFormulaConfig,describeWindow, type ReviewInput} from '@sp-lab/engine'
import {checkWindow,migrateWindow,qualifies} from '../packages/engine/src/migrateWindow'
import {atomic,catalog,read} from './joint-io'

const [root,rules]=process.argv.slice(2)
const src=read(join(root,'samples.json'))
const m=read(readFileSync(join(root,'axes.path'),'utf8').trim())
assert.equal(m.rules,rules);assert.equal(m.catalog,catalog)
const cfg={...createDefaultFormulaConfig(),captureActionDetails:true}
const out:any[]=[]
const previous=read(join(root,'4263ac8-replays.json'))
const methods:[string,string][]=[['base','原操作'],['1003_10032010_SelfSkill','点按'],['1003_10032011_short_SelfSkill','短蓄'],['1003_10032011_SelfSkill','满蓄']]
for (const i of [1,5,6]) {
 const s=src[i],{driver,input}=s.p.file as {driver:number;input:ReviewInput}
 const label=['','侦探 2+1 无法索','','','','侦探 P0 含法索','灰姑娘 P0 含法索'][i]
 const fixed={index:i,label,id:s.id,old:s.p.row.damage,team:input.team.map(m=>m.characterId)}
 function replay(q:ReviewInput,kind:string,action:string,extra:object={}){
  const review=checkWindow(q,cfg)
  const events=review.timeline?.events.map((e,i)=>({i:i+1,id:e.actionId,slot:e.slot,tick:e.startTick,end:e.endTick,
   reactor:e.reactorAfter,pre:e.reactorBefore,pay:e.reactorPayment,ult:e.ultAfter,ult0:e.ultBefore,
   buffs:e.activeBuffs.map((b:any)=>[b.id,b.stackCount??b.stacks??1]),
   hits:e.directHits?.map(h=>[h.tick,h.damage]),dmg:e.damage,warnings:e.warnings}))
  const eligible=!!review.summary&&qualifies({steps:q.steps,score:describeWindow(review.timeline!)},driver)
  const issue=review.issue
  out.push({...fixed,kind,action,events,issue,eligible,summary:review.summary,steps:q.steps,buffs:review.timeline?.buffSpans,...extra})
  return review.summary?.totalDamage
 }
 for(const [id,mode]of methods.slice(0,i===1?1:4)){
   const old=previous.find((v:any)=>v.index===i&&v.name===id)
   assert(old)
   if(id==='base')assert.equal(old.summary.totalDamage,fixed.old)
   out.push({...fixed,kind:'旧版原时点',action:mode,events:old.events,summary:old.summary,issue:old.issue,buffs:old.buffs})
   const q={...input,steps:input.steps.map(st=>id!=='base'&&st.actionId.startsWith('1003_10032')?{...st,actionId:id}:st)}
   replay(q,'新版原时点',mode)
   const proposal=migrateWindow(q,cfg,driver,72)
   if(proposal.plan){
      const used=proposal.plan.steps.filter(st=>st.actionId.startsWith('1003_10032')).map(st=>st.actionId)
      const damage=replay({...input,steps:proposal.plan.steps},'新版单独修复',mode,{edits:proposal.edits,calls:proposal.calls,used})
      assert.equal(damage,proposal.plan.score.totalDamage)
   }else out.push({...fixed,kind:'新版单独修复',action:mode,issue:{message:'预算内无合法解'},edits:proposal.edits,calls:proposal.calls})
 }
 const block=read(join(root,'axes',m.axisEngine,s.block+'.gz'))
 assert.equal(block.version,m.version)
 const row=block.rows.find((r:any)=>r.id===s.id)
 for(const p of row.plans){
  const damage=replay(p.file.input,'全榜同队重搜',p.row.route==='regular'?'常规':'进阶',{method:p.row.method,calls:row.calls})
  assert.equal(damage,p.row.damage)
 }
}
atomic(join(root,'firtho-results.json'),JSON.stringify({rules,previous:m.oldRules,out}))
for(const t of out)console.log(t.index,t.kind,t.action,t.summary?.totalDamage??t.issue?.message??t.issue,t.used??'')
