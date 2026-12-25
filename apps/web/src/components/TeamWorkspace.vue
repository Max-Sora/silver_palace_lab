<script setup lang="ts">
import {computed,ref,watch,defineAsyncComponent,nextTick} from 'vue'
import {CHARACTER_MAP,MOTIVE_MAP,SUIT_MAP,reviewRotation,withoutOutgoing}from '@sp-lab/engine'
import {useLabStore} from '../composables/useLabStore'
import {desk,focus,pane,enter,backToTeams,loadError,loading,signature} from '../composables/teamDesk'
import TrialBar from './TrialBar.vue'
import BuildSummary from './BuildSummary.vue'
const Timeline=defineAsyncComponent(()=>import('./TimelineView.vue'))
const Builds=defineAsyncComponent(()=>import('./BuildWorkspaceView.vue'))
const Gear=defineAsyncComponent(()=>import('./WindowGearPanel.vue'))
const store=useLabStore(),view=store.activePage
const wide=ref(false),collapsed=ref(false),size=ref(420),height=ref(335)
const person=computed(()=>store.team.value[focus.value])
const dps=computed(()=>store.timelineResult.value.totalDamage/(store.fixedInput.value?.totalSeconds||store.timelineResult.value.totalSeconds||1))
const fmt=(v:number)=>v.toLocaleString('zh-CN',{maximumFractionDigits:2})
const stage=computed(()=>desk.value?.rows[desk.value.index])
const tabs=['装备','换装','动作','养成','贡献'] as const
const changed=computed(()=>desk.value&&signature()!==desk.value.original)
const act=computed(()=>store.steps.value.find(s=>s.id===store.selectedStepId.value))
const result=computed(()=>store.timelineResult.value.events.find(e=>e.stepId===act.value?.id))
const lost=computed(()=>{
 const x=store.fixedInput.value
 if(!x)return '需固定窗口'
 const r=withoutOutgoing(focus.value,undefined,()=>reviewRotation(x,store.formulaConfig.value))
 return r.issue?r.issue.message:fmt(dps.value-r.timeline.totalDamage/x.totalSeconds)+' DPS'
})
function pick(i:number){focus.value=i;collapsed.value=false;wide.value=false;if(pane.value!=='换装')pane.value='装备'}
watch(()=>store.selectedStepId.value,()=>{if(act.value&& !loading.value)focus.value=act.value.slot})
watch(focus,()=>{collapsed.value=false})
watch(()=>desk.value?.route.id,()=>{wide.value=false;collapsed.value=false})
function move(e:PointerEvent){
 if(!e.buttons)return
 const rect=(e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
 size.value=Math.min(rect.width*.62,Math.max(316,rect.right-e.clientX))
 height.value=Math.min(rect.height*.69,Math.max(140,rect.bottom-e.clientY))
}
function next(n:number){const d=desk.value;if(d)void enter(d.rows,d.index+n)}
function restore(){
 const d=desk.value
 if(d&&(!changed.value||confirm('放弃此版本的临时修改，恢复榜单原方案？')))void enter(d.rows,d.index,d.route,undefined,true)
}
const side=ref<HTMLElement>()
watch([pane,focus],()=>nextTick(()=>{if(side.value)side.value.scrollTop=0}))
</script>
<template>
<div class="team-desk">
 <div class="head">
  <button class="btn btn-sm" @click="desk?backToTeams():view='teams'">‹ 返回榜单</button>
  <template v-if="desk">
   <button class="btn btn-sm" :disabled="!desk.index" @click="next(-1)">上队</button>
   <button class="btn btn-sm" :disabled="desk.index+1>=desk.rows.length" @click="next(1)">下队</button>
  </template>
  <strong>{{fmt(dps)}} DPS</strong>
  <small v-if="desk">{{changed?'我的试算':desk.route.label}} · {{dps>=desk.score?'+':''}}{{fmt(dps-desk.score)}}</small>
  <button class="btn btn-sm" @click="store.undo()">撤销</button>
  <button class="btn btn-sm" v-if="desk" @click="restore">恢复原方案</button>
  <button class="btn btn-sm" @click="view=view==='timeline'?'build':'timeline'">{{view==='build'?'返回同屏':'完整配装'}}</button>
  <button v-if="view==='timeline'" class="btn btn-sm" @click="wide=!wide">{{wide?'同屏':'全宽轴'}}</button>
 </div>
 <div v-if="desk&&stage" class="routes">
   <button class="btn btn-sm" v-for="v in stage.routes" :key="v.id" :aria-pressed="v.id===desk.route.id" @click="enter(desk.rows,desk.index,v)">{{v.label}} · {{fmt(v.dps)}}</button>
 </div>
 <div v-if="loading||loadError" role="status">{{loadError||'正在校验配装与动作…'}}</div>
 <TrialBar/>
 <div v-if="view==='timeline'&&!wide" class="portraits">
  <button v-for="m in store.team.value" :key="m.slot" :aria-pressed="m.slot===focus" @click="pick(m.slot)">
   <img v-if="m.characterId" :src="CHARACTER_MAP.get(m.characterId)?.avatarUrl" alt="">
   <span>{{CHARACTER_MAP.get(m.characterId??'')?.name??'空位'}} <small>P{{m.constellation}} R{{m.motiveRefinement}}</small></span>
   <img v-if="m.motiveId" :src="MOTIVE_MAP.get(m.motiveId)?.iconUrl" alt="">
   <img v-if="m.suitId" :src="SUIT_MAP.get(m.suitId)?.iconUrl" alt="">
  </button>
 </div>
 <div v-show="view==='timeline'" class="split" :class="{wide,collapsed}" :style="{'--side':size+'px','--drawer':height+'px'}">
  <div class="rail"><Timeline v-if="view==='timeline'||desk"/></div>
  <div v-if="!wide" class="grip" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="move"></div>
  <aside v-if="!wide" ref="side">
   <nav><button v-for="k in tabs" :aria-pressed="pane===k" @click="pane=k;collapsed=false">{{k}}</button><button @click="collapsed=!collapsed">{{collapsed?'展开':'收起'}}</button></nav>
   <section v-if="!collapsed&&person?.characterId" class="side-content">
    <b>{{CHARACTER_MAP.get(person.characterId)?.name}} · {{fmt((store.timelineResult.value.slotDamage[focus]??0)/(store.fixedInput.value?.totalSeconds||store.timelineResult.value.totalSeconds||1))}} DPS</b>
    <template v-if="pane==='装备'">
     <button class="btn btn-primary" @click="pane='换装'">看换装</button>
     <BuildSummary :m="person"/>
    </template>
    <template v-else-if="pane==='贡献'">
     <p>固定轴合并关闭对外联动的团队差值 · {{lost}}</p>
     <p v-for="x in store.timelineResult.value.buffSpans.filter(x=>x.sourceSlot===focus)">{{x.name}} · {{x.startTick/10}}–{{Math.min(x.endTick,store.timelineResult.value.totalTicks)/10}} 秒</p>
    </template>
    <template v-else-if="pane==='动作'">
     <p v-if="result">{{result.actionName}} · {{result.startTick/10}} 秒 · 伤害 {{fmt(result.breakdown.expectedDamage)}}</p><p v-else>点选时间轴上的动作</p>
     <button class="btn" @click="wide=true">查看完整动作与资源</button>
    </template>
    <Gear v-else-if="store.fixedInput.value" :key="(desk?.route.id??'draft')+focus" :slot="focus" :focus-gear="pane==='养成'?'growth':'motive'"/>
    <button v-else class="btn" @click="view='build'">进入普通配装 · 可另建固定窗副本</button>
   </section>
   <p v-else-if="!collapsed">请在完整配装中选择角色</p>
  </aside>
 </div>
 <Builds v-if="view==='build'"/>
</div>
</template>
<style scoped>
.team-desk{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
.head,.routes,.portraits,aside nav{display:flex;align-items:center;gap:6px;overflow:auto;white-space:nowrap;scrollbar-width:thin}
.head>* , .routes>*,aside nav>*{flex-shrink:0}
.head strong{font-size:19px;color:var(--accent,#2678bb);font-variant-numeric:tabular-nums}
.portraits button,aside nav button{display:flex;align-items:center;gap:5px;border:1px solid transparent;border-radius:8px;padding:6px;background:var(--bg-subtle);color:inherit;cursor:pointer}
.portraits button{flex:1;justify-content:center}
.portraits img{height:26px;width:26px;object-fit:contain}
.portraits img:first-child{width:34px;height:34px;border-radius:50%}
[aria-pressed=true]{background:#285e97!important;color:white!important}
.split{display:grid;grid-template-columns:minmax(0,1fr) 9px minmax(0,var(--side));min-width:0;height:max(440px,calc(100dvh - 292px))}
.split.wide{display:block;height:auto}
.rail,aside{overflow:auto;min-width:0;min-height:0;overscroll-behavior:contain;scrollbar-width:thin}
.grip{cursor:ew-resize;background:linear-gradient(90deg,transparent 35%,#8593aa66 36% 64%,transparent 65%);touch-action:none}
aside nav{position:sticky;top:0;background:var(--bg-subtle);z-index:4;padding:5px;border-radius:8px}
.side-content{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;padding:10px;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.split:not(.wide) :deep(.timeline-shell){display:flex;flex-direction:column;gap:8px}
.split:not(.wide) :deep(.timeline-workspace-2col){display:block;order:-1}
.split:not(.wide) :deep(.timeline-workspace-2col > :not(.track-panel)){display:none}
.split:not(.wide) :deep(.track-panel){padding:6px;min-width:0}
.split:not(.wide) :deep(.toolbar){flex-wrap:nowrap;overflow:auto;max-width:100%}
.split:not(.wide) :deep(.toolbar-group){flex-shrink:0}
:deep([data-focus=true]){box-shadow:inset 3px 0 #3795e3}
:deep(.trial-bar){margin:0;max-height:55px;overflow:auto;padding:5px;font-size:12px}
@media(max-width:1040px){
 .split:not(.wide){grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(185px,1fr) 10px minmax(0,min(var(--drawer),48%));height:max(450px,calc(100dvh - 275px))}
 .split.collapsed{grid-template-rows:minmax(0,1fr) 8px 44px}
 .grip{cursor:ns-resize;background:linear-gradient(transparent 30%,#8593aa66 30% 65%,transparent 65%)}
 .portraits img:not(:first-child),.portraits small{display:none}
 .portraits button{font-size:12px;padding:4px;flex-direction:column}
 .portraits img:first-child{width:24px;height:24px}
 .head strong{font-size:15px}
}

@media(max-width:1040px){
 .split:not(.wide) :deep(.track-row),.split:not(.wide) :deep(.track-lane),.split:not(.wide) :deep(.char-status-cell){height:66px;min-height:66px}
 .split:not(.wide) :deep(.track-lane){--action-bar-top:17px;--action-bar-height:36px}
 .split:not(.wide) :deep(.cs-gauge-row:not(:nth-child(2))){display:none}
 .split:not(.wide) :deep(.cs-top){margin-bottom:1px}
 .split:not(.wide) :deep(.stepper){display:none}
 .split:not(.wide) :deep(.toolbar){margin:0;padding:2px}
 .split:not(.wide) :deep(.char-status-cell){padding-block:2px}
 :deep(.trial-bar .context){display:none}
 :deep(.trial-bar),:deep(.trial-bar .tools){display:flex;flex-wrap:nowrap;white-space:nowrap;overflow:auto}
 :deep(.trial-bar button){flex-shrink:0}
 :deep(.trial-bar .tools button:last-child[title]){display:none}
 .head small{display:none}
 .head strong{font-size:14px}
 .split:not(.wide){height:max(404px,calc(100dvh - 285px));grid-template-rows:minmax(190px,1fr) 9px min(var(--drawer),38%)}
 .split.collapsed{grid-template-rows:minmax(0,1fr) 8px 44px}
}
</style>