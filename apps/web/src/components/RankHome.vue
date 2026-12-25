<script setup lang="ts">
import {computed,reactive,ref,shallowRef,watch,onBeforeUnmount,nextTick} from 'vue'
import {CHARACTER_MAP,MOTIVE_MAP} from '@sp-lab/engine'
import {readBlock,loadBoardPlan,type Board}from '../storage/rosterBoard'
import {readCatalogJson,slicePage}from '../storage/presetCatalog'
import {legacyPool,legalP0,metric,ranked,decodeIndex,type IndexTuple,type HomeRow,type Ranked,p0Group,combinations}from '../storage/teamRank'
import {desk,enter,loadError,loading,type DeskRow}from '../composables/teamDesk'
import {useLabStore} from '../composables/useLabStore'
const emit=defineEmits<{browse:[tab:string]}>()
const store=useLabStore()
const url=new URLSearchParams(location.search)
const defaults=()=>({must:[]as string[],omit:[]as string[],driver:'',axis:'',opening:100,slug:'',asc:false})
const q=reactive(defaults()),page=ref(1),board=shallowRef<Board>(),data=shallowRef<HomeRow[]>([])
const error=ref(''),busy=ref(false),tip=ref(''),active=ref(''),favs=ref<string[]>([])
const label=(id:string)=>id==='1001'?'侦探':id==='1501'?'灰姑娘':CHARACTER_MAP.get(id)?.name??id
const poolIds=computed(()=>board.value?.pool??legacyPool)
const groups=computed(()=>board.value?.groups.filter(g=>g.opening===q.opening&&g.slug.startsWith('restored/')&&!p0Group(g.slug))??[])
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2})
const order=computed(()=>ranked(data.value,q))
const current=computed(()=>slicePage(order.value,page.value,12))
const total=computed(()=>{
 const fixed=q.slug?data.value.find(r=>r.g.slug===q.slug)?.leader:''
 if(fixed&&q.driver&&q.driver!==fixed)return 0
 const driver=fixed||q.driver
 const required=new Set([...q.must,...(driver?[driver]:[])])
 return q.omit.some(x=>required.has(x))?0:combinations(poolIds.value.length-q.omit.length-required.size,4-required.size)
})
const eligible=computed(()=>new Set(data.value.filter(r=>q.slug?q.slug===r.g.slug:legalP0(r)).map(x=>x.team)).size)
const highest=computed(()=>metric(order.value[q.asc?order.value.length-1:0][0])[0]/60)
const rows=computed<DeskRow[]>(()=>order.value.map(list=>({
 anchor:list[0].r.team,routes:list.map(({r,alt})=>({
 id:r.id+'-'+Number(alt),dps:metric({r,alt})[0]/60,label:label(r.leader)+' · '+(alt?'进阶':'常规'),
 link:'?lineup='+r.id+'&opening='+q.opening+'&axis='+(alt?'advanced':'regular'),
 read:(s:AbortSignal)=>loadBoardPlan(board.value!,r.g,r,alt,s)
 }))
})))
function toggle(id:string){
 tip.value=''
 if(q.must.includes(id)){q.must=q.must.filter(x=>x!==id);q.omit.push(id)}
 else if(q.omit.includes(id))q.omit=q.omit.filter(x=>x!==id)
 else if(q.must.length===4)tip.value='必带已达四人上限'
 else q.must.push(id)
}
function reset(){
 Object.assign(q,defaults());page.value=1;tip.value='';loadError.value=''
 if(error.value)void load()
 history.replaceState(null,'',location.pathname)
}
function favorite(key:string){
 favs.value=favs.value.includes(key)?favs.value.filter(k=>k!==key):[...favs.value,key]
 try{localStorage.setItem('sp-liked-v6',JSON.stringify(favs.value))}catch{}
}
function open(i:number,slot?:number,variant=0){
 const index=(page.value-1)*12+i
 const row=rows.value[index]
 if(!row)return
 active.value=row.anchor
 const r=order.value[index][variant].r
 const snapshot={...JSON.parse(JSON.stringify(q)),page:page.value,team:row.anchor}
 history.replaceState({...history.state,spFilter:snapshot},'')
 const focus=slot==null?undefined:r.members.indexOf(order.value[index][0].r.members[slot])
 void enter(rows.value,index,row.routes[variant],focus)
}
const count=computed(()=>combinations(poolIds.value.length,4))
const cache=new Map<number,HomeRow[]>()
let task:AbortController|undefined
async function load(){
 task?.abort()
 const c=task=new AbortController(),opening=q.opening
 busy.value=true;error.value='';data.value=[]
 try{
  const b=board.value??await readCatalogJson<Board>('home.json',c.signal)
  if(c.signal.aborted)return
  board.value=b
  const key=b.recommend?.[opening]
  if(!key)throw Error('此开局尚无完成复核的实装分片。可在更多中查看其他档案。')
  const list=cache.get(opening)??decodeIndex(b,await readBlock<{version:string;rows:IndexTuple[]}>('recommend',key,c.signal),opening)
  if(c.signal.aborted)return
  cache.set(opening,list);data.value=list
  const id=url.get('lineup')
  if(id){
   url.delete('lineup')
   const found=list.find(x=>x.id===id)
   if(!found)throw Error('该版本已失效，请按主控重新筛选')
   if(!p0Group(found.g.slug))q.slug=found.g.slug
   if(!order.value.some(t=>t.some(x=>x.r.id===id))&&history.state?.spFilter){
    Object.assign(q,defaults(),{opening,slug:p0Group(found.g.slug)?'':found.g.slug})
   }
   const i=order.value.findIndex(t=>t.some(x=>x.r.id===id))
   if(i<0)throw Error('当前条件没有该队的已验证版本')
   page.value=1+Math.floor(i/12)
   const v=order.value[i].findIndex(x=>x.r.id===id&&x.alt===(url.get('axis')==='advanced'))
   if(v<0)throw Error('此手法已失效，请选择同队其他版本')
   await nextTick();open(i%12,undefined,v)
  }
 }catch(e){if(!c.signal.aborted)error.value=String(e)}
 finally{if(task===c)busy.value=false}
}
function applyLink(){
 if(url.has('lineup')&&history.state?.spFilter){
  const {page:n,team,...filter}=history.state.spFilter
  Object.assign(q,filter);page.value=n;active.value=team
 }
 if(url.get('opening')==='0')q.opening=0
 if(!url.has('lineup')&&['advanced','regular'].includes(url.get('axis')??''))q.axis=url.get('axis')!
 if(poolIds.value.includes(url.get('driver')??''))q.driver=url.get('driver')!
 try{const v=JSON.parse(localStorage.getItem('sp-liked-v6')||'[]');if(Array.isArray(v))favs.value=v}catch{}
}
applyLink()
watch(q,()=>{page.value=1;active.value=''}, {flush:'sync'})
watch(()=>q.opening,load,{immediate:true})
watch(()=>q.slug,()=>{if(q.slug)q.driver=''})
window.addEventListener('sp-home',reset)
onBeforeUnmount(()=>{task?.abort();window.removeEventListener('sp-home',reset)})
</script>
<template>
<div class="rank-home">
 <div class="card rank-nav">
  <div class="tools">
   <b>{{q.slug?groups.find(x=>x.slug===q.slug)?.label:'全员 P0'}} · {{q.opening?'满能 100%':'零能'}} · 实装 · 60 秒 · 普通单体</b>
   <select v-model="q.asc" aria-label="排序"><option :value="false">团队 DPS ↓</option><option :value="true">团队 DPS ↑</option></select>
   <select v-model="q.driver" aria-label="锁定主控"><option value="">不限站场</option><option v-for="id in poolIds" :value="id">{{label(id)}}</option></select>
   <select v-model="q.axis" aria-label="手法"><option value="">全部手法</option><option value="regular">常规</option><option value="advanced">进阶</option></select>
   <select v-model="q.opening" aria-label="开局"><option :value="100">满能</option><option :value="0">零能</option></select>
   <select v-model="q.slug" aria-label="实装档位"><option value="">全员 P0</option><option v-for="g in groups" :value="g.slug">{{g.label}} · {{g.slug.includes('latest')?'最新':'配装'}}</option></select>
   <details class="more"><summary>更多</summary><div>
    <button v-for="t in ['预设配队','全配队榜','历史与研究','我的方案','历史对照']" @click="emit('browse',t)">{{t}}</button>
   </div></details>
   <button @click="store.activePage.value='timeline'">继续编辑</button>
  </div>
  <div class="filters">
   <button v-for="id in poolIds" :key="id" :class="{must:q.must.includes(id),omit:q.omit.includes(id)}" :aria-pressed="q.must.includes(id)||q.omit.includes(id)" @click="toggle(id)">
    <img :src="CHARACTER_MAP.get(id)?.avatarUrl" alt=""><span>{{label(id)}}</span>
    <b v-if="q.must.includes(id)">✓ 必带</b><b v-if="q.omit.includes(id)">− 排除</b>
   </button>
  </div>
  <div class="tools small">
   <span>{{q.slug?'按该档实际动机':'动机 ≤4★ R1 · 无专武档'}} · 个人釜 0 · 固定实装 · 盲搜与热启各 64 次</span>
   <span v-if="q.must.length||q.omit.length">必带 {{q.must.map(label).join('、')||'无'}} / 排除 {{q.omit.map(label).join('、')||'无'}}</span>
   <span v-else>点击头像 · 必带 → 排除 → 不限</span>
   <button @click="q.must=[];q.omit=[];tip=''">清空角色</button><button @click="reset">重置全榜</button>
  </div>
 </div>
 <p v-if="tip||loadError" role="alert">{{tip||loadError}}</p>
 <div v-if="busy" class="card placeholder">正在校验同预算实装榜…</div>
 <div v-else-if="error" class="card">{{error}} <button @click="load">重新加载</button></div>
 <template v-else>
  <div class="tools tally">
   <b>匹配 {{current.count}} 队</b><span v-if="current.count">最高 {{fmt(highest)}} DPS</span>
   <span>{{q.slug?'本档已验证 '+eligible:'覆盖 '+eligible+' / '+count+' 队 · 缺 '+(count-eligible)}} · 当前筛选理论上限 {{total}}</span>
   <span v-if="loading" style="position:fixed;bottom:1em;left:1em;z-index:20;background:var(--bg-subtle);padding:6px">校验中…</span>
   <span class="spacer"></span>
   <button :disabled="page<=1" @click="page--">上一页</button>{{page}} / {{current.pages}}<button :disabled="page===current.pages" @click="page++">下一页</button>
  </div>
  <p v-if="!current.count" class="card">暂无该条件下已验证的实装队。可调整站场、档位或排除条件。</p>
  <article v-for="(list,i) in current.rows" :key="list[0].r.team" class="card rank-row" :class="{recent:active===list[0].r.team}" :data-team="list[0].r.team" :data-damage="metric(list[0])[0]" :data-version="list[0].r.id" tabindex="0" @keydown.enter.self="open(i)" @click="open(i)">
   <b class="number">{{(page-1)*12+i+1}}</b>
   <div class="crew">
    <button v-for="(id,k) in list[0].r.members" :key="id" :class="{lead:id===list[0].r.leader}" @click.stop="open(i,k)">
     <img :src="CHARACTER_MAP.get(id)?.avatarUrl" alt="">
     <span>{{label(id)}}<small>{{id===list[0].r.leader?'主控 · ':''}}P{{list[0].r.build[k][0]}} R{{list[0].r.build[k][2]}}</small></span>
    </button>
   </div>
   <div class="numbers"><strong>{{fmt(metric(list[0])[0]/60)}} <small>DPS</small></strong>
    <small>{{list[0].alt?'进阶':'常规'}} · {{metric(list[0])[2]}} 步 · {{metric(list[0])[1]}} 次切人</small>
    <small v-if="metric(list[0])[0]/60<highest">距首位 {{((1-metric(list[0])[0]/60/highest)*100).toFixed(2)}}%</small>
   </div>
   <div class="tools actions">
    <button class="open" @click.stop="open(i)">看轴与换装</button>
    <button aria-label="收藏" @click.stop="favorite(list[0].r.team)">{{favs.includes(list[0].r.team)?'★':'☆'}}</button>
    <details v-if="list.length>1" @click.stop><summary>版本 {{list.length}}</summary><div>
     <button v-for="(x,j) in list" @click="open(i,undefined,j)">{{label(x.r.leader)}} · {{x.alt?'进阶':'常规'}} {{fmt(metric(x)[0]/60)}} ({{fmt((metric(x)[0]-metric(list[0])[0])/60)}})</button>
    </div></details>
   </div>
  </article>
 </template>
</div>
</template>
<style scoped>
.rank-home{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:13px;--ink:#3379b8}
.rank-home .card{margin:0;padding:12px}
.tools,.crew,.crew button,.filters{display:flex;align-items:center;gap:7px;min-width:0}
.tools{flex-wrap:wrap}.tools>b{font-size:15px}.small,.tally{font-size:12px}.spacer{flex:1}
button,select,summary{font:inherit;cursor:pointer;color:inherit;background:var(--bg-subtle);border:1px solid #8297b636;padding:6px 9px;border-radius:7px;max-width:100%}
button:disabled{opacity:.52}
button:hover,button:focus-visible,.recent{border-color:var(--ink)!important}
.filters{margin:12px 0 9px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}
.filters button{flex:1;min-width:55px;display:grid;justify-items:center;gap:3px;padding:4px 2px;font-size:11px;white-space:nowrap;position:relative}
.filters img,.crew img{width:40px;height:40px;border-radius:50%;object-fit:cover}
.filters b{position:absolute;top:29px;font-size:10px;background:#107647;color:white;border-radius:5px;padding:1px 4px}
.filters .omit b{background:#bb3746}.must{border-color:#107647}.omit{border-color:#bb3746}
.rank-row{display:grid;grid-template-columns:34px minmax(0,1fr) 165px 185px;align-items:center;gap:8px;cursor:pointer;font-variant-numeric:tabular-nums}
.number{font-size:17px;text-align:center}
.crew button{flex:1;text-align:left;background:none;border:none;padding:2px}.crew span{white-space:nowrap}
small{display:block;font-size:11px;opacity:.78;margin-top:3px}
.lead img{outline:2px solid #d49e42;outline-offset:1px}.lead small{font-weight:bold}
.numbers strong{font-size:21px}.numbers strong small{display:inline}
.open{background:var(--ink);color:white;font-weight:bold}
details{position:relative}details>div{position:absolute;top:100%;right:0;background:var(--bg-card,Canvas);color:var(--text,CanvasText);box-shadow:0 6px 22px #0003;z-index:12;padding:7px;border-radius:10px;display:grid;gap:4px;min-width:150px;white-space:nowrap}
.actions{justify-content:flex-end}.placeholder{min-height:100px}
@media(max-width:1110px){.rank-row{grid-template-columns:24px 1fr 133px 137px}.crew button{flex-direction:column;text-align:center;font-size:12px}.numbers strong{font-size:18px}.small span:first-child{flex-basis:100%}}
@media(max-width:690px){
 .rank-home .card{padding:8px}.rank-row{grid-template-columns:22px 1fr;gap:6px}.crew button{font-size:11px}.crew{gap:3px}.crew img{width:36px;height:36px}
 .rank-row .numbers{grid-column:1/3;grid-row:2;padding-left:4px}.actions{grid-column:2;grid-row:2;gap:3px;justify-self:end}.actions button,.actions summary{padding:5px}
 .rank-row .numbers{pointer-events:none}
 .actions>button[aria-label]{display:none}.tools{gap:4px}.tools>b{font-size:13px}.tools.small{font-size:11px}.filters{margin:6px 0}
 select,button,summary{font-size:12px;padding:5px}.tally span:not(.spacer){flex-basis:100%}
 .rank-nav .tools>b{flex-basis:100%}.more>div{left:0;right:auto}
}
</style>