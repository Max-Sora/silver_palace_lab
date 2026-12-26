<script setup lang="ts">
import {computed,ref,watch,defineAsyncComponent,nextTick,onBeforeUnmount} from 'vue'
import {CHARACTER_MAP,MOTIVE_MAP} from '@sp-lab/engine'
import {useLabStore} from '../composables/useLabStore'
import {desk,focus,pane,category,enter,backPanel,backToTeams,openPanel,loadError,loading,signature,panels} from '../composables/teamDesk'
import TrialBar from './TrialBar.vue'
import BuildSummary from './BuildSummary.vue'
import JointAdvice from './JointAdvice.vue'
import AxisCoach from './AxisCoach.vue'
import TeamDamage from './TeamDamage.vue'
import {familiarName} from '../storage/teamRank'
import {decimal,signed} from '../storage/gearDisplay'

const Timeline=defineAsyncComponent(()=>import('./TimelineView.vue'))
const Builds=defineAsyncComponent(()=>import('./BuildWorkspaceView.vue'))
const Gear=defineAsyncComponent(()=>import('./WindowGearPanel.vue'))
const Growth=defineAsyncComponent(()=>import('./GrowthView.vue'))
const tiers=ref(true)
const store=useLabStore(),view=store.activePage
const mq=window.matchMedia('(min-width:1120px)')
const large=ref(mq.matches),wide=ref(false),editor=ref(!store.fixedInput.value)
const person=computed(()=>store.team.value[focus.value])
const dps=computed(()=>store.timelineResult.value.totalDamage/(store.fixedInput.value?.totalSeconds||store.timelineResult.value.totalSeconds||1))
const stage=computed(()=>desk.value?.rows[desk.value.index])
const changed=computed(()=>desk.value&&signature()!==desk.value.original)
const compare=computed(()=>large.value&&!wide.value&&!editor.value)
const main=computed(()=>compare.value||pane.value==='看轴')
const right=computed(()=>pane.value==='看轴'?'装备':pane.value)
const tools=ref<HTMLDetailsElement>(),panel=ref<HTMLElement>()
const name=(id?:string|null)=>id?familiarName(id):'空位'
const full=(id:string)=>name(id)+(name(id)!==CHARACTER_MAP.get(id)?.name?'（'+CHARACTER_MAP.get(id)?.name+'）':'')
const sideKey=computed(()=>(desk.value?.route.id??'draft')+'/'+focus.value)
function resized(){large.value=mq.matches}
mq.addEventListener('change',resized)
onBeforeUnmount(()=>mq.removeEventListener('change',resized))
function pick(i:number){openPanel(pane.value==='换装'||pane.value==='养成'?pane.value:'装备',i)}
function edit(){
 editor.value=!editor.value
 openPanel('看轴')
 void nextTick(()=>window.scrollTo(0,0))
}
watch(()=>desk.value?.route.id,()=>{wide.value=false;editor.value=!store.fixedInput.value;if(tools.value)tools.value.open=false})
watch([pane,focus],()=>{if(tools.value)tools.value.open=false})
function next(n:number){const d=desk.value;if(d)void enter(d.rows,d.index+n)}
function restore(){
 const d=desk.value
 if(d&&(!changed.value||confirm('放弃此版本的临时修改，恢复上榜原装与排轴？')))void enter(d.rows,d.index,d.route,undefined,true)
}
const active=computed(()=>store.steps.value.find(s=>s.id===store.selectedStepId.value))
const cursor=computed(()=>((active.value?.startTick??store.cursorTick.value)/10).toFixed(1))
</script>

<template>
<div class="team-desk" :class="{split:compare, editing:editor}" ref="panel">
 <header class="pin">
  <div class="scorebar">
   <button class="back" @click="view==='build'?view='timeline':backPanel()" aria-label="返回上一页">‹ 返回</button>
   <div class="identity">
    <span class="caption">{{desk?.route.label??'草稿'}}<template v-if="changed"> · 试穿</template><template v-else-if="desk?.route.compare&&desk.route.compare!=='stock'"> · 原装</template></span>
    <small v-if="desk&&!store.timelineResult.value.warnings.length&&Math.abs(dps-desk.score)>=.005" :class="dps<desk.score?'neg':'pos'" class="delta">{{signed(dps-desk.score)}}</small>
   </div>
   <strong aria-live="polite" v-if="!store.timelineResult.value.warnings.length">{{decimal(dps)}} <small>DPS</small></strong>
   <strong v-else class="neg">请修正排轴</strong>
   <button :disabled="!store.undoStack.value.length" @click="store.undo()">撤销</button>
   <button v-if="large&&view==='timeline'" @click="wide=!wide" :aria-pressed="wide">{{wide?'并排对比':'全宽查看'}}</button>
   <button v-if="large&&view==='timeline'" @click="edit">{{editor?'返回教学':'排轴编辑器'}}</button>
   <button class="toolkey" @click="tools && (tools.open=!tools.open)" aria-label="队伍版本、分享与保存">•••</button>
  </div>
  <div class="portraits" aria-label="查看队员配装">
   <button v-for="m in store.team.value" :key="m.slot" :aria-label="'查看'+name(m.characterId)+'配装'" :aria-pressed="focus===m.slot" @click="view='timeline';pick(m.slot)">
    <img v-if="m.characterId" :src="CHARACTER_MAP.get(m.characterId)?.avatarUrl" alt="">
    <span>{{name(m.characterId)}}<small>P{{m.constellation}} · R{{m.motiveRefinement}}</small></span>
    <img v-if="m.motiveId" class="weapon" :src="MOTIVE_MAP.get(m.motiveId)?.iconUrl" alt="">
   </button>
  </div>
 </header>
 <details ref="tools" class="options">
  <summary>队伍与版本</summary>
  <div v-if="desk&&stage" class="variants">
   <button @click="backToTeams">返回榜单</button>
   <button :disabled="!desk.index" @click="next(-1)">上队</button>
   <button :disabled="desk.index+1>=desk.rows.length" @click="next(1)">下队</button>
   <button @click="restore">恢复上榜原装</button>
   <button v-for="v in stage.routes" :key="v.id" :aria-pressed="v.id===desk.route.id" @click="enter(desk.rows,desk.index,v)">{{v.label}} · 原装 {{decimal(v.dps)}}</button>
  </div>
  <TrialBar/>
 </details>
 <p class="warn" v-if="loading||loadError" role="status">{{loadError||'正在校验配装与动作…'}}</p>
 <div v-show="view==='timeline'">
  <nav class="sections" aria-label="当前队伍">
   <button v-for="k in panels" :key="k" :aria-pressed="pane===k" @click="openPanel(k)">{{k==='装备'?'配装':k}}</button>
  </nav>
  <div class="body">
   <div v-show="main" class="rail">
    <div class="edit-buttons">
     <button @click="edit">{{editor?'分段教学':'排轴编辑器'}}</button>
     <button @click="view='build'">编辑角色</button>
     <button :aria-expanded="tools?.open" @click="tools&&(tools.open=!tools.open)">版本与分享</button>
    </div>
    <Timeline v-if="editor"/>
    <AxisCoach v-else @edit="edit"/>
   </div>
   <aside v-show="compare||!main">
    <template v-if="person?.characterId">
     <div class="who">
      <b>{{full(person.characterId!)}} <small>P{{person.constellation}} · Lv.{{person.level}}</small></b>
      <button v-if="!compare||pane!=='看轴'" class="time" @click="openPanel('看轴')">回到 {{cursor}}s</button>
      <button v-if="right==='装备'" @click="view='build'">编辑</button>
     </div>
     <template v-if="(compare||!main)&&right==='装备'">
      <JointAdvice v-if="store.fixedInput.value" :key="sideKey" :slot="focus"/>
      <BuildSummary :m="person" interactive/>
     </template>
     <TeamDamage v-if="(compare||!main)&&(right==='贡献'||right==='伤害')" :support="right==='贡献'" />
     <div v-if="right==='养成'&&store.fixedInput.value" class="growth-view" role="group" aria-label="养成对比方式">
      <button :aria-pressed="tiers" @click="tiers=true">逐档收益</button>
      <button :aria-pressed="!tiers" @click="tiers=false">下一级试算</button>
     </div>
     <KeepAlive :max="10">
      <Growth v-if="right==='养成'&&tiers&&store.fixedInput.value" :key="sideKey+'/tiers'" :embedded-slot="focus" />
      <Gear v-else-if="(compare||!main)&&(right==='换装'||right==='养成')&&store.fixedInput.value"
        :key="sideKey+'/'+right" :slot="focus" :focus-gear="right==='养成'?'growth':category"/>
     </KeepAlive>
     <button v-if="!store.fixedInput.value&&(right==='换装'||right==='养成')" @click="view='build'">在配装中创建固定窗口副本</button>
    </template>
    <button v-else @click="view='build'">选择队员</button>
   </aside>
  </div>
 </div>
 <Builds v-if="view==='build'"/>
</div>
</template>

<style scoped>
.growth-view{display:flex;gap:8px;margin:10px 0}
.growth-view button{font-size:1rem;min-height:44px;flex:1}
.growth-view button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
.team-desk{min-width:0;font-size:1rem;line-height:1.5;font-variant-numeric:tabular-nums;--pin-bg:var(--bg-canvas);padding-bottom:max(22px,env(safe-area-inset-bottom))}
.team-desk :deep(button),.team-desk :deep(summary){cursor:pointer}
.team-desk :deep(button:disabled){cursor:not-allowed;opacity:.55}
.team-desk :deep(:focus-visible){outline:3px solid var(--accent);outline-offset:2px}
.team-desk :deep(small){font-size:.875rem}
button{border:1px solid var(--border-strong);background:var(--bg-surface);color:var(--text-primary);border-radius:10px;padding:6px 12px;min-width:44px;min-height:44px;font:inherit}
button:hover{background:var(--bg-hover)}
button[aria-pressed=true]{background:var(--accent-soft);color:var(--accent);border-color:var(--accent);font-weight:650}
.pin{position:sticky;top:0;z-index:24;padding:4px 0 6px;background:var(--pin-bg);border-bottom:1px solid var(--border-subtle)}
.scorebar,.portraits,.sections,.variants,.edit-buttons,.who{display:flex;align-items:center;gap:8px}
.scorebar{justify-content:space-between;line-height:1.15}
.scorebar strong{white-space:nowrap;font-size:1.52rem;letter-spacing:-.02em;line-height:1.4}
.scorebar .caption{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.identity{display:flex;flex-direction:column;justify-content:center;min-width:0;text-align:center;line-height:1.35}
.delta{font-variant-numeric:tabular-nums;white-space:nowrap}
.team-desk :deep(button),.team-desk :deep(summary),.team-desk :deep(select){scroll-margin-top:148px}
.scorebar .pos{color:var(--success)}.neg,.warn{color:var(--danger)}
.portraits{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:6px}
.portraits button{display:flex;align-items:center;justify-content:center;gap:10px;padding:4px;line-height:1.3;text-align:left}
.portraits img{width:44px;height:44px;border-radius:9px;object-fit:cover}
.portraits img.weapon{width:60px;object-fit:contain;border-radius:4px}
.portraits small{color:var(--text-secondary);display:block;font-weight:400}
.options>summary{display:none}
.options[open]{padding:10px 0}
.variants,.edit-buttons{flex-wrap:wrap;margin-bottom:8px}
.sections{margin:8px 0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));background:var(--bg-surface);padding:3px;border:1px solid var(--border-subtle);border-radius:12px}
.sections button{border-color:transparent;white-space:nowrap;padding:4px;font-weight:600;color:var(--text-secondary)}
.sections button[aria-pressed=true]{color:var(--accent);background:var(--accent-soft);border-color:var(--accent)}
.split .body{display:grid;grid-template-columns:minmax(0,55fr) minmax(500px,45fr);align-items:start;gap:16px}
.rail,aside,.body{min-width:0}
.who{padding:0 0 8px}.who b{font-size:1.15rem;flex:1}.who small{font-weight:400;color:var(--text-secondary)}
.time{color:var(--accent)}
@media(min-width:1120px){.edit-buttons{display:none}}
@media(max-width:1119px){
 .team-desk{padding-top:0}
 .pin{padding-top:max(4px,env(safe-area-inset-top));container:team-head / inline-size}
 .scorebar,.portraits,.sections{gap:4px}
 .scorebar button,.sections button{padding-inline:6px}
 .edit-buttons{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px}
 .edit-buttons button{padding:4px 1px;font-size:.9375rem}
 .scorebar .identity{flex:1}
}
@media(max-width:720px){
 .portraits button{gap:5px}.portraits .weapon{display:none}
 .portraits button,.scorebar button{font-size:.875rem}
 .scorebar strong{font-size:1.375rem}
 .portraits img{width:40px;height:40px}
}
@media(max-width:520px){
 .scorebar .caption{display:block;font-size:.875rem;text-align:center;white-space:normal;text-wrap:balance;overflow-wrap:anywhere}
 .identity:has(.delta){flex-basis:74px;font-weight:500}
 .scorebar:has(.delta) strong small{display:none}
 .scorebar:has(.delta) strong:after{content:" DPS";font-size:.875rem}
 .scorebar strong small{font-size:.875rem}
 .portraits button{flex-direction:column;padding:3px;line-height:1.24;gap:2px}
 .portraits small{display:none}
 .sections{gap:2px;margin:4px 0 8px}
 .sections button{font-size:.9375rem;padding:2px 0}
 .delta{overflow-wrap:anywhere;margin-right:0}
 .scorebar{flex-wrap:wrap;column-gap:2px}
 .scorebar strong{margin:0 2px 0 auto}
 .scorebar .toolkey{letter-spacing:-1px}
}
@media(max-width:385px){.scorebar:has(.delta) strong:after{content:none}.scorebar .delta{font-size:.875rem}.back{padding:3px}}
/* Respond to both available width and the player's font size. */
@container team-head (max-width:22.5rem) {
 .scorebar button{min-width:44px;padding-inline:2px}
 .scorebar strong{font-size:max(22px,1.18rem);text-align:center}
 .scorebar strong small,.scorebar:has(.delta) strong small{display:block}
 .scorebar:has(.delta) strong:after{content:none}
 .scorebar .delta{font-size:.875rem;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
}
</style>
