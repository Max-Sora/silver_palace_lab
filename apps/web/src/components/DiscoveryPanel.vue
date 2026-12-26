<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {REVELATION_MAP,MOTIVE_MAP,SUIT_MAP} from '@sp-lab/engine'
import type {FindingSample} from '../storage/presetCatalog'
import {bookSource} from '../storage/legacyEquipment'
const props=defineProps<{samples:FindingSample[]}>()
const emit=defineEmits<{open:[id:string];choose:[id:string]}>()
const kind=ref('book'),a=ref(''),b=ref(''),stage=ref('all'),energy=ref('all')
const label=(k:string)=>{
 const id=k.split('-')[1]
 const def=kind.value==='book'?REVELATION_MAP.get(id):kind.value==='motive'?MOTIVE_MAP.get(id):SUIT_MAP.get(id)
 return (kind.value==='motive'&&def&&'rarity'in def?def.rarity+'★ ':'')+(def?.name||props.samples.map(s=>s.choices[k]?.[0]).find(Boolean)||id)
}
const ids=computed(()=>Array.from(new Set(props.samples.flatMap(s=>Object.keys(s.choices).filter(k=>k.startsWith(kind.value+'-'))))))
watch(ids,v=>{
 stage.value=energy.value='all'
 a.value=v.includes('book-72805175')?'book-72805175':v.includes('motive-12051001')?'motive-12051001':v[0]
 b.value=v.includes('book-72605095')?'book-72605095':v.includes('motive-12051002')?'motive-12051002':v.find(k=>k!==a.value)??''
},{immediate:true})
const selected=computed(()=>props.samples.filter(s=>(stage.value==='all'||Number(stage.value)===s.p)&&(energy.value==='all'||Number(energy.value)===s.start)))
const stats=computed(()=>{
 const rows=selected.value.flatMap(s=>{
  const x=s.choices[a.value]?.[1],y=s.choices[b.value]?.[1]
  return x&&y&&a.value!==b.value?[{s,x,y,d:100*(x/y-1)}]:[]
 }).sort((a,b)=>a.d-b.d)
 const n=rows.length,w=rows.filter(r=>r.d>0).length,l=rows.filter(r=>r.d<0).length
 return {rows,n,w,l,median:n?(rows[Math.floor(n/2)].d+rows[Math.floor((n-1)/2)].d)/2:0}
})
</script>
<template>
<details v-if="samples.length" class="decision-card">
<summary>配装研究发现 · {{samples.length}} 个实装样本</summary>
<div class="strip">
<select aria-label="研究类别" v-model="kind"><option value="book">五星启示</option><option value="motive">动机</option><option value="suit">套装与混搭</option></select>
<select aria-label="研究潜能" v-model="stage"><option value="all">全部潜能</option><option v-for="n in new Set(samples.map(s=>s.p))" :value="String(n)" :key="n">P{{n}}</option></select>
<select aria-label="研究开局" v-model="energy"><option value="all">两种开局</option><option value="100">满能</option><option value="0">零能</option></select>
</div>
<div class="strip"><select v-model="a" aria-label="研究装备 A"><option v-for="k in ids" :key="k" :value="k">{{label(k)}}</option></select> 对
<select v-model="b" aria-label="研究装备 B"><option v-for="k in ids" :key="k" :value="k">{{label(k)}}</option></select>
<button v-if="a" @click="emit('choose',a)">在当前队复核 A</button></div>
<small v-if="kind==='book'&&a">{{bookSource(a.split('-')[1])}}</small>
<p v-if="!stats.n">{{a===b?'请选择不同装备':'没有共同可评分的样本'}}</p>
<template v-else>
<p>{{label(a)}} 相对 {{label(b)}} · {{stats.w}} 胜 {{stats.n-stats.w-stats.l}} 平 {{stats.l}} 负 · 缺 {{selected.length-stats.n}}
 · 中位 {{stats.median.toFixed(2)}}%（{{stats.rows[0].d.toFixed(2)}} ～ {{stats.rows[stats.n-1].d.toFixed(2)}}%）</p>
<small>原装重排后逐队固定轴单换，比较同一队的团队秒伤。混搭是各样本的候选。样本少或差距不足 1% 时仅作参考。</small>
<div class="scroll"><table><thead><tr><th>样本</th><th>A</th><th>B</th><th>差距</th><th>复查</th></tr></thead>
<tbody><tr v-for="r in stats.rows" :key="r.s.id"><td>{{r.s.title}} · {{r.s.start}}%</td><td>{{r.x.toFixed(2)}}</td><td>{{r.y.toFixed(2)}}</td><td>{{r.d.toFixed(2)}}%</td><td><button @click="emit('open',r.s.id)">试用原队</button></td></tr></tbody></table></div>
</template></details>
</template>