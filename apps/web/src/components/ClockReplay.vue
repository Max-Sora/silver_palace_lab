<script setup lang="ts">
import {computed,ref,shallowRef,onBeforeUnmount} from 'vue'
import {CHARACTER_MAP} from '@sp-lab/engine'
import {readBlock,type ClockHistory} from '../storage/rosterBoard'
type Action=[number,number,number,string,string,string|null,number,number]
type Hit=[number,number,number,string,number|null,boolean|null]
type State=[number,number,number[],number[],Record<string,number>[]]
type Axis=[number,string,string,number,number,Action[],Hit[],State[]]
type Entry=[string[],Axis[]]
type Pack={data:Record<string,Entry>;config:unknown;teams:Record<string,unknown>}
const props=defineProps<{history:ClockHistory}>()
const archive=shallowRef<{axes:Axis[];ids:string[];config:unknown;team:unknown}>()
const h=props.history, time=ref(0),speed=ref(1),selected=ref(0),playing=ref(false),busy=ref(false),error=ref('')
const axis=computed(()=>archive.value?.axes[selected.value])
const seed=computed(()=>h.records?.[selected.value])
const state=computed(()=>axis.value?.[7].filter(x=>x[0]<=time.value).at(-1))
const hits=computed(()=>axis.value?.[6].filter(x=>x[0]<=time.value)??[])
const action=computed(()=>axis.value?.[5].filter(x=>x[0]<=time.value).at(-1))
const name=(s:number)=>CHARACTER_MAP.get(archive.value?.ids[s]??'')?.name??'其他'
const fmt=(x:number)=>Number(x.toFixed(3)).toLocaleString()
const abort=new AbortController()
async function load(){
 if(!h.clock||!h.raw||busy.value)return
 busy.value=true;error.value=''
 try{
  const p=await readBlock<Pack>('clock',h.clock,abort.signal)
  const [ids,axes]=p.data[h.raw]
  if(axes.length!==h.axes.length||axes.some((a,j)=>a[5].length!==h.axes[j].keys.length||
   a[5].some(([t,,, ,k],i)=>t!==h.axes[j].keys[i][0]||k!==h.axes[j].keys[i][1])||
   Math.abs(a[4]/(a[3]/1000)-(h.axes[j].dps??NaN))>0.01))throw Error('历史时钟不一致')
  archive.value={axes,ids,config:p.config,team:p.teams[h.raw]}
 }catch(e){if(!abort.signal.aborted)error.value=String(e)}finally{busy.value=false}
}
let frame=0,last=0
function pause(){cancelAnimationFrame(frame);playing.value=false}
function tick(now:number){
 if(!playing.value||!axis.value)return
 time.value=Math.min(axis.value[3],time.value+Math.floor((now-last)*speed.value))
 last+=(time.value===axis.value[3]?0:Math.floor((now-last)*speed.value)/speed.value)
 if(time.value>=axis.value[3])pause()
 else frame=requestAnimationFrame(tick)
}
function play(){
 if(playing.value)return pause()
 if(time.value===axis.value?.[3])time.value=0
 last=performance.now();playing.value=true;frame=requestAnimationFrame(tick)
}
function seek(ms:number){pause();time.value=ms}
function exportJson(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify({schema:'sp-v5-ms-1',id:h.raw,...archive.value})],{type:'application/json'}))
 a.download='V5-'+h.raw?.slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
onBeforeUnmount(()=>{pause();abort.abort()})
</script>
<template>
<section class="clock">
 <div v-if="h.compare" class="line">
  <b>V6 同预算对照</b>
  <span>盲搜 {{h.compare.cold.dps??'无合法轴'}} · {{h.compare.cold.calls}} 次</span>
  <span>热启 {{h.compare.warm.dps??'无合法轴'}} · {{h.compare.warm.calls}} 次</span>
  <span>原 V6 最佳 {{h.compare.old}} DPS</span>
 </div>
 <button v-if="!archive" :disabled="busy" @click="load">{{busy?'读取中…':error?'重试':'查看 V5 毫秒回放'}}</button>
 <span role="status">{{error}}</span>
 <template v-if="archive&&axis">
  <div class="line"><b>V5 · 毫秒原档</b>
   <button v-for="(_,i) in archive.axes" :key="i" :aria-pressed="selected===i" @click="seek(0);selected=i">{{['常规','进阶','简化'][i]}}</button>
   <button @click="exportJson">下载原档</button>
  </div>
  <small v-if="seed">V6 热启 · {{seed.whole?'完整时序已通过转制校验':seed.length?'仅合法前缀 '+seed.length+' 步':'无合法定时前缀'}} · 映射 {{seed.moves}} 步
   <template v-if="seed.shift?.length"> · 最大偏移 {{Math.max(...seed.shift.map(Math.abs))}} ms</template> {{seed.failure}}</small>
  <div class="line">
   <button @click="play">{{playing?'暂停':'播放'}}</button>
   <button @click="seek(axis[5].filter(x=>x[0]<time).at(-1)?.[0]??0)">上一步</button>
   <button @click="seek(axis[5].find(x=>x[0]>time)?.[0]??axis[3])">下一步</button>
   <select v-model="speed" aria-label="回放速度"><option v-for="v in [0.25,0.5,1,2]" :value="v">{{v}}×</option></select>
   <b>{{time}} ms</b><span v-if="action">{{name(action[2])}} · {{action[3]}} {{time>=action[1]?'已结束':''}}</span>
  </div>
  <input v-model.number="time" aria-label="历史毫秒时点" type="range" min="0" :max="axis[3]" step="1" @input="pause">
  <div class="line">累计伤害 <b>{{fmt(hits.reduce((a,x)=>a+x[2],0))}}</b> / {{fmt(axis[4])}} · {{hits.length}} 次命中</div>
  <div class="slots" v-if="state">
   <div v-for="(id,i) in archive.ids" :key="id"><b>{{state[1]===i?'◆ ':''}}{{name(i)}}</b>
    <div>绝技 {{fmt(state[2][i])}} · 釜 {{fmt(state[3][i])}}</div>
    <small v-for="(n,k) in state[4][i]" :key="k">{{k}} {{fmt(n)}} </small>
   </div>
  </div>
  <details><summary>逐步时点与原始参数</summary><div class="list">
   <button v-for="(a,i) in axis[5]" :key="i" :aria-pressed="a===action" @click="seek(a[0])">{{i+1}} · {{a[0]}}–{{a[1]}} ms · {{name(a[2])}} {{a[3]}} · {{a[4]}} / {{a[7]}}</button>
  </div></details>
  <details><summary>逐跳伤害与归属</summary><div class="list"><button v-for="(x,i) in axis[6]" :key="i" @click="seek(x[0])">{{x[0]}} ms · {{name(x[1])}} {{x[5]?'后台':''}} {{x[3]}} · {{fmt(x[2])}} · 来源 {{x[4]??'未记录'}}</button></div></details>
  <small>旧版事件 {{axis[1]}} · 末态 {{axis[2]}}。仅供历史对照，不计入 V6 榜。</small>
 </template>
</section>
</template>
<style scoped>
.clock{display:grid;gap:10px;min-width:0;background:var(--bg-card);padding:12px;border-radius:10px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.line,.slots{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;font-size:13px}
.slots>div{flex:1 0 130px;background:var(--bg-subtle);padding:8px;border-radius:8px;font-size:12px}
button,select{cursor:pointer;padding:6px 10px;border:1px solid var(--border);border-radius:7px;color:inherit;background:var(--bg-subtle);width:fit-content}
[aria-pressed=true]{background:#315f8b;color:white}
input,.list button{width:100%;text-align:left}
.list{max-height:200px;overflow:auto}
</style>
