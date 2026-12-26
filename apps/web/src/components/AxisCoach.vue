<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue'
import { ACTION_MAP,CHARACTER_MAP,calculationTickFromVisual,switchInstructions,
 type TimelineEventResult } from '@sp-lab/engine'
import {useLabStore}from '../composables/useLabStore'
import {desk,openPanel,pane}from '../composables/teamDesk'
import {clock,visual,stepInfo,unionTicks}from '../storage/teaching'
import {decimal,who}from '../storage/gearDisplay'
import {familiarName}from '../storage/teamRank'
import HandoffGuide from './HandoffGuide.vue'
defineEmits<{edit:[]}>()
const store=useLabStore()
const track=ref<HTMLElement>(),cursor=store.cursorTick,tl=store.timelineResult
const sequence=computed(()=>tl.value.events)
const current=computed(()=>Math.max(0,sequence.value.findIndex(e=>e.stepId===store.selectedStepId.value)))
const detail=computed(()=>stepInfo(tl.value,store.steps.value,store.formulaConfig.value,current.value))
const name=(slot:number)=>{
 const m=store.team.value[slot]
 return m?.characterId?familiarName(m.characterId):who(m)
}
const at=(e:TimelineEventResult)=>ACTION_MAP.get(e.actionId)?.inputKey||e.shortName
function laneKey(e:TimelineEventResult,i:number,width:number){
 // The key list immediately above is the unabridged transcript of dense segments.
 for(const label of [e.shortName,at(e)]){
  const need=[...label].reduce((sum,c)=>sum+(c.charCodeAt(0)>255?18:11),0)
  if(need+9<=Math.max(44,width))return label
 }
 return String(i+1)
}
const camera=computed(()=>tl.value.visualTotalTicks??tl.value.totalTicks)
const now=computed(()=>calculationTickFromVisual(cursor.value,tl.value.timeStopIntervals))
const symbols=computed(()=>sequence.value.map((e,i)=>({e,i,at:visual(e),span:Math.max(0,(e.visualEndTick??visual(e)+e.durationTicks)-visual(e))})))
const preview=computed(()=>symbols.value.slice(Math.max(0,current.value-1),current.value+4))
const handoff=computed(()=>switchInstructions(tl.value,store.initialForegroundSlot.value??0,{steps:store.steps.value,config:store.formulaConfig.value}))
const nextSwap=computed(()=>handoff.value.find(s=>s.index>current.value))
const lastSwap=computed(()=>[...handoff.value].reverse().find(s=>s.index<current.value))
const nextQ=computed(()=>sequence.value.findIndex((e,i)=>i>current.value&&e.skillType==='Ultimate'))
const activeTransfer=computed(()=>handoff.value.find(s=>s.index===current.value+1))
const zoom=ref(4),speed=ref(1),playing=ref(false),loop=ref(false),all=ref(false),hitDetail=ref(false)
const axisWidth=computed(()=>Math.max(camera.value*zoom.value,360))
const markers=computed(()=>Array.from({length:Math.floor(camera.value/20)+1},(_,i)=>i*20))
const old=computed(()=>desk.value?.migration?.migration)
const buffs=computed(()=>{
 const rows=new Map<string,typeof tl.value.buffSpans>()
 for(const s of tl.value.buffSpans){
  const key=s.sourceSlot+':'+s.name+':'+s.targetSlot
  const group=rows.get(key)??[]
  group.push(s);rows.set(key,group)
 }
 return [...rows.values()].map(g=>({s:g[0],n:g.length,covered:unionTicks(g,tl.value.totalTicks)}))
})
function foreground(tick:number){
 const start=[...sequence.value].reverse().find(e=>visual(e)<tick),tie=sequence.value.filter(e=>visual(e)===tick)
 return tie.length>1||tie.length&&start&&tie[0].slot!==start.slot?undefined:tie[0]?.slot??start?.slot??store.initialForegroundSlot.value
}
let task=0,begin=0,base=0,segment:[number,number]=[0,1]
function halt(){cancelAnimationFrame(task);playing.value=false}
function align(){
 if(track.value)track.value.scrollLeft=Math.max(0,zoom.value*cursor.value-track.value.clientWidth*.35)
}
function seek(i:number,tick?:number,auto=false){
 const e=sequence.value[i]
 if(!e)return
 if(!auto)halt()
 store.selectedStepId.value=e.stepId
 cursor.value=tick??visual(e)
 align()
}
function drag(t:number,auto=false){
 let i=0
 for(let n=0;n<sequence.value.length;n++){if(visual(sequence.value[n])>t)break;i=n}
 seek(i,t,auto)
}
function start(){
 if(playing.value){halt();return}
 let first=current.value
 if(loop.value){
  while(first>0&&sequence.value[first-1].slot===sequence.value[first].slot)first--
  const end=sequence.value.find((e,i)=>i>first&&e.slot!==sequence.value[first].slot)
  segment=[visual(sequence.value[first]),end?visual(end):camera.value]
 }else segment=[0,camera.value]
 if(segment[0]===segment[1]){seek(first);return}
 playing.value=true;begin=performance.now();base=loop.value||cursor.value>=camera.value?segment[0]:cursor.value
 const frame=(time:number)=>{
  if(!playing.value)return
  let t=base+Math.floor((time-begin)*speed.value/100)
  if(t>=segment[1]){
   if(loop.value){base=segment[0];t=base;begin=time}
   else{drag(camera.value,true);halt();return}
  }
  if(t!==cursor.value)drag(t,true)
  task=requestAnimationFrame(frame)
 }
 task=requestAnimationFrame(frame)
}
function scale(n:number){zoom.value=Math.max(2,Math.min(12,zoom.value+n));void nextTick(align)}
function wheel(e:WheelEvent){
 if(!track.value||Math.abs(e.deltaY)<Math.abs(e.deltaX)||e.ctrlKey)return
 const start=track.value.scrollLeft
 track.value.scrollLeft+=e.deltaY
 if(start!==track.value.scrollLeft)e.preventDefault()
}
watch([speed,loop],()=>{if(playing.value){halt();start()}})
watch([pane,()=>store.steps.value],()=>{halt();if(pane.value==='看轴')void nextTick(align)})
onBeforeUnmount(halt)
</script>
<template>
 <section class="coach" v-if="detail">
  <article class="cue">
   <header>
    <img :src="CHARACTER_MAP.get(detail.e.characterId)?.avatarUrl" alt="">
    <div><small>第 {{current+1}} / {{sequence.length}} 步 · 显示 {{clock(detail.start)}} · 战斗 {{clock(detail.e.startTick)}}</small>
     <h2>{{name(detail.e.slot)}} · {{detail.keys}}</h2></div>
   </header>
   <p>{{detail.e.actionName}}<span v-if="detail.first!=null"> · 首击 {{clock(detail.first)}}（起手后 {{clock(detail.first-detail.start)}}）</span></p>
   <p class="good" v-if="detail.e.resumedComboFrom">回切续段 · 接回第 {{sequence.findIndex(e=>e.stepId===detail!.e.resumedComboFrom)+1}} 步，已通过本轴连段时限检查。</p>
   <p v-if="detail.charge">松手节点为战斗 {{clock(detail.release!)}}<span v-if="detail.natural">，自然动作 {{clock(detail.natural)}}</span>。</p>
   <p v-if="detail.needles" class="good">{{detail.needles.summary}} · 在战斗 {{clock(detail.needles.startTick)}} 达到</p>
   <p v-if="detail.detach!=null">该动作有提前衔接点（起手后 {{clock(detail.detach)}}）。后招和资源有限制，按下面的下一步操作。</p>
   <div class="upnext" v-if="detail.next">
    <b>{{detail.sameFrame?'同刻，依次输入':clock(visual(detail.next))}} · {{detail.next.slot!==detail.e.slot?'切入 '+name(detail.next.slot):'接'}} {{at(detail.next)}}</b>
    <p v-if="detail.next.resumedComboFrom" class="good">切回后直接续段。保持当前间隔，晚按可能断连。</p>
    <p v-if="detail.sameFrame">战斗模型按顺序处理同一时点的动作，实机间隔待核。</p>
    <p v-else-if="activeTransfer">
     {{activeTransfer.early?'提前交接，后续命中继续结算。':'按轴等待交接。'}}
     <span v-if="activeTransfer.release!=null">考虑切换与动作锁后，最早 {{clock(activeTransfer.release)}}，仍需满足资源条件。</span>
     <span v-else>更早切换未核实。</span>
     <span v-if="activeTransfer.backgroundHits||activeTransfer.echoes">{{name(activeTransfer.from)}} 离场后直伤 {{activeTransfer.backgroundHits}} 次、谐振 {{activeTransfer.echoes}} 次。</span>
    </p>
    <p v-else-if="detail.early">本轴使用提前衔接，照此顺序输入。</p>
   </div>
   <p v-else>本轮最后一次输入，继续结算至战斗 {{clock(tl.totalTicks)}}。</p>
   <div class="navline">
    <button :disabled="!lastSwap" @click="lastSwap&&seek(lastSwap.index)">上次切人</button>
    <button :disabled="!nextSwap" @click="nextSwap&&seek(nextSwap.index)">下次切人</button>
    <button :disabled="nextQ<0" @click="seek(nextQ)">下个大招</button>
   </div>
  </article>
  <article>
   <div class="controls">
    <button @click="seek(current-1)" :disabled="!current">上一步</button>
    <button class="go" @click="start">{{playing?'暂停':'播放'}}</button>
    <button @click="seek(current+1)" :disabled="current===sequence.length-1">下一步</button>
    <select v-model.number="speed" aria-label="播放速度"><option v-for="s in [.25,.5,1,2]" :value="s">{{s}}×</option></select>
    <button :aria-pressed="loop" @click="loop=!loop">单段循环</button>
   </div>
   <div class="seek"><b>{{clock(cursor)}}</b><input aria-label="跳到显示时间" type="range" min="0" :max="camera" :value="cursor" @input="drag(+($event.target as HTMLInputElement).value)"><small>战斗 {{clock(now)}}</small></div>
   <div class="keylist">
    <button v-for="{e,i,at:start} in all?symbols:preview" :key="i" @click="seek(i)" :aria-current="i===current?'step':undefined">
     <b>{{i+1}}</b><small>{{clock(start)}}</small><span>{{i&&sequence[i-1].slot!==e.slot?'切 ':''}}{{name(e.slot)}}</span>
     <span>{{e.shortName}}<small v-if="at(e)!==e.shortName"> {{at(e)}}</small></span>
    </button>
   </div>
   <button class="more" @click="all=!all">{{all?'返回当前步骤':'全部 '+sequence.length+' 步'}}</button>
  </article>
  <article>
   <header class="adjust">
    <button @click="scale(-2)" aria-label="缩小">−</button>
    <button @click="align">定位当前</button>
    <button @click="scale(2)" aria-label="放大">＋</button>
    <button @click="$emit('edit')">编辑轴</button>
   </header>
   <div class="rows">
    <div class="actors">
     <button v-for="m in store.team.value" :aria-label="name(m.slot)+'装备'" @click="openPanel('装备',m.slot)">
      <img :src="CHARACTER_MAP.get(m.characterId??'')?.avatarUrl" alt="">
     </button>
    </div>
    <div ref="track" class="strip" @wheel="wheel" tabindex="0" aria-label="四人排轴，可横向移动">
     <div class="tracks" :style="{width:axisWidth+'px'}">
      <small class="mark" v-for="at in markers" :style="{left:zoom*at+'px'}">{{clock(at)}}</small>
      <div class="lane" v-for="m in store.team.value" :key="m.slot">
       <button v-for="r in symbols.filter(x=>x.e.slot===m.slot)" :key="r.i"
        :style="{left:zoom*r.at+'px',width:Math.max(44,r.span*zoom-2)+'px'}" :class="{q:r.e.skillType==='Ultimate'}"
        :aria-pressed="r.i===current" :aria-label="'第'+(r.i+1)+'步 '+r.e.actionName" @click="seek(r.i)">{{laneKey(r.e,r.i,r.span*zoom-2)}}</button>
      </div>
      <i class="now" :style="{left:cursor*zoom+'px'}"></i>
     </div>
    </div>
   </div>
   <small>上方按键表逐步列出同刻动作。蓝色为当前，金色为绝技。</small>
  </article>
  <article class="actual">
   <header><h3>第 {{current+1}} 步 · 命中与资源</h3><button @click="openPanel('装备',detail.e.slot,'book')">看配装</button></header>
   <p>绝技 {{decimal(detail.e.ultBefore)}} → {{decimal(detail.e.ultAfter)}}<span v-if="ACTION_MAP.get(detail.e.actionId)?.ultCost"> · 消耗 {{ACTION_MAP.get(detail.e.actionId)?.ultCost}}</span></p>
   <p>反应釜 {{decimal(detail.e.reactorBefore)}} → {{decimal(detail.e.reactorAfter)}}</p>
   <p v-if="detail.e.reactorPayment">{{detail.e.reactorPayment.characterName}} 支付 {{decimal(detail.e.reactorPayment.before-detail.e.reactorPayment.after)}} 反应釜</p>
   <p v-if="detail.e.ammoSpent">消耗 {{detail.e.ammoSpent}} 发子弹</p>
   <p>动作直伤 {{detail.e.breakdown.expectedDamage.toLocaleString()}} · 谐振 {{detail.resonance.reduce((n,r)=>n+r.damage,0).toLocaleString()}}</p>
   <details @toggle="hitDetail=($event.target as HTMLDetailsElement).open">
    <summary>逐击伤害与脱手归属</summary>
    <template v-if="hitDetail">
     <p v-for="h in detail.e.directHits">显示 {{clock(h.visualTick)}} · 战斗 {{clock(h.tick)}} · {{name(h.sourceSlot??detail.e.slot)}} {{foreground(h.visualTick)==null?'交接同刻':foreground(h.visualTick)===(h.sourceSlot??detail.e.slot)?'前台':'后台'}} · {{h.backgroundEffect??h.sourceName??'直伤'}} {{h.damage}}</p>
     <template v-for="r in detail.resonance"><p v-for="h in r.hits">{{clock(h.visualTick)}} · {{name(r.slot)}} {{r.effectName}} {{h.damage}}</p></template>
    </template>
   </details>
   <h3>当前增益</h3>
   <p v-if="!detail.active.length">起手时无已记录的限时增益</p>
   <p v-for="s in detail.active.slice(0,3)">{{s.name}} · 余 {{clock(s.endTick-detail.e.startTick)}} · {{name(s.sourceSlot)}} {{s.summary}}</p>
   <details v-if="detail.active.length>3">
    <summary>其他 {{detail.active.length-3}} 项</summary>
    <p v-for="s in detail.active.slice(3)">{{s.name}} · 余 {{clock(s.endTick-detail.e.startTick)}} · {{name(s.sourceSlot)}} {{s.summary}}</p>
   </details>
   <details><summary>全轴增益覆盖与冲突</summary>
    <p v-for="r in buffs">{{name(r.s.sourceSlot)}} → {{r.s.targetSlot==='team'?'全队':name(r.s.targetSlot)}} · {{r.s.name}} · {{clock(r.covered)}} / {{clock(tl.totalTicks)}} · {{r.n}} 段</p>
    <p v-for="r in tl.warnings">{{clock(r.tick)}} · {{r.message}}</p>
    <small>同来源重叠区间只计一次。覆盖时长与有效伤害分开计算。</small>
   </details>
  </article>
  <HandoffGuide @jump="(id,tick)=>seek(sequence.findIndex(e=>e.stepId===id),tick)"/>
  <details v-if="old" class="audit"><summary>旧版排轴 · 首个差异</summary>
   <p v-for="(p,i) in old.checks">原轴 {{i+1}} · {{p.eligible?'原时点通过':(p.issue?.step?'第 '+p.issue.step+' 步 · ':'')+(p.issue?.message??'站场条件改变')}}</p>
   <p v-for="r in old.repairs">{{r.method}} · {{r.edits}} 处调整 · {{r.damage!=null?'合法总伤 '+r.damage:'未通过'}}</p>
  </details>
 </section>
 <button v-else @click="$emit('edit')">进入排轴编辑器</button>
</template>
<style scoped>
.coach{display:grid;gap:10px;min-width:0;grid-template-columns:minmax(0,1fr);font-size:1rem;line-height:1.5}
article,.audit{background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:14px;padding:14px;min-width:0}
header,.navline,.controls,.seek,.rows{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
header img,.actors img{width:44px;height:44px;border-radius:9px;object-fit:cover;display:block}
header>div{flex:1}header>button:last-child{margin-left:auto}
h2,h3,p{margin:0}h2{font-size:1.18rem}h3{font-size:1.0625rem}p{margin-top:5px}
small{color:var(--text-secondary);font-size:.875rem}
.upnext{background:var(--accent-soft);padding:10px;border-radius:9px;margin:10px 0}
.upnext b{color:var(--accent)}.good{color:var(--success)}
button,select{min-height:44px;min-width:44px;border:1px solid var(--border-strong);border-radius:9px;background:var(--bg-subtle);color:var(--text-primary);font:inherit;cursor:pointer;padding:6px 10px}
.navline button,.controls button{flex:1;white-space:nowrap}
button.go,button[aria-pressed=true]{background:var(--accent);color:var(--accent-text);border-color:var(--accent)}
.seek input{flex:1;min-width:38px;height:44px;accent-color:var(--accent);max-width:100%}
.keylist button{display:grid;grid-template-columns:2em 3.5em minmax(0,1fr) minmax(0,1.3fr);align-items:center;text-align:left;gap:5px;width:100%;padding:6px 8px;margin-bottom:4px;overflow-wrap:anywhere;border-color:transparent}
.keylist button[aria-current=step]{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
.more{width:100%;background:none;color:var(--accent)}
.rows{flex-wrap:nowrap;gap:3px;align-items:flex-start;margin:8px 0}
.actors{padding-top:29px}.actors button{display:block;height:50px;padding:1px;border:0;background:none}
.strip{overflow-x:auto;min-width:0;flex:1;overscroll-behavior-x:contain}
.tracks{position:relative;min-width:100%;padding-top:29px;overflow:hidden}.mark{position:absolute;top:0;white-space:nowrap}
.lane{position:relative;height:50px;border-bottom:1px solid var(--border-subtle);background:var(--bg-canvas)}
.lane button{position:absolute;top:2px;font-size:.875rem;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:0 3px;border-radius:7px}
.lane .q{color:var(--gold);border-color:currentColor}
.lane button[aria-pressed=true]{z-index:2;color:var(--accent-text);outline:2px solid var(--accent)}
.now{position:absolute;top:0;bottom:0;border-left:2px solid var(--gold);z-index:3;pointer-events:none}
summary{min-height:44px;padding:10px 0;color:var(--accent);cursor:pointer}
.actual,.audit{overflow-wrap:anywhere}.actual h3{margin-top:6px}
@media(max-width:540px){.controls{display:grid;grid-template-columns:repeat(6,1fr)}.controls>button{grid-column:span 2}.controls>select,.controls>button:last-child{grid-column:span 3}.controls>select{width:100%}}
@media(max-width:680px){article{padding:10px}.navline,.controls,.adjust{gap:5px}button,select{font-size:.9375rem;padding-inline:5px}.keylist button{font-size:.9375rem;grid-template-columns:1.6em 3.2em 1fr 1.12fr}}
</style>
