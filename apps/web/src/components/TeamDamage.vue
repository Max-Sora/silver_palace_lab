<script setup lang="ts">
import {computed}from 'vue'
import {CHARACTER_MAP,reviewRotation,withoutOutgoing,summarizeRotation}from '@sp-lab/engine'
import {useLabStore}from '../composables/useLabStore'
import {focus,openPanel}from '../composables/teamDesk'
import {decimal,signed,who}from '../storage/gearDisplay'
import {clock,skillBuckets}from '../storage/teaching'

const props=defineProps<{support:boolean}>()
const store=useLabStore(),tl=store.timelineResult
const current=computed(()=>store.team.value[focus.value])
const split=computed(()=>summarizeRotation(store.team.value,tl.value))
const buckets=computed(()=>skillBuckets(tl.value,props.support?focus.value:undefined))
const total=computed(()=>buckets.value.reduce((n,x)=>n+x.damage,0))
const share=(n:number,d:number)=>decimal(d?n*100/d:0)+'%'
const seconds=computed(()=>store.fixedInput.value?.totalSeconds||tl.value.totalSeconds||1)
const change=computed(()=>{
 const x=store.fixedInput.value
 if(!props.support||!x||tl.value.warnings.length)return
 const r=withoutOutgoing(focus.value,undefined,()=>reviewRotation(x,store.formulaConfig.value))
 if(r.issue)return {problem:r.issue.message}
 const team=tl.value.totalDamage-r.timeline.totalDamage
 const personal=(tl.value.slotDamage[focus.value]??0)-(r.timeline.slotDamage[focus.value]??0)
 const effects=x.team.filter(b=>b.slot!==focus.value).map(m=>({m,n:(tl.value.slotDamage[m.slot]??0)-(r.timeline.slotDamage[m.slot]??0)}))
 return {team,personal,effects}
})
</script>
<template>
 <section class="damage">
  <h3>{{support?who(current)+' · 外部联动':'全队伤害构成'}}</h3>
  <template v-if="support">
   <p>本人 {{decimal((tl.slotDamage[focus]??0)/seconds)}} DPS · 含本人触发的谐振。</p>
   <p v-if="change?.problem" class="neg">关掉联动后原轴中断，不能计零。{{change.problem}}</p>
   <template v-else-if="change?.team!=null">
    <p>队友合计 <b>{{signed((change.team-change.personal!)/seconds)}} DPS</b> · 全队 {{signed(change.team/seconds)}} DPS</p>
    <div class="stat" v-for="r in change.effects">
     <img :src="CHARACTER_MAP.get(r.m.characterId??'')?.avatarUrl" alt="">
     <span>{{who(r.m)}}</span><b>{{signed(r.n/seconds)}} DPS</b>
    </div>
   </template>
   <small>同轴关闭已建模的对外效果，不能与个人输出直接相加。换人重排另计，零差值不代表没有辅助能力。</small>
   <details><summary>增益来源与时间</summary>
    <p v-for="b in tl.buffSpans.filter(s=>s.sourceSlot===focus)">{{clock(b.startTick)}}–{{clock(Math.min(tl.totalTicks,b.endTick))}} · {{b.name}} {{b.summary}}</p>
   </details>
  </template>
  <template v-else>
   <p>总伤害 <b>{{tl.totalDamage.toLocaleString()}}</b></p>
   <p>直伤 {{tl.directDamage.toLocaleString()}} · 谐振 {{tl.resonanceDamage.toLocaleString()}}（{{tl.resonanceCount}} 次）</p>
   <button v-for="m in store.team.value.filter(b=>b.characterId)" @click="openPanel('贡献',m.slot)" class="stat">
    <img :src="CHARACTER_MAP.get(m.characterId!)?.avatarUrl" alt="">
    <span>{{who(m)}}<small>站场 {{split.members.find(a=>a.id===m.characterId)?.fieldSeconds.toFixed(1)??'—'}}s</small></span>
    <b>{{decimal((tl.slotDamage[m.slot]??0)/seconds)}} DPS<small>{{share(tl.slotDamage[m.slot]??0,tl.totalDamage)}} · 辅助贡献 ›</small></b>
   </button>
  </template>
  <h3>按伤害来源</h3>
  <div v-for="r in buckets" class="bucket">
   <span>{{r.label}} · {{share(r.damage,total)}}</span><b>{{r.damage.toLocaleString()}}</b>
   <i :style="{width:share(r.damage,total)}"></i>
  </div>
  <p v-if="total!==(support?tl.slotDamage[focus]:tl.totalDamage)" class="neg">分项与总伤害存在差异，暂不作为分项结论。</p>
  <small>谐振独立汇总，直伤按实际发出者分配。</small>
 </section>
</template>
<style scoped>
.damage{min-width:0;background:var(--bg-surface);border-radius:14px;border:1px solid var(--border-subtle);padding:14px}
h3{font-size:1.125rem;margin:8px 0}p{margin:8px 0}.stat,.bucket{display:flex;align-items:center;gap:10px;justify-content:space-between;text-align:left;padding:8px 0;border:0;border-bottom:1px solid var(--border-subtle);color:inherit;background:none;width:100%;font:inherit}
.stat img{width:42px;height:42px;border-radius:8px}.stat span{flex:1}.stat b{text-align:right}.bucket{position:relative;margin-bottom:6px}.bucket i{position:absolute;bottom:-1px;left:0;height:3px;background:var(--accent);border-radius:2px}
small{display:block;color:var(--text-secondary);font-size:.875rem;font-weight:400}.neg{color:var(--danger)}
summary{min-height:44px;color:var(--accent);padding:10px 0}
</style>
