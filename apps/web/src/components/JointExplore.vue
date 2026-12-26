<script setup lang="ts">
import {computed,onBeforeUnmount,onDeactivated,reactive,ref,shallowRef,watch} from 'vue'
import { GEAR_SLOTS, gearIssue, MOTIVE_MAP, type GearChoice, type WindowGearInput } from '@sp-lab/engine'
import type { JointSnapshot } from '../storage/rosterBoard'
import { runStudy, type LocalOptions } from '../storage/localStudy'
import { gearTask,cancelGear,timing,loadoutRules } from '../storage/gearCache'
import { archiveBooks } from '../storage/legacyEquipment'
import { who } from '../storage/gearDisplay'
import JointAdvice from './JointAdvice.vue'

const props=defineProps<{q:WindowGearInput;manual:GearChoice[];cap:number;budget:number;excludeMotive?:string;disabled:boolean;onlySame?:boolean}>()
const all=ref(false),thorough=ref(false),same=ref(false),family=ref<'archive'|'native'|'both'>('both')
const locks=reactive({motivation:false,gear:GEAR_SLOTS.map(()=>false),book:false,note:false,catalyst:true})
const answer=shallowRef<JointSnapshot>(),progress=ref(''),warning=ref(''),info=ref(''),paused=ref(false)
const owner=Symbol()
let token=0
function stop(){
 token++;cancelGear(owner)
 if(progress.value)paused.value=true
 progress.value=''
}
onDeactivated(stop)
onBeforeUnmount(stop)
const q=computed(()=>{
 const {input,config,scope,slot,driverSlot,box}=props.q
 const request:LocalOptions={
  slot,input,config,scope,driverSlot,box,all:all.value,thorough:thorough.value,
  sameLevel:!!props.onlySame||same.value,family:scope==='owned'?'both':family.value,
   locks:{...locks,catalyst:!all.value||locks.catalyst},
  ceiling:props.cap,excludeMotive:props.excludeMotive,manual:props.manual,budget:props.budget,
  seed:103,contract:loadoutRules
 }
 return request
})
watch(()=>JSON.stringify(q.value),()=>{stop();answer.value=undefined;warning.value=info.value='';paused.value=false},{flush:'sync'})
const person=computed(()=>props.q.input?.team[props.q.slot])
const held=computed(()=>MOTIVE_MAP.get(person.value?.motiveId??''))
const label=computed(()=>archiveBooks[person.value?.revelationId??'']?'历史转制':'原生')
async function start(){
 stop()
 const n=++token
 const source:LocalOptions=JSON.parse(JSON.stringify(q.value))
 warning.value=info.value='';paused.value=false
 try{
  const problem=gearIssue(source,{kind:'current',id:'current',patch:{},label:'原装'})
  if(problem)throw Error(problem)
  progress.value='建立合法候选…'
  const before=performance.now(),was=timing.hits
  const report=await gearTask<JointSnapshot>('joint_study',{source},()=>runStudy({source}),owner,p=>{
   if(n===token)progress.value=who(source.input.team[p.slot])+' · '+p.label+' · '+p.count+' 次'
  })
  if(n!==token)return
  answer.value=report
  info.value=(timing.hits>was?'本机复用':'本机计算')+' · '+((performance.now()-before)/1000).toFixed(2)+' 秒'
 }catch(e){if(n===token)warning.value=e instanceof Error?e.message:String(e)}
 finally{if(n===token)progress.value=''}
}
</script>
<template>
 <section class="explore" v-if="person">
  <details>
   <summary>联合优化 · 自选约束</summary>
   <div class="settings">
    <label><input v-model="all" type="checkbox">允许调整全队（默认只换本人）</label>
    <label v-if="!onlySame"><input v-model="same" type="checkbox">只比较同等级启示</label>
    <small v-else>已启用「只比同等级」</small>
    <small>动机替换上限 {{cap}}★{{excludeMotive?'，排除 '+MOTIVE_MAP.get(excludeMotive)?.name:''}}。原装保留作对照。</small>
    <label v-if="q.scope!=='owned'">启示范围
     <select v-model="family">
      <option value="both">按记录等级 · 两个版本</option>
      <option value="archive">仅历史转制</option><option value="native">仅原生</option>
     </select>
    </label>
    <small>当前{{label}} · {{held?.name??'无动机'}} · {{q.scope==='owned'?'限仓库实物。':'保持精炼、研读和附记预算。'}}{{q.locks?.catalyst?'保留当前催化剂。':'全队联换后，按功率和前置试配催化剂。'}}</small>
    <b>{{all?'每人':'本人'}}锁定</b>
    <div class="flags">
     <label><input v-model="locks.motivation" type="checkbox">动机</label>
     <label v-for="(slot,i) in GEAR_SLOTS"><input v-model="locks.gear[i]" type="checkbox">{{slot}}</label>
     <label><input v-model="locks.book" type="checkbox">启示</label>
     <label><input v-model="locks.note" type="checkbox">附记</label>
      <label v-if="all"><input v-model="locks.catalyst" type="checkbox">全队催化剂</label>
    </div>
    <label><input v-model="thorough" type="checkbox">深搜行装与启示 · 耗时较长</label>
    <small v-if="q.scope==='owned'">按整队实例扣除占用，保留实物附记。超大仓库会限制混搭数量。</small>
    <small v-else>{{thorough?'先比较行装与启示，再对入围搭配交叉试算动机和附记。每本最多 64 种同预算附记。':'逐本比较整套、混搭与门槛候选，再反查动机、附记。'}}同预算各重排 {{q.budget}} 次。未穷举全队所有组合。</small>
    <button class="run" v-if="!progress" :disabled="disabled" @click="start">{{paused?'继续未完成计算':'开始联合优化'}}</button>
    <div v-else><span role="status">{{progress}}</span><button @click="stop">暂停</button></div>
   </div>
  </details>
  <p role="alert" v-if="warning">{{warning}}</p>
  <small v-if="info">{{info}}</small>
  <JointAdvice v-if="answer" :slot="q.slot" :custom="answer" :request="q"/>
 </section>
</template>
<style scoped>
.explore{border:1px solid var(--border-strong);border-radius:12px;padding:0 10px;margin:4px 0;background:var(--bg-surface)}
.settings{display:grid;gap:5px;margin-bottom:10px;overflow-wrap:anywhere}.flags{display:flex;flex-wrap:wrap;gap:4px 10px}
summary{color:var(--accent);min-height:44px;padding:10px 0;font-weight:600}
label,button,select{display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-height:44px;cursor:pointer;font:inherit}
input{width:18px;height:18px;accent-color:var(--accent);margin:2px}
button,select{border:1px solid var(--border-strong);background:var(--bg-subtle);color:var(--text-primary);border-radius:9px;padding:6px 10px;max-width:100%}
.run{background:var(--accent);color:var(--accent-text);justify-content:center;font-weight:650}
small{font-size:.875rem;color:var(--text-secondary)}p[role=alert]{color:var(--danger)}
</style>
