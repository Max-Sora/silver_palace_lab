<script setup lang="ts">
import {computed}from 'vue'
import {GEAR_MAP}from '@sp-lab/engine'
import type { Original } from '../storage/presetCatalog'
import {decimal,motive,revelation}from '../storage/gearDisplay'
import {familiarName}from '../storage/teamRank'
const props=defineProps<{ record: Original }>()
const saved=computed(()=>{
 const input=props.record.team
 if(!Array.isArray(input))return []
 return input.flatMap(m=>{
   if(!m?.id||!Array.isArray(m.parts))return []
   const slots=m.parts.map((x:unknown,i:number)=>(GEAR_MAP.get(String(x))?.name??'原件 '+x)+(m.refine?.[i]!=null?' +'+m.refine[i]:''))
   return [{
     actor:familiarName(String(m.id)),p:m.psyche,book:revelation(String(m.book))?.name??(m.book?'旧启示 '+m.book:'无启示'),
     motivation:motive(String(m.weapon))?.name??(m.weapon?'旧动机 '+m.weapon:'无动机'),rank:m.rank,
     slots:slots.join('、'),notes:Array.isArray(m.notes)?m.notes.filter(Boolean).length:undefined
   }]
 })
})
</script>
<template>
  <div class="record">
    <strong>历史原档 · 只读</strong> {{ record.reason }} <strong v-if="record.dps!=null">旧版 {{ decimal(record.dps) }} DPS</strong>
    <details v-if="saved.length">
     <summary>当时的配装 · 按存档顺序</summary>
     <div v-for="m in saved" :key="m.actor">
      <b>{{m.actor}} <template v-if="m.p!=null">P{{m.p}}</template> · {{m.motivation}} <template v-if="m.rank">R{{m.rank}}</template></b>
      <p>{{m.book}} <template v-if="m.notes!=null">· {{m.notes}} 条附记</template><br>{{m.slots}}</p>
     </div>
    </details>
    <details v-for="(path,i) in record.paths ?? [record.actions ?? []]" :key="i" :open="i===0">
      <summary>原轴 {{ i+1 }} · {{ path.length }} 步 · 原始动作键与毫秒时间</summary>
      <ol><li v-for="([ms,key],j) in path" :key="j">{{ ms }} ms　{{ key }}</li></ol>
    </details>
    <details><summary>原始配置与完整记录</summary><pre>{{ JSON.stringify(record,null,2) }}</pre></details>
  </div>
</template>
<style scoped>
.record { background:var(--bg-subtle); padding:12px; font-size:1rem;overflow-wrap:anywhere; border-radius:10px; line-height:1.8 }
ol,pre { overflow:auto; max-height:280px; padding-left:32px; font-variant-numeric:tabular-nums }
summary { cursor:pointer;min-height:44px;padding-block:8px; color:var(--accent) }
</style>
