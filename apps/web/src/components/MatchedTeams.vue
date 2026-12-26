<script setup lang="ts">
import {computed,ref,shallowRef,onMounted,watch} from 'vue'
import {readBlock,type Board} from '../storage/rosterBoard'
import {compareTimes,type TimingTrial} from '../storage/timingTrial'
import {CHARACTER_MAP} from '@sp-lab/engine'
import {familiarName as label,type HomeRow,type RankMode,type Ranked} from '../storage/teamRank'
import {decimal,signed} from '../storage/gearDisplay'
import {pairs,summarize,studies,stages,expected,readPairView,pairParams,type PairView,type Method}from '../storage/pairedTeams'
const props=defineProps<{board?:Board;pool:string[];data:HomeRow[];opening:number;slug:string;initial?:PairView;linkParams?:URLSearchParams}>()
const emit=defineEmits<{close:[];change:[view:PairView];opening:[value:0|100]}>()
const el=ref<HTMLDialogElement>()
const preset=props.initial??readPairView(props.linkParams??new URLSearchParams(),props.pool,props.slug)
const study=ref(preset.compare),axis=ref<Method>(preset.route),mode=ref<RankMode>(preset.stage)
const limit=ref(8),match=ref(preset.partner),filter=ref(preset.result)
const view=computed<PairView>(()=>({compare:study.value,route:axis.value,stage:mode.value,partner:match.value,result:filter.value}))
const permalink=computed(()=>'?' + pairParams(view.value,props.opening))
watch(view,v=>emit('change',v),{immediate:true,flush:'post'})
const result=computed(()=>{
 try{return {rows:pairs(props.data,study.value,axis.value,mode.value,props.opening)}}
 catch(e){return {rows:[],error:String(e)}}
})
const selected=computed(()=>result.value.rows.filter(t=>!match.value||t.team.includes(match.value)))
const size=computed(()=>expected(props.pool))
const timingOpen=ref(false),clock=shallowRef<TimingTrial>(),clockError=ref('')
const key=computed(()=>axis.value==='best'&&props.board?.timing?.[props.opening]||'')
const local=new Map<string,TimingTrial>()
watch([key,timingOpen],async([k,open],_,cleanup)=>{
 clock.value=undefined
 clockError.value=''
 if(!k||!open)return
 const cancel=new AbortController()
 cleanup(()=>cancel.abort())
 try{
   const source=local.get(k)??await readBlock<TimingTrial>('recommend',k,cancel.signal)
   if(cancel.signal.aborted)return
   local.set(k,source)
   clock.value=source
 }catch{if(!cancel.signal.aborted)clockError.value='读取失败，请收起后重试。'}
})
const timing=computed(()=>{
 if(!timingOpen.value||!key.value||!clock.value||!props.board)return
 try{return compareTimes(clock.value,props.board,props.opening,study.value,mode.value,selected.value)}
 catch{return}
})
const compareRow=(k:string[])=>timing.value?.scores.get(k.join('/'))
const totals=computed(()=>summarize(selected.value)),single=computed(()=>summarize(selected.value,true))
const filtered=computed(()=>selected.value.filter(r=>{
 switch(filter.value){
  case 'flips':return r.flipped
  case 'fragile':return r.fragile
  case 'c':return r.delta>0
  case 'd':return r.delta<0
  default:return true
 }
}).sort((a,b)=>Number(b.fragile)-Number(a.fragile)||Number(b.flipped)-Number(a.flipped)||Math.abs(a.delta)-Math.abs(b.delta)))
const partners=computed(()=>props.pool.filter(v=>v!=='1501'&&v!=='1001'))
const link=({r,alt}:Ranked)=>'?lineup='+r.id+'&opening='+props.opening+'&axis='+(alt?'advanced':'regular')+(mode.value==='stock'?'':'&gear='+mode.value)
watch([study,mode,axis,match,filter],()=>{limit.value=8})
watch(mode,()=>{filter.value='all'})
onMounted(()=>el.value?.showModal())
function download(){
 const name=studies.find(s=>s.id===study.value)!.name
 const rows=[['档位','开局充能','手法','配装规则','共同队友','灰姑娘总伤','侦探总伤','灰减侦DPS','单份灰减侦DPS','比原装翻转','对叠加敏感','灰姑娘入口','侦探入口'],
 ...filtered.value.map(r=>[name,props.opening,axis.value,stages[mode.value],r.team.map(label).join(' / '),r.c.damage,r.d.damage,
 (r.delta/60).toFixed(2),r.solo==null?'':(r.solo/60).toFixed(2),r.flipped?'是':'否',r.fragile?'是':'否',
 new URL(link(r.c.path),document.baseURI).href,new URL(link(r.d.path),document.baseURI).href])]
 const data=rows.map(r=>r.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\r\n')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv;charset=utf-8'}))
 a.download=study.value+'-'+props.opening+'-'+axis.value+'-'+mode.value+'.csv'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
</script>
<template>
 <dialog ref="el" class="match" @close="emit('close')" aria-labelledby="matched-title">
  <header><h2 id="matched-title">同队友对照</h2><button @click="el?.close()">关闭</button></header>
  <div class="compare-actions">
   <div class="energy" role="group" aria-label="对照开局">
    <button v-for="start in ([100,0] as const)" :key="start" :aria-pressed="opening===start"
      @click="emit('opening',start)">{{start?'满能':'零能'}}</button>
   </div>
   <a :href="permalink" target="_blank" rel="noopener" aria-label="在新标签页打开当前对照链接">对照链接 ↗</a>
  </div>
  <p>同三名队友，分别配装排轴 · 单体 60 秒</p>
  <div class="group">
   <select aria-label="对照档位" v-model="study"><option v-for="s in studies" :value="s.id" :key="s.id">{{s.name}}</option></select>
   <select aria-label="对照配装" v-model="mode"><option v-for="(t,k) in stages" :key="k" :value="k">{{t}}</option></select>
   <select aria-label="对照手法" v-model="axis"><option value="best">两轴取高</option><option value="regular">常规</option><option value="advanced">进阶</option></select>
   <select aria-label="共同队友" v-model="match"><option value="">所有队友</option><option v-for="id in partners" :key="id" :value="id">{{label(id)}}</option></select>
  </div>
  <p v-if="result.error" role="alert">{{result.error}}</p>
  <p v-else-if="result.rows.length!==size">本条件可对照 {{result.rows.length}} / {{size}} 组，缺少对应轴的组合不计胜负。</p>
  <section v-if="totals.n" class="balance">
    <div class="sides">
      <img :src="CHARACTER_MAP.get('1501')?.avatarUrl" alt="">
      <div>灰姑娘胜<b class="cw">{{totals.wins}}</b></div>
      <small>{{totals.n}} 组<br>{{totals.ties}} 平</small>
      <div>侦探胜<b class="dw">{{totals.losses}}</b></div>
      <img :src="CHARACTER_MAP.get('1001')?.avatarUrl" alt="">
    </div>
    <div class="bar" aria-hidden="true"><i :style="{width:100*totals.wins/totals.n+'%'}"></i><i :style="{width:100*totals.losses/totals.n+'%'}"></i></div>
    <p>灰姑娘减侦探 · 差值中位数 <b class="gap">{{signed(totals.mid!)}} DPS</b></p>
    <div class="sensitivity" v-if="selected.some(r=>r.c.effect||r.d.effect)">
      <strong>同名团队增益能否叠加，实机待核</strong>
      <p>保持胜出配装和按键不变，仅保留最强一本的团队效果，灰姑娘 {{single.wins}} 胜、侦探 {{single.losses}} 胜、{{single.ties}} 平<span v-if="single.n!==totals.n">，{{totals.n-single.n}} 组未计分</span>。未重新选装。</p>
    </div>
    <div v-if="key" class="clock-study">
     <button :aria-expanded="timingOpen" @click="timingOpen=!timingOpen">{{timingOpen?'收起':'查看'}}侦探蓄力 E 计时对照</button>
     <template v-if="timingOpen">
      <p>主榜按 2.4 秒计算。对照按上游新计时 2.0 秒独立重算。两种手法取高，未开启进攻辅助。实机时点待核，结果不计入主榜。</p>
      <p class="clock-totals" v-if="timing" :data-count="timing.totals.n"><b>新计时</b> · 灰姑娘 {{timing.totals.wins}} 胜、侦探 {{timing.totals.losses}} 胜、{{timing.totals.ties}} 平。{{timing.totals.changed}} 组胜负变化。</p>
      <p role="status" v-else>{{clockError||(clock?'版本或对照分数不一致，已停止展示。':'正在读取对照…')}}</p>
     </template>
    </div>
  </section>
  <div class="list-tools">
   <select aria-label="胜负筛选" v-model="filter">
    <option value="all">全部结果</option><option value="c">灰姑娘胜</option><option value="d">侦探胜</option>
    <option v-if="mode!=='stock'" value="flips">相对原装翻转</option><option value="fragile">只算一本后翻转</option>
   </select>
   <span>{{filtered.length}} 组</span><button :disabled="!filtered.length" @click="download">导出 CSV</button>
  </div>
  <p v-if="!filtered.length">没有符合条件的组合。可切换手法或队友。</p>
  <p v-else>优先展示胜负受叠加影响的队伍。点分数可在新标签查看原队与推荐。</p>
  <article v-for="r in filtered.slice(0,limit)" :key="r.c.stock.id">
   <div class="names">{{r.team.map(label).join(' · ')}}<span v-if="r.flipped">相对原装翻转</span></div>
   <div class="scores">
    <a v-for="side in [r.c,r.d]" :key="side.stock.id" :href="link(side.path)" target="_blank" rel="noopener">
     {{label(side.stock.leader)}} · {{mode==='paired'?'原轴':''}}{{side.path.alt?'进阶':'常规'}}
     <b>{{decimal(side.damage/60)}} ↗</b>
    </a>
   </div>
   <div v-if="compareRow(r.team)" class="clock-row">新计时 DPS · 灰 {{decimal(compareRow(r.team)!.c/60)}} / 侦 {{decimal(compareRow(r.team)!.d/60)}}<b v-if="compareRow(r.team)!.changed"> · 胜负变化</b></div>
   <div>灰减侦 {{signed(r.delta/60)}} DPS<template v-if="r.c.effect||r.d.effect"> · 单份 {{r.solo==null?'未计分':signed(r.solo/60)}}</template></div>
  </article>
  <button class="more" v-if="filtered.length>limit" @click="limit+=16">再看 {{Math.min(16,filtered.length-limit)}} 组</button>
 </dialog>
</template>
<style scoped>
.match{margin:auto;width:min(650px,calc(100vw - 16px));max-width:none;max-height:92dvh;padding:0 16px 20px;background:var(--bg-canvas);color:var(--text-primary);border:1px solid var(--border-strong);border-radius:18px;line-height:1.5;overscroll-behavior:contain;font-variant-numeric:tabular-nums}
.match::backdrop{background:#060e1bbf}
header,.sides,.bar,.list-tools,.names{display:flex;justify-content:space-between;align-items:center;gap:6px}
.compare-actions,.energy{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.compare-actions{justify-content:space-between}
.compare-actions a{display:flex;align-items:center;text-decoration:none;color:var(--accent)}
.energy button{min-width:64px}
.energy button[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);font-weight:650}
header{position:sticky;top:0;background:var(--bg-canvas);z-index:1;padding-block:10px}
h2{margin:0;font-size:1.25rem}p{margin:5px 0 10px;text-wrap:pretty}.compare-actions+p{text-wrap:balance}
select,button,a{border:1px solid var(--border-strong);border-radius:10px;min-height:44px;padding:6px 10px;color:inherit;background:var(--bg-surface);font:inherit;min-width:0;cursor:pointer}
.group,.scores{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.group select:first-child{grid-column:1/-1}
.group select:last-child{grid-column:1/-1}
.balance,article{padding:12px;border-radius:14px;background:var(--bg-surface);margin-block:12px;border:1px solid var(--border-subtle)}
.sides{text-align:center}
.sides img{width:46px;height:46px;border-radius:50%}
.sides b,.scores b{display:block;font-size:1.5rem}
small,.names span,article>div:last-child,.match>p{color:var(--text-secondary);font-size:.875rem}
.bar{border-radius:6px;overflow:hidden;background:var(--bg-subtle);gap:0;margin-block:8px}
.bar i{height:8px;background:#ce784e}.bar i+i{background:#6397dc}
.gap,.names span{color:var(--accent)}
.sensitivity{padding:10px;border-radius:10px;background:var(--accent-soft);font-size:.9375rem}
.sensitivity p,.balance p{margin-bottom:0}.sensitivity strong{color:var(--accent)}
.scores{margin-block:10px}
.clock-study{margin-top:10px;font-size:.9375rem}
.clock-study b,.clock-row b{color:var(--accent)}
.clock-row{font-size:.875rem;margin-bottom:8px;overflow-wrap:anywhere}
.scores a{display:block;text-align:center;text-decoration:none;color:var(--accent);font-size:.875rem;overflow-wrap:anywhere}
.scores b{font-size:1.05rem}.scores a:hover{background:var(--accent-soft)}
.more{width:100%}.list-tools,.names{flex-wrap:wrap}
@media(max-width:520px){.match{padding-inline:10px}.balance,article{padding:10px}.sides img{width:40px;height:40px}.sides,.list-tools{font-size:.9375rem}.scores a{padding:6px}.sides small{font-size:.875rem}}
</style>
