<script setup lang="ts">
import {computed,ref,watch,shallowRef,onBeforeUnmount,onDeactivated,nextTick} from 'vue'
import {ACTION_MAP,CHARACTER_MAP,investmentTracks,evaluateGear,withGear,measureInputs,optimizeWindowGear,type GearChoice,type WindowGearInput,type JointResult,type EquipmentReplay} from '@sp-lab/engine'
import {familiarName}from '../storage/teamRank'
import {workSlot,focusBuild,publicTeamsEnabled}from '../composables/workspaceNavigation'
import {useLabStore}from '../composables/useLabStore'
import {getCatalog,getPreset,type Preset}from '../storage/presetCatalog'
import {gearTask as callWorker,cancelGear}from '../storage/gearCache'
const owner=Symbol()
import type {FindingSample} from '../storage/presetCatalog'
import DiscoveryPanel from './DiscoveryPanel.vue'
import WindowGearPanel from './WindowGearPanel.vue'
const props=defineProps<{embeddedSlot?:number}>()
const embedded=computed(()=>props.embeddedSlot!==undefined)
const store=useLabStore()
const slot=ref(props.embeddedSlot??workSlot.value??Math.max(0,store.team.value.findIndex(m=>m.characterId===store.preferredDriver.value)))
if(!embedded.value)workSlot.value=null
watch(()=>props.embeddedSlot,n=>{if(n!=null)slot.value=n})
const name=(id:string)=>embedded.value?familiarName(id):CHARACTER_MAP.get(id)?.name??id
const member=computed(()=>store.team.value[slot.value])
const tracks=computed(()=>member.value?.characterId?investmentTracks(member.value).filter(t=>t.options.length):[])
const kind=ref('potential'),track=computed(()=>tracks.value.find(t=>t.id===kind.value)??tracks.value[0])
const presets=shallowRef<Preset[]>([]),example=ref(''),error=ref(''),pending=ref(''),sort=ref('team')
const findings=shallowRef<Record<string,FindingSample[]>>({})
const directory=shallowRef<Preset[]>([])
const openGear=ref(false),query=ref(''),gearKind=ref<'book'|'suit'|'motive'>('book')
function choose(k:string){
 const [a,id]=k.split('-')
 gearKind.value=a==='suit'?'suit':a==='book'?'book':'motive'
 query.value=id;openGear.value=true
}
watch(slot,()=>{openGear.value=false;query.value=''})

let last=0
const ctrl=new AbortController()
if(publicTeamsEnabled&&!embedded.value)getCatalog(ctrl.signal).then(c=>{
 findings.value=c.findings??{};directory.value=c.entries
 const unique=new Set<string>()
 presets.value=c.entries.filter(x=>{
  const k=x.group
  if(!x.variant||x.form==='search'||unique.has(k))return false
  unique.add(k);return true
 })
}).catch(e=>error.value=String(e))
async function load(){
 const p=directory.value.find(x=>x.id===example.value)
 if(!p)return
 const n=++last
 try{
  const data=await getPreset(p,ctrl.signal)
  if(n!==last)return
  await store.usePreset(p,data,'trial',()=>n===last)
  slot.value=p.row.driver
  store.activePage.value='growth'
 }catch(e){if(n===last)error.value=String(e)}
}
const q=computed<WindowGearInput|undefined>(()=>{
 const input=store.fixedInput.value;if(!input||!member.value?.characterId||!input.steps.length)return
 const field=measureInputs(store.timelineResult.value).field
 return {input,slot:slot.value,driverSlot:field.indexOf(Math.max(...field)),scope:'theory',config:store.formulaConfig.value}
})
// Keep the other tiers while checking a single upgrade. All results belong to one exact input.
const checks=shallowRef<Record<string,Record<string,JointResult['rows'][number]>>>({})
const inspect=ref<{title:string;replay:EquipmentReplay}>()
function show(title:string,replay:EquipmentReplay){
 inspect.value={title,replay}
 void nextTick(()=>document.querySelector('.tier-plan')?.scrollIntoView({block:'nearest'}))
}
function stageStep(step:NonNullable<EquipmentReplay['steps']>[number]){
 const actor=q.value?.input.team[step.slot]?.characterId
 return (step.startTick/10).toFixed(1)+'s · '+(actor?name(actor):'')+' · '+(ACTION_MAP.get(step.actionId)?.name??'切换角色')
}
const base=computed(()=>q.value?evaluateGear(q.value,{kind:'current',id:'current',label:'当前',patch:{}}):undefined)
const fixed=computed(()=>q.value&&track.value?track.value.options.map(c=>evaluateGear(q.value!,c)):[])
const next=computed(()=>q.value?tracks.value.flatMap(t=>{
 const c=t.options[t.current+1];if(!c)return []
 const r=evaluateGear(q.value!,c),value=(s:EquipmentReplay)=>sort.value==='team'?s.score?.dps:(s.score?.damageBySlot[slot.value]??0)/q.value!.input.totalSeconds
 const delta=r.score&&base.value?.score?value(r)!-value(base.value)!:null
 return [{t,c,delta}]
}).sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity)):[])
function clear(){
 cancelGear(owner)
 last++;inspect.value=undefined;pending.value=error.value=''
}
watch(()=>JSON.stringify(q.value),()=>{clear();checks.value={}}, {flush:'sync'})
watch(track,clear)
onBeforeUnmount(()=>{clear();ctrl.abort()})
onDeactivated(()=>{if(pending.value)clear()})
async function replan(c?:GearChoice){
 if(!q.value)return
 clear();const n=last;pending.value='固定预算重排中…'
 const choices=(c?[c]:track.value.options).filter(x=>x!==track.value.options[track.value.current])
 const req={...q.value,choices,budget:16,seed:103,rounds:1 as const}
 try{
  const result=await callWorker('window_gear',{request:req},()=>optimizeWindowGear(req),owner)
  if(n===last){
   const key=track.value.id,rows=checks.value[key]??{}
   const updated={...rows}
   for(const item of result.rows){
     const done=rows[item.choice.id]?.planned.score?.totalDamage
     if(done==null||done<=(item.planned.score?.totalDamage??-1))updated[item.choice.id]=item
   }
   checks.value={...checks.value,[key]:updated}
   if(result.excluded?.length)error.value=result.excluded.map(row=>row.reason).slice(0,3).join(' · ')
  }
 }catch(e){if(n===last)error.value=String(e)}finally{if(n===last)pending.value=''}
}
const diff=(a?:number,b?:number)=>a===undefined||b===undefined?'—':(a>b?'+':'')+(a-b).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const series=computed(()=>fixed.value.map((f,i)=>{
 const option=track.value.options[i]
 const r=checks.value[track.value.id]?.[i===track.value.current?'current':option.id]
 return {f,i,option,plan:r?.planned,calls:r?.calls}
}))
const top=computed(()=>Math.max(1,...series.value.flatMap(t=>[t.f.score?.dps??0,t.plan?.score?.dps??0])))
const path=(plan:boolean)=>series.value.map((row,i)=>{
 const n=(plan?row.plan:row.f)?.score?.dps
 const prev=series.value[i-1]
 return n==null?'':(prev&&(plan?prev.plan:prev.f)?.score?'L':'M')+(10+280*i/Math.max(1,series.value.length-1))+' '+(94-84*n/top.value)
}).join(' ')
function apply(c:GearChoice,r?:EquipmentReplay){
 if(!r?.score||!r.steps||!q.value)return
 const a=q.value.input
 try{store.applyWindowPlan({...a,steps:r.steps,team:withGear(a.team,slot.value,c)},r.score.totalDamage)}
 catch(e){error.value=String(e)}
}
function exportRows(){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob(['\ufeff档位,团队DPS,本人DPS,谐振,绝技次数,重排DPS,调用数,原轴异常\n'+series.value.map(r=>[r.option.label,r.f.score?.dps,r.f.score?r.f.score.damageBySlot[slot.value]/q.value!.input.totalSeconds:'',r.f.score?.resonanceDamage,r.f.score?.ultimates,r.plan?.score?.dps,r.calls,r.f.problem].join(',')).join('\n')],{type:'text/csv;charset=utf-8'}))
 link.download='growth.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
</script>
<template>
<section class="decision" :class="{embedded}">
<template v-if="!embedded">
<header><h2>角色养成</h2><button @click="store.activePage.value='timeline'">查看排轴</button><button @click="store.activePage.value='build'">返回配装</button></header>
<div class="strip">
<select v-model.number="slot" aria-label="养成角色"><option v-for="m in store.team.value" :value="m.slot" :key="m.slot">{{name(m.characterId!)||'空位'}} P{{m.constellation}}</option></select>
<template v-if="presets.length"><select v-model="example" aria-label="养成示例"><option value="">选择已验证示例</option><option v-for="p in presets" :key="p.id" :value="p.id">{{p.title}} · {{p.row.opening?'满能':'零能'}}</option></select>
<button @click="load" :disabled="!example">试用示例</button></template>
<button v-if="store.jointUndo.value" @click="store.undo()">撤销替换</button>
<button v-if="store.trial.value" @click="store.endTrial('build')">退出试用</button>
</div>
</template>
<p role="alert" v-if="error">{{error}}</p>
<template v-if="q&&track">
<div class="strip"><strong>{{name(member.characterId!)}} · {{base?.score?.dps.toFixed(2)??'轴失效'}} DPS</strong><span>{{q.input.totalSeconds}} 秒 · 理论逐档试算</span>
<button v-if="!embedded" @click="query='';gearKind='book';openGear=!openGear">{{openGear?'返回收益曲线':'换装与无专替代'}}</button></div>
<DiscoveryPanel v-if="!openGear&&!embedded" :samples="findings[member.characterId!]??[]" @choose="choose" @open="example=$event;load()"/>
<WindowGearPanel v-if="openGear" :slot="slot" :query="query" :focus-gear="gearKind"/>
<template v-else>
<div class="strip">下一档优先
<select v-model="sort" aria-label="收益排序"><option value="team">团队增量</option><option value="own">个人增量</option></select>
<button v-for="z in next" :key="z.t.id" @click="kind=z.t.id">{{z.c.label}} · {{z.delta===null?'断轴':(z.delta>0?'+':'')+z.delta.toFixed(2)}}</button>
<span v-if="!next.length">当前已满，可回看低档</span></div>
<div class="strip"><select v-model="kind" aria-label="养成项目"><option v-for="t in tracks" :key="t.id" :value="t.id">{{t.name}} · {{t.current===t.options.length-1?'已满':'可升级'}}</option></select>
<button class="major" @click="replan()" :disabled="!!pending">全档同预算重排</button>
<button @click="exportRows">导出 CSV</button><button v-if="pending" @click="clear">取消计算</button>{{pending}}</div>
<p v-if="base?.problem">{{base.problem}}</p>
<small>蓝线为原轴，金线为重排。每档最多 16 次，优胜轴交叉复验。无材料数据时只比较秒伤。无变化不代表机制无效。</small>
<svg v-if="series.length>1" viewBox="0 0 300 100" class="curve" aria-label="团队 DPS 曲线"><path :d="path(false)" fill="none" stroke="var(--accent)" stroke-width="2"/><path :d="path(true)" stroke="var(--gold)" fill="none" stroke-width="2" stroke-dasharray="4 2"/></svg>
<div class="scroll growth-tiers"><table><thead><tr><th>养成档位</th><th>团队 DPS</th><th>比当前</th><th>比前档</th><th>比首档</th><th>本人 DPS</th><th>谐振伤害</th><th>本人首大</th><th>全队绝技</th><th>重排 DPS</th><th>操作</th></tr></thead>
<tbody><tr v-for="z in series" :key="z.option.id" :class="{current:z.i===track.current}">
<td>{{z.option.label}}{{z.i===track.current?' · 当前':''}}</td>
<template v-if="z.f.score"><td>{{z.f.score.dps.toFixed(2)}}</td><td>{{diff(z.f.score.dps,base?.score?.dps)}}</td><td>{{diff(z.f.score.dps,series[z.i-1]?.f.score?.dps)}}</td><td>{{diff(z.f.score.dps,series[0]?.f.score?.dps)}}</td>
<td>{{(z.f.score.damageBySlot[slot]/q.input.totalSeconds).toFixed(2)}}</td><td>{{z.f.score.resonanceDamage}}</td><td>{{z.f.score.firstUltimate[slot]==null?'—':z.f.score.firstUltimate[slot]!/10+'s'}}</td><td>{{z.f.score.ultimates}}</td></template>
<td v-else colspan="8">未计分 · {{z.f.problem}}</td><td>{{z.plan?.score?.dps?.toFixed(2)??z.plan?.problem??'—'}} {{z.calls?'· '+z.calls+' 次':''}}</td>
<td><button v-if="z.f.score" @click="show(z.option.label+' · 原轴',z.f)">看原轴</button>
<button v-if="z.plan?.score" @click="show(z.option.label+' · 重排',z.plan)">看重排</button>
<button :disabled="!!pending||z.i===track.current" @click="replan(z.option)">只算这档</button>
<button :disabled="!z.f.score||z.i===track.current" @click="apply(z.option,z.f)">应用原轴</button>
<button v-if="z.plan?.score" @click="apply(z.option,z.plan)">应用重排</button></td></tr></tbody></table></div>
<aside class="tier-plan" v-if="inspect">
  <header><strong>{{inspect.title}} · {{inspect.replay.score?.dps.toFixed(2)}} DPS</strong>
  <button @click="inspect=undefined">关闭预览</button></header>
  <ol><li v-for="(s,k) in inspect.replay.steps" :key="k">{{stageStep(s)}}</li></ol>
</aside>
</template>
</template>
<div v-else class="decision-card">请选择已验证的固定窗示例，或在排轴工作区确认转换。循环和击杀成绩不参与固定窗比较。</div>
</section>
</template>
<style scoped>
.decision{font-size:1rem;line-height:1.55;font-variant-numeric:tabular-nums;min-width:0;max-width:100%}
.decision :is(button,select){min-height:44px;max-width:100%;font-size:1rem}
.decision :is(p,span,td){overflow-wrap:anywhere}
.decision small{font-size:.9rem}
.growth-tiers td:last-child{min-width:200px}
.tier-plan{padding:14px;border:1px solid var(--border-strong);border-radius:14px;background:var(--bg-surface)}
.tier-plan ol{columns:2;padding-inline-start:2em}
.decision{container-type:inline-size}
.decision.embedded{padding:12px;overflow:visible;height:auto;box-sizing:border-box;gap:8px}
.decision.embedded .strip{display:flex;flex-wrap:wrap;gap:8px;align-items:center;white-space:normal;margin:8px 0}
.decision.embedded .strip :is(button,select){border:1px solid var(--border-strong);border-radius:10px;padding:8px;white-space:normal;line-height:1.45}
.decision.embedded .curve{width:100%;height:auto;max-height:200px}
.decision.embedded .growth-tiers{max-height:none;overflow:visible}
.decision .tier-plan{scroll-margin-block:180px 24px}
@container(max-width:1020px){
 .tier-plan ol{columns:1}
 .growth-tiers table,.growth-tiers tr,.growth-tiers tbody{display:block;max-width:100%;min-width:0;width:100%}
 .growth-tiers thead{display:none}
 .growth-tiers tr{border:1px solid var(--border-strong);margin-block:12px;border-radius:12px;padding:10px}
 .growth-tiers td{display:flex;justify-content:space-between;flex-wrap:wrap;align-items:center;gap:4px;text-align:start;white-space:normal;min-width:0;padding:5px;border:none;font-size:1rem}
 .growth-tiers td:first-child{font-size:1.1rem;font-weight:700}
 .growth-tiers td:not([colspan]):nth-child(2)::before{content:'团队 DPS'}
 .growth-tiers td:nth-child(3):not(:nth-last-child(2))::before{content:'比当前'}
 .growth-tiers td:nth-child(4):not(:last-child)::before{content:'比前档'}
 .growth-tiers td:nth-child(5)::before{content:'比首档'}
 .growth-tiers td:nth-child(6)::before{content:'本人 DPS'}
 .growth-tiers td:nth-child(7)::before{content:'谐振伤害'}
 .growth-tiers td:nth-child(8)::before{content:'本人首大'}
 .growth-tiers td:nth-child(9)::before{content:'全队绝技'}
 .growth-tiers td:nth-last-child(2)::before{content:'重排 DPS'}
 .growth-tiers td:last-child{justify-content:start;min-width:0}
}
</style>