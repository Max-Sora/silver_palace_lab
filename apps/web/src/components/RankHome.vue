<script setup lang="ts">
import {computed,reactive,ref,shallowRef,watch,onBeforeUnmount,nextTick,defineAsyncComponent} from 'vue'
const MatchedTeams=defineAsyncComponent(()=>import('./MatchedTeams.vue'))
import {pairParams,type PairView}from '../storage/pairedTeams'
import {CHARACTER_MAP,MOTIVE_MAP} from '@sp-lab/engine'
import {readBlock,loadBoardPlan,type Board}from '../storage/rosterBoard'
import {readCatalogJson,slicePage}from '../storage/presetCatalog'
import {legacyPool,legalP0,metric,ranked,rankedDamage,type RankMode,type Ranked,decodeIndex,type IndexTuple,type HomeRow,p0Group,combinations,displayPool,profileCards,familiarName as label}from '../storage/teamRank'
import {desk,enter,loadError,loading,type DeskRow}from '../composables/teamDesk'
import {useLabStore} from '../composables/useLabStore'
const emit=defineEmits<{browse:[tab:string]}>()
const store=useLabStore()
const url=new URLSearchParams(location.search)
const matchedOpen=ref(url.has('compare')&&!url.has('lineup'))
const comparison=ref<PairView>()
const defaults=()=>({must:[]as string[],omit:[]as string[],driver:'',axis:'',opening:100,slug:'',asc:false,mode:'stock' as RankMode})
const q=reactive(defaults()),page=ref(1),board=shallowRef<Board>(),data=shallowRef<HomeRow[]>([])
const error=ref(''),busy=ref(false),tip=ref(''),active=ref(''),favs=ref<string[]>([])
const poolIds=computed(()=>displayPool(board.value?.pool??legacyPool))
const cards=computed(()=>profileCards(data.value))
const card=computed(()=>cards.value.find(g=>g.slug===q.slug))
const presets=ref<HTMLElement>(),picker=ref<HTMLDialogElement>(),filterPanel=ref<HTMLDialogElement>()
const term=ref(''),picked=computed(()=>cards.value.filter(g=>[g.label,g.subtitle,label(g.actor),CHARACTER_MAP.get(g.actor)?.name].join(' ').toLowerCase().includes(term.value.trim().toLowerCase())))
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2,minimumFractionDigits:2})
const motive=(id:string)=>MOTIVE_MAP.get(id)?.name??'未装备'
const conflict=computed(()=>{
 const lead=card.value?.actor
 if(lead&&q.driver&&q.driver!==lead)return '这档由'+label(lead)+'站场，你还锁定了'+label(q.driver)
 if((lead&&q.omit.includes(lead))||(q.driver&&q.omit.includes(q.driver)))return '站场角色也在排除名单中'
 if(new Set([...q.must,...[lead,q.driver].filter((s):s is string=>!!s)]).size>4)return '含站场角色在内，必带人数超过四人'
 return ''
})
function choose(slug:string){
 q.slug=slug
 picker.value?.close()
 nextTick(()=>{
  const selected=presets.value?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
  if(selected&&presets.value)presets.value.scrollLeft=Math.max(0,selected.offsetLeft-12)
 })
}
function releaseConflict(){
 const lead=card.value?.actor
 if(lead&&lead!==q.driver)q.driver=''
 q.omit=q.omit.filter(id=>id!==lead&&id!==q.driver)
 if(conflict.value)q.must=[]
}
function showPicker(){term.value='';picker.value?.showModal()}
function turn(n:number){presets.value?.scrollBy({left:n*(presets.value.clientWidth*.76),behavior:'smooth'})}
function pagination(n:number){
 page.value=n
 nextTick(()=>document.querySelector('.rank-home .tally')?.scrollIntoView({block:'start'}))
}
const gain=(r:import('../storage/rosterBoard').Metrics)=>r[8]!=null&&r[8]>r[0]?((r[8]/r[0]-1)*100).toFixed(2):''
let lastWrite=-Infinity
let compareTimer:number|undefined
function saveFilters(){
 window.clearTimeout(compareTimer)
 compareTimer=undefined
 if(desk.value||loading.value||busy.value||url.has('lineup')||store.activePage.value!=='teams')return
 const args=new URLSearchParams()
 if(q.slug)args.set('build',q.slug)
 if(q.driver)args.set('driver',q.driver)
 if(q.axis)args.set('axis',q.axis)
 if(!q.opening)args.set('opening','0')
 if(q.must.length)args.set('must',q.must.join(','))
 if(q.omit.length)args.set('omit',q.omit.join(','))
 if(page.value!==1)args.set('page',String(page.value))
 if(q.asc)args.set('sort','asc')
 if(q.mode!=='stock')args.set('gear',q.mode)
 if(matchedOpen.value&&comparison.value)pairParams(comparison.value,q.opening).forEach((value,key)=>args.set(key,value))
 const filter={...JSON.parse(JSON.stringify(q)),page:page.value,team:active.value}
 const target=location.pathname+(args.size?'?'+args:'')
 if(location.pathname+location.search===target && JSON.stringify(history.state?.spFilter)===JSON.stringify(filter))return
 history.replaceState({...history.state,spFilter:filter},'',target)
 lastWrite=performance.now()
}
const complete=computed(()=>data.value.length>0&&data.value.every(r=>r.regular.length===10&&(!r.advanced||r.advanced.length===10)))
const mode=computed<RankMode>(()=>complete.value?q.mode:'stock')
const score=(r:Ranked)=>rankedDamage(r,mode.value)
const risk=(v:Ranked)=>v.r.risk?.[v.alt?1:0]?.[mode.value]
const basis=computed(()=>({stock:'上榜原装',fixed:'同轴联换',paired:'联换重排'})[mode.value])
const order=computed(()=>ranked(data.value,{...q,mode:mode.value}))
const current=computed(()=>slicePage(order.value,page.value,12))
const total=computed(()=>{
 const fixed=q.slug?data.value.find(r=>r.g.slug===q.slug)?.leader:''
 if(fixed&&q.driver&&q.driver!==fixed)return 0
 const driver=fixed||q.driver
 const required=new Set([...q.must,...(driver?[driver]:[])])
 return q.omit.some(x=>required.has(x))?0:combinations(poolIds.value.length-q.omit.length-required.size,4-required.size)
})
const eligible=computed(()=>new Set(data.value.filter(r=>q.slug?q.slug===r.g.slug:legalP0(r)).map(x=>x.team)).size)
const highest=computed(()=>score(order.value[q.asc?order.value.length-1:0][0])/60)
const rows=computed<DeskRow[]>(()=>order.value.map(list=>({
 anchor:list[0].r.team,routes:list.map(({r,alt})=>({
 id:r.id+'-'+Number(alt)+(mode.value==='stock'?'':'-'+mode.value),compare:mode.value,dps:metric({r,alt})[0]/60,label:label(r.leader)+' · '+(alt?'进阶':'常规'),
 link:'?lineup='+r.id+'&opening='+q.opening+'&axis='+(alt?'advanced':'regular')+(mode.value==='stock'?'':'&gear='+mode.value),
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
   if(v<0){
    tip.value='旧手法已失效，以下显示同队重新验证的版本'
    active.value=found.team
    return
   }
   await nextTick();open(i%12,undefined,v)
  }
 }catch(e){if(!c.signal.aborted)error.value=String(e)}
 finally{if(task===c)busy.value=false}
}
function applyLink(){
 if(!url.has('lineup')){
  q.asc=url.get('sort')==='asc'
  page.value=Math.max(1,Number.parseInt(url.get('page')??'1')||1)
  q.slug=url.get('build')??''
  const ids=(k:string)=>Array.from(new Set((url.get(k)??'').split(',').filter(id=>poolIds.value.includes(id))))
  q.must=ids('must').slice(0,4)
  q.omit=ids('omit').filter(id=>!q.must.includes(id))
 }
 if(history.state?.spFilter&&(url.has('lineup')||history.state?.spListing)){
  const {page:n,team,...filter}=history.state.spFilter
  Object.assign(q,filter);page.value=n;active.value=team
 }
 if(url.get('opening')==='0')q.opening=0
 if(url.get('gear')==='fixed'||url.get('gear')==='paired')q.mode=url.get('gear') as RankMode
 if(!url.has('lineup')&&['advanced','regular'].includes(url.get('axis')??''))q.axis=url.get('axis')!
 if(poolIds.value.includes(url.get('driver')??''))q.driver=url.get('driver')!
 try{const v=JSON.parse(localStorage.getItem('sp-liked-v6')||'[]');if(Array.isArray(v))favs.value=v}catch{}
}
applyLink()
watch(q,()=>{page.value=1;active.value=''}, {flush:'sync'})
watch(()=>q.opening,load,{immediate:true})
watch(matchedOpen,v=>{if(!v){comparison.value=undefined;url.delete('compare')}})
watch([q,page,matchedOpen],saveFilters,{deep:true,flush:'post'})
// Filter results and the explicit permalink are immediate. Coalesce only
// address-bar writes while scrolling quickly through the comparison controls.
watch(comparison,()=>{
 if(!matchedOpen.value||compareTimer!==undefined)return
 const remaining=200-(performance.now()-lastWrite)
 if(remaining<=0)saveFilters()
 else compareTimer=window.setTimeout(saveFilters,remaining)
},{flush:'post'})
watch([busy,desk],([waiting,d])=>{
 if(waiting||d||!data.value.length)return
 if(page.value>current.value.pages)page.value=current.value.pages
 if(q.slug&&!card.value){q.slug='';tip.value='该预设未覆盖当前开局，已回到全员 P0'}
 if(presets.value&&q.slug)choose(q.slug)
 saveFilters()
},{flush:'post'})
window.addEventListener('sp-home',reset)
onBeforeUnmount(()=>{window.clearTimeout(compareTimer);task?.abort();window.removeEventListener('sp-home',reset)})
</script>
<template>
<div class="rank-home">
 <section class="rank-nav card" aria-label="配队条件">
  <div class="profile-strip">
   <button class="shift" aria-label="上一组预设" @click="turn(-1)">‹</button>
   <div ref="presets" class="profiles" role="group" aria-label="实装档位">
    <button class="profile" v-for="g in cards" :key="g.slug" :data-profile="g.slug" :aria-pressed="g.slug===q.slug" @click="choose(g.slug)">
     <img v-if="g.actor" :src="CHARACTER_MAP.get(g.actor)?.avatarUrl" alt="">
     <svg v-else viewBox="0 0 28 28" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
      <circle cx="14" cy="9" r="4"/><path d="M6 23v-2a8 6 0 0 1 16 0v2M5 6a3.5 3.5 0 0 0 0 7m0 3-2 2v3M23 6a3.5 3.5 0 0 1 0 7m0 3 2 2v3"/>
     </svg>
     <span><strong>{{g.label}}</strong><small>{{g.subtitle}}</small></span>
     <i v-if="g.slug===q.slug" aria-hidden="true">✓</i>
    </button>
    <button class="profile" @click="showPicker">全部预设 ›</button>
   </div>
   <button class="shift" aria-label="下一组预设" @click="turn(1)">›</button>
   <button class="picker-open" @click="showPicker">全部预设</button>
  </div>
  <div class="roster-label">
   <b>筛选队友</b><span>点头像切换必带、排除、不限</span>
   <button :disabled="!q.must.length&&!q.omit.length" @click="q.must=[];q.omit=[];tip=''">清空</button>
  </div>
  <div class="filters" role="group" aria-label="筛选队友">
   <button v-for="id in poolIds" :key="id" :class="{must:q.must.includes(id),omit:q.omit.includes(id)}"
     :aria-label="label(id)+' · '+(q.must.includes(id)?'必带':q.omit.includes(id)?'排除':'不限')"
     :aria-pressed="q.must.includes(id)||q.omit.includes(id)" @click="toggle(id)">
    <img :src="CHARACTER_MAP.get(id)?.avatarUrl" alt="">
    <strong v-if="q.must.includes(id)">✓ 必带</strong><strong v-else-if="q.omit.includes(id)">− 排除</strong>
    <span v-else>{{label(id)}}</span>
   </button>
  </div>
  <div class="tools conditions">
   <label class="driver-picker" :class="{locked:q.driver||card?.actor}">
    <span aria-hidden="true">{{q.driver?label(q.driver):card?.actor?label(card.actor):'不限站场'}}</span>
    <select v-model="q.driver" aria-label="锁定主控">
    <option value="">{{card?.actor?label(card.actor)+'站场':'不限站场'}}</option>
    <option v-for="id in poolIds" :key="id" :value="id">锁定{{label(id)}}</option>
    </select>
   </label>
   <select v-model="q.opening" aria-label="开局"><option :value="100">满能</option><option :value="0">零能</option></select>
   <select v-model="q.axis" aria-label="手法"><option value="">全部手法</option><option value="regular">常规</option><option value="advanced">进阶</option></select>
   <select v-model="q.asc" aria-label="排序"><option :value="false">DPS ↓</option><option :value="true">DPS ↑</option></select>
   <span class="fixed">60 秒 · 普通单体 · 个人釜 0</span>
   <button class="picker-small" @click="showPicker">全部预设</button>
   <select v-if="complete" aria-label="配装口径" v-model="q.mode" class="rank-basis">
    <option value="stock">原装</option><option value="fixed">同轴联换</option><option value="paired">联换重排</option>
   </select>
   <button :class="['clear',{compact:complete}]" @click="reset">重置全榜</button>
   <span class="spacer"></span>
   <button @click="filterPanel?.showModal()">更多</button>
   <button class="edit" @click="store.activePage.value='timeline'">继续编辑</button>
  </div>
  <div class="notice" v-if="mode!=='stock'">
   按{{basis}}结果取高。头像下为原装，可点进试穿。标有「叠加待核」的队伍同时给出同轴只生效一本的对照。
   <button @click="q.mode='stock'">回到原装</button>
   <button @click="matchedOpen=true">同队友对照</button>
  </div>
  <div class="notice" v-if="q.must.length||q.omit.length">
   <span v-if="q.must.length">必带 {{q.must.map(label).join('、')}}</span>
   <span v-if="q.omit.length" class="negative">排除 {{q.omit.map(label).join('、')}}</span>
  </div>
 </section>
 <dialog ref="picker" aria-label="全部预设">
  <header><h2>全部预设</h2><button @click="picker?.close()">关闭</button></header>
  <input v-model="term" type="search" placeholder="角色名、潜能或专属动机" aria-label="搜索预设">
  <div class="picker-grid">
   <button class="profile" v-for="g in picked" :key="g.slug" :aria-pressed="g.slug===q.slug" @click="choose(g.slug)">
    <img v-if="g.actor" :src="CHARACTER_MAP.get(g.actor)?.avatarUrl" alt="">
    <span><strong>{{g.label}}</strong><small>{{g.subtitle}}</small></span>
   </button>
  </div>
  <p v-if="!picked.length">没有匹配的预设</p>
 </dialog>
 <Teleport to="body">
  <MatchedTeams v-if="matchedOpen&&complete" :board="board" :slug="q.slug" :opening="q.opening" :data="data" :pool="poolIds"
    :initial="comparison" :link-params="url.has('compare')?url:undefined" @change="comparison=$event" @opening="q.opening=$event" @close="matchedOpen=false"/>
 </Teleport>
 <dialog ref="filterPanel" aria-label="更多入口">
  <header><h2>榜单与存档</h2><button @click="filterPanel?.close()">关闭</button></header>
  <p>{{card?.label}} · {{q.opening?'满能':'零能'}} · 60 秒普通单体 · 个人反应釜 0</p>
  <p v-if="board">同队按{{basis}}取高，本档覆盖 {{eligible}} / {{q.slug?eligible:count}} 队。联换重排保留原装与原轴下限。</p>
  <button v-if="complete" class="pairs-link" @click="filterPanel?.close();matchedOpen=true">灰姑娘与侦探 · 同队友对照</button>
  <div class="picker-grid">
   <button v-for="t in ['预设配队','全配队榜','历史与研究','我的方案','历史对照']" :key="t" @click="filterPanel?.close();emit('browse',t)">{{t}}</button>
   <button @click="filterPanel?.close();reset()">重置全榜</button>
  </div>
 </dialog>
 <div class="notice" v-if="conflict" role="alert">{{conflict}}<button @click="releaseConflict">解除冲突</button></div>
 <div class="notice" v-else-if="tip||loadError" role="alert">{{tip||loadError}}<button @click="reset">重置全榜</button></div>
 <div v-if="busy" class="card placeholder" role="status">正在校验同预算实装榜…</div>
 <div v-else-if="error" class="card">{{error}} <button @click="load">重新加载</button></div>
 <template v-else>
  <div class="tools tally">
   <b>匹配 {{current.count}} 队</b>
   <span v-if="current.count" class="headline">最高 {{fmt(highest)}} DPS</span>
   <span class="secondary">{{q.slug?'本档已验证 '+eligible:'覆盖 '+eligible+' / '+count+' 队'}} · 当前筛选上限 {{total}}</span>
   <span class="compact-meta">60 秒 · 单体</span>
   <span v-if="board?.partial">本机部分数据</span>
   <span v-if="loading" role="status" class="validating">校验中…</span>
   <span class="spacer"></span>
   <nav class="pages"><button :disabled="page<=1" @click="pagination(page-1)">上一页</button>{{page}} / {{current.pages}}<button :disabled="page===current.pages" @click="pagination(page+1)">下一页</button></nav>
  </div>
  <div v-if="!current.count&&!conflict" class="card">没有符合条件的实装队伍。<button @click="reset">重置全榜</button></div>
  <article v-for="(list,i) in current.rows" :key="list[0].r.team" class="card rank-row" :class="{recent:active===list[0].r.team}" :data-team="list[0].r.team" :data-damage="score(list[0])" :data-stock="metric(list[0])[0]" :data-version="list[0].r.id" tabindex="0" @keydown.enter.self="open(i)" @click="open(i)">
   <b class="number">{{(page-1)*12+i+1}}</b>
   <div class="crew">
    <button v-for="(id,k) in list[0].r.members" :key="id" :class="{lead:id===list[0].r.leader}" @click.stop="open(i,k)"
     :aria-label="label(id)+' 配装 · '+motive(list[0].r.build[k][1])">
     <span class="avatar"><img :src="CHARACTER_MAP.get(id)?.avatarUrl" alt=""><i v-if="id===list[0].r.leader">主控</i></span>
     <span class="who"><b>{{label(id)}}</b><small>P{{list[0].r.build[k][0]}} · R{{list[0].r.build[k][2]}}</small>
      <span class="mot"><img :src="MOTIVE_MAP.get(list[0].r.build[k][1])?.iconUrl" alt="">{{motive(list[0].r.build[k][1])}}</span>
     </span>
    </button>
   </div>
   <div class="numbers">
    <strong>{{fmt(score(list[0])/60)}} <small>DPS</small></strong>
    <span>{{mode==='paired'?'原轴 ':''}}{{list[0].alt?'进阶':'常规'}} · {{metric(list[0])[2]}} 步 · 切 {{metric(list[0])[1]}} 次</span>
    <span v-if="mode!=='stock'" class="gain">{{basis}} · 原装 {{fmt(metric(list[0])[0]/60)}}</span>
    <span v-else-if="gain(metric(list[0]))" class="gain">同轴可提升 +{{gain(metric(list[0]))}}%</span>
    <small v-else-if="metric(list[0])[0]/60<highest">距首位 {{((1-metric(list[0])[0]/60/highest)*100).toFixed(2)}}%</small>
    <small v-if="risk(list[0])" class="aura-caution">{{risk(list[0])![0]}} · 叠加待核<br>按最强一本 {{risk(list[0])![1]!=null?fmt(risk(list[0])![1]!/60)+' DPS':'断轴'}}</small>
   </div>
   <div class="actions">
    <button class="open" @click.stop="open(i)">看轴与换装</button>
    <button class="favorite" aria-label="收藏" :aria-pressed="favs.includes(list[0].r.team)" @click.stop="favorite(list[0].r.team)">{{favs.includes(list[0].r.team)?'★':'☆'}}</button>
    <details v-if="list.length>1" @click.stop><summary>版本 {{list.length}}</summary><div>
     <button v-for="(x,j) in list" :key="j" @click="open(i,undefined,j)">{{label(x.r.leader)}} · {{x.alt?'进阶':'常规'}} {{fmt(score(x)/60)}} ({{fmt((score(x)-score(list[0]))/60)}})</button>
    </div></details>
   </div>
  </article>
  <nav class="pages bottom" v-if="current.pages>1"><button :disabled="page<=1" @click="pagination(page-1)">上一页</button>{{page}} / {{current.pages}}<button :disabled="page===current.pages" @click="pagination(page+1)">下一页</button></nav>
 </template>
</div>
</template>
<style scoped src="../styles/rank-home.css"></style>
