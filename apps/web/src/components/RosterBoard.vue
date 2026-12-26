<script lang="ts">
import { reactive,ref } from 'vue'
import { emptyChoice } from '../storage/rosterBoard'
const choice=ref(emptyChoice())
const saved=()=>{try{return JSON.parse(localStorage.getItem('sp-board-v63')||'{}')??{}}catch{return {}}}
const filters=reactive({slug:'',opening:100,axis:'all',asc:false,page:1})
</script>
<script setup lang="ts">
import ClockReplay from './ClockReplay.vue'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { CHARACTER_MAP } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import { loadBoardPlan, loadDivision, rankTeams, divisionAdvanced, divisionScore, type BoardMode, type Board,type Result } from '../storage/rosterBoard'
import { slicePage } from '../storage/presetCatalog'
import {workSlot,focusBuild} from '../composables/workspaceNavigation'
import BuildSummary from './BuildSummary.vue'
import TeamPicker from './TeamPicker.vue'
import {enter}from '../composables/teamDesk'
const props=defineProps<{ board:Board }>()
const store=useLabStore()
const url=new URL(location.href)
let pick=url.searchParams.get('pick')
const prefs=saved()
const gear=url.searchParams.get('gear')
const mode=ref<BoardMode>(props.board.joint&&(gear==='fixed'||gear==='paired')?gear:'stock')
if(url.searchParams.has('board')){
  const requestedDriver=url.searchParams.get('driver')??''
  choice.value={...emptyChoice(),driver:CHARACTER_MAP.has(requestedDriver)?requestedDriver:''}
}
const requested=url.searchParams.get('board')||filters.slug||prefs.slug
const defaultGroup=props.board.groups.find(g=>g.slug==='restored/latest/D21')??props.board.groups.find(g=>g.slug==='latest/D21')??props.board.groups[0]
filters.slug=props.board.groups.some(g=>g.slug===requested)?requested:defaultGroup.slug
filters.opening=Number(url.searchParams.get('opening')??(filters.slug===requested?prefs.opening:100))===0?0:100
const axis=url.searchParams.get('axis')??prefs.axis
filters.axis=['advanced','regular'].includes(axis)?axis:'all'
filters.asc=(url.searchParams.get('sort')??prefs.sort)==='asc'
if(url.searchParams.has('board')&&!pick){
 for(const k of ['board','opening','axis','pick','sort','gear','driver'])url.searchParams.delete(k)
 history.replaceState(null,'',url)
}
const link=computed(()=>'?board='+encodeURIComponent(filters.slug)+'&opening='+filters.opening+'&axis='+filters.axis+(filters.asc?'&sort=asc':'')+
  (mode.value==='stock'?'':'&gear='+mode.value)+(choice.value.driver?'&driver='+choice.value.driver:''))
watch(()=>link.value,()=>{try{localStorage.setItem('sp-board-v63',JSON.stringify({slug:filters.slug,opening:filters.opening,axis:filters.axis,sort:filters.asc?'asc':'desc'}))}catch{}})
async function jump(slot:number,to:'growth'|'support'|'build'){
 const item=expanded.value
 if(!item)return
 try{
  await store.usePreset(item.preset,item.check,'trial',()=>expanded.value===item)
  workSlot.value=slot
  if(to==='build')focusBuild.value='book'
  store.activePage.value=to
  window.scrollTo(0,0)
 }catch(e){error.value=String(e)}
}
const data=shallowRef<Result[]>([])
const divisions=computed(()=>props.board.groups.filter(g=>g.opening===filters.opening))
const group=computed(()=>divisions.value.find(g=>g.slug===filters.slug))
const busy=ref(''),error=ref(''),notice=ref('')
const expanded=shallowRef<Awaited<ReturnType<typeof loadBoardPlan>>>()
const ids=computed(()=>[...new Set(data.value.flatMap(r=>r.members))].sort())
const advanced=(r:Result)=>divisionAdvanced(r,filters.axis,mode.value)
const score=(r:Result)=>advanced(r)?r.advanced!:r.regular
const damage=(r:Result)=>divisionScore(score(r),mode.value)
const name=(id:string)=>CHARACTER_MAP.get(id)?.name??id
const teams=computed(()=>rankTeams(data.value,choice.value,filters.axis!=='regular',filters.asc,mode.value,filters.axis==='advanced'))
const first=computed(()=>teams.value[filters.asc?teams.value.length-1:0])
const page=computed(()=>slicePage(teams.value,filters.page,10))
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2})
const dps=(total:number)=>(total/60).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const delta=(r:Result)=>first.value && damage(first.value) ? (100*(damage(r)/damage(first.value)-1)).toFixed(2)+'%' : '—'
let list:AbortController|undefined
let current:AbortController|undefined
function cancel(){
  current?.abort()
  expanded.value=undefined
  notice.value=error.value=''
  if(busy.value!=='list')busy.value=''
}
async function read() {
  list?.abort()
  cancel()
  data.value=[]
  const g=group.value
  if(!g){busy.value='';error.value='当前分组尚无已验证结果';return}
  const req=list=new AbortController()
  busy.value='list'
  try {
    const rows=await loadDivision(props.board,g,req.signal)
    if(req.signal.aborted)return
    if(pick){
     const actor=rows.find(x=>x.id===pick)?.leader
     if(actor) choice.value={...emptyChoice(),driver:actor}
    }
    data.value=rows
    if(pick){
     const match=teams.value.findIndex(x=>x.id===pick)
     pick=null
     if(match<0)throw Error('原队已过期，请重新选择')
     filters.page=1+Math.floor(match/10)
     await open(teams.value[match],'trial')
    }
  }catch(e){if(!req.signal.aborted)error.value=String(e)}
  finally{if(!req.signal.aborted)busy.value=''}
}
watch(group,read,{immediate:true})
watch([choice,mode,()=>filters.axis,()=>filters.asc,group],()=>{filters.page=1;cancel()})
watch(()=>filters.page,cancel)
onBeforeUnmount(()=>{list?.abort();cancel()})
async function open(row:Result,action?:'trial'|'load'|'save',slot?:number){
  const g=group.value
  if(!g)return
  if(action==='trial'){
    const basis=mode.value
    const list=teams.value.map(r=>({anchor:r.team,routes:(r.advanced?(advanced(r)?[true,false]:[false,true]):[false]).map(alt=>({
      id:r.id+'-'+Number(alt)+(basis==='stock'?'':'-'+basis),compare:basis,dps:(alt?r.advanced!:r.regular)[0]/60,label:alt?'进阶':'常规',
      link:'?board='+encodeURIComponent(g.slug)+'&opening='+g.opening+'&axis='+(alt?'advanced':'regular')+'&pick='+r.id+'&driver='+r.leader+(basis==='stock'?'':'&gear='+basis),
      read:(s:AbortSignal)=>loadBoardPlan(props.board,g,r,alt,s)
    }))}))
    const at=teams.value.findIndex(x=>x.id===row.id)
    if(at>=0)await enter(list,at,list[at].routes[0],slot)
    return
  }
  if(!action && expanded.value?.preset.ref===row.id){cancel();return}
  cancel()
  const req=current=new AbortController()
  busy.value=row.id
  try {
    const item=await loadBoardPlan(props.board,g,row,advanced(row),req.signal)
    if(req.signal.aborted)return
    if(!action){expanded.value=item;return}
    await store.usePreset(item.preset,item.check,action,()=>!req.signal.aborted)
    if(req.signal.aborted)return
    if(action==='save')notice.value='已另存至我的方案'
    else window.scrollTo(0,0)
  }catch(e){if(!req.signal.aborted)error.value=String(e)}
  finally{if(!req.signal.aborted)busy.value=''}
}
</script>
<template>
  <section class="board card" aria-label="全配队榜">
    <div class="bar tuning">
      <select v-model="filters.slug" aria-label="计算档位">
        <option v-for="g in divisions" :key="g.slug" :value="g.slug">{{ g.slug==='native'?'原生默认装备 · 全角色 P0':(g.slug.startsWith('restored/')?'历史实装 · ':'旧公网单槽 · ')+(g.slug.includes('latest/')?'5301 · ':'5201 · ')+g.label }}</option>
      </select>
      <div class="pair">
        <button v-for="n in [100,0]" :key="n" :aria-pressed="filters.opening===n" :disabled="!board.groups.some(g=>g.slug===filters.slug&&g.opening===n)" @click="filters.opening=n">{{ n?'满能':'零能' }}</button>
      </div>
      <select v-if="board.joint" v-model="mode" aria-label="全配队配装口径">
        <option value="stock">上榜原装</option><option value="fixed">同轴联换</option><option value="paired">联换重排</option>
      </select>
      <div class="pair">
        <select v-model="filters.axis" aria-label="档案手法"><option value="all">全部手法</option><option value="regular">常规</option><option value="advanced">进阶</option></select>
        <select v-model="filters.asc" aria-label="档案排序"><option :value="false">团队 DPS ↓</option><option :value="true">团队 DPS ↑</option></select>
      </div>
      <span class="hint">单体 60 秒 · 四人出手</span><a :href="link">本档链接</a>
    </div>
    <p class="hint">{{ filters.slug.startsWith('restored/')?'历史实装与研读 · V6 规则':filters.slug==='native'?'全角色 P0 · 原生装备 · 不补空附记':'原生启示 · 保持研读和附记预算' }}<template v-if="mode!=='stock'"> · 联换含动机与附记。{{ mode==='paired'?'按起始手法筛选。':'' }}同名增益叠加待核。</template></p>
    <TeamPicker v-if="ids.length" v-model="choice" :ids="ids"/>
    <p v-if="board.partial" class="hint">部分分片已完成，暂不代表完整排名。</p>
    <p v-if="error" role="alert">{{ error }} <button class="btn" @click="read">重试</button></p>
    <p v-if="busy==='list'" role="status">正在校验榜单…</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <div v-if="group && data.length" class="bar">
      <b>{{ fmt(page.count) }} / {{ fmt(group.teams) }} 队</b>
      <span class="hint">{{ choice.driver?'锁定 '+name(choice.driver):'每队取已搜到的最高分主控' }} · {{ filters.axis==='advanced'?'仅展示有独立进阶轴的队伍':filters.axis==='regular'?'同档优先减少切人':'按实际总伤选优' }}</span>
      <div class="pager">
        <button class="btn btn-sm" :disabled="page.current===1" @click="filters.page--">上一页</button>
        {{ page.current }} / {{ page.pages }}
        <button class="btn btn-sm" :disabled="page.current===page.pages" @click="filters.page++">下一页</button>
      </div>
    </div>
    <p v-if="data.length && !teams.length">没有符合条件的队伍。请检查必带、排除和主控选择。</p>
    <article v-for="(r,i) in page.rows" :key="r.id" class="rank-row" :data-damage="damage(r)" :data-stock="score(r)[0]" :data-version="r.id">
      <div class="rank-line" @click="open(r,'trial')" style="cursor:pointer">
        <strong class="rank">#{{ (page.current-1)*10+i+1 }}</strong>
        <div class="lineup">
          <div v-for="(m,slot) in r.members" @click.stop="open(r,'trial',slot)" :key="m" :title="name(m)" :class="{lead:m===r.leader}">
            <img :src="CHARACTER_MAP.get(m)?.avatarUrl" alt=""/><span>{{ name(m) }}</span>
          </div>
        </div>
        <div class="metrics">
          <b>{{ dps(damage(r)) }} DPS</b>
          <small v-if="mode!=='stock'">原装 {{ dps(score(r)[0]) }}</small>
          <small>{{ r===first?'当前筛选首位':delta(r) }}</small>
        </div>
        <div class="figures">
          <span>主控 {{ name(r.leader) }} · {{ advanced(r)?'进阶':'常规' }}<template v-if="mode==='paired'">起点 · 重排详情见轴</template>
            <template v-else> · {{ score(r)[2] }} 步 · 切换 {{ score(r)[1] }} 次 · 绝技 {{ score(r)[4] }} 次</template>
          </span>
          <small v-if="r.advanced">进阶 {{ dps(divisionScore(r.advanced,mode)) }} / 常规 {{ dps(divisionScore(r.regular,mode)) }} DPS</small>
          <small v-else>未找到更高的独立进阶轴</small>
        </div>
        <div class="actions" @click.stop>
          <button v-if="mode==='stock'" class="btn btn-sm" @click="open(r)">{{ expanded?.preset.ref===r.id?'收起':'看配装' }}</button>
          <button class="btn btn-sm btn-primary" @click="open(r,'trial')">{{ mode==='stock'?'看轴与换装':'看联换与原装' }}</button>
        </div>
      </div>
      <p v-if="busy===r.id">正在本机重放…</p>
      <div v-if="expanded?.preset.ref===r.id" class="expanded">
        <div class="builds">
          <div v-for="m in expanded.check.input.team" :key="m.slot">
            <BuildSummary :m="m"/>
            <div class="bar"><button class="btn btn-sm" @click="jump(m.slot,'build')">看换装</button><button class="btn btn-sm" @click="jump(m.slot,'growth')">养成收益</button><button class="btn btn-sm" @click="jump(m.slot,'support')">换队友</button></div>
          </div>
        </div>
        <details v-if="expanded.history"><summary>V5 原装原轴与掉伤对照</summary>
          <p>同队初版公网常规 / 进阶 {{expanded.history.previous.join(' / ')}} DPS · 旧分使用 V5 木桩与毫秒时钟，不与现版相减。</p>
          <ClockReplay v-if="expanded.history.clock" :key="r.id" :history="expanded.history"/>
          <details v-for="(a,j) in expanded.history.axes" :key="j"><summary>{{['常规','进阶','简化'][j]}} · V5 {{a.dps?.toFixed(2)??'未复核'}} DPS · {{a.keys.length}} 步</summary>
            <p>{{a.offset}} 处非整刻 · {{a.step?'第 '+a.step+' 步 · '+a.ms+' ms':''}} {{a.error||'时点已转制'}}</p>
            <p style="max-height:200px;overflow:auto">{{a.keys.map(z=>z[0]+'ms '+z[1]).join(' → ')}}</p>
          </details>
        </details>
        <div class="bar">
          <span>{{ expanded.preset.row.method }} · 已重放 · 总伤 {{ fmt(score(r)[0]) }} · 动作重叠切换 {{ score(r)[3] }} 次 · 搜索调用 {{ expanded.calls }}</span>
          <button class="btn btn-sm" @click="open(r,'load')">载入配装和轴</button>
          <button class="btn btn-sm" @click="open(r,'save')">保存为我的方案</button>
        </div>
      </div>
    </article>
    <small class="hint">同队按四人去重，男女侦探不能同队。分数来自有限搜索。展开原装可查看排轴调用次数，重排预算见配装页。</small>
  </section>
</template>
<style scoped>
.board{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);padding:16px;font-size:.9375rem}
.board .btn,.board select,.board .pair button,.board .bar>a{min-height:44px}
.board .bar>a{display:inline-flex;align-items:center}
.board .actions .btn{font-size:.875rem}
.rank-line>*{min-width:0;overflow-wrap:anywhere}
.bar,.actions,.pager,.pair,.lineup,.lineup>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bar{gap:10px}
.board p{margin:0}
.tuning{gap:7px}
.tuning .hint{margin-left:auto}
.pager{margin-left:auto}
select,.pair,.expanded{border:0;background:var(--bg-subtle);color:inherit;border-radius:9px}
select{padding:9px;max-width:100%;font:inherit}
.pair{padding:3px;gap:2px}
.pair button{padding:6px 12px;cursor:pointer;background:transparent;border:0;color:inherit;font:inherit;border-radius:7px}
.pair [aria-pressed=true]{color:var(--accent);background:var(--bg-surface);box-shadow:var(--shadow-sm);font-weight:600}
.rank-row{border-top:1px solid var(--border-subtle);padding-top:12px}
.rank-line{display:grid;grid-template-columns:58px minmax(280px,1.6fr) minmax(138px,auto) minmax(182px,1fr) auto;gap:12px;align-items:center}
.rank,.metrics b,.lead{color:var(--accent);font-weight:650}
.rank,.metrics b{font-size:16px;font-variant-numeric:tabular-nums}
.lineup{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
.lineup>div{gap:5px;font-size:.875rem}
.lineup img{width:40px;height:40px;border-radius:50%;object-fit:cover}
.lead img{box-shadow:0 0 0 2px var(--accent)}
.hint,small{font-size:.875rem;line-height:1.6;color:var(--text-secondary)}
.expanded{padding:12px;margin-top:12px}
.builds{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:12px}
.builds div,.metrics,.figures{display:grid;gap:3px}
[role=alert]{color:var(--danger)}
@media(max-width:1050px){
.rank-line{grid-template-columns:42px 1fr auto;gap:8px}
.lineup>div{flex-direction:column}
.figures{grid-column:1/3}
.builds{grid-template-columns:repeat(2,1fr)}
}
@media(max-width:620px){
.board{padding:10px;gap:8px}
.tuning{display:grid;grid-template-columns:1fr 1fr;gap:5px 8px}
.tuning>:first-child,.tuning>.pair:nth-of-type(2){grid-column:1/-1}
.tuning>.hint{margin-left:0;grid-column:1/-1;grid-row:4;padding-right:5em}
.tuning>a{grid-column:2;grid-row:4;justify-self:end}
.tuning .pair button{padding-inline:5px}
.tuning select{min-width:0}
.board :deep(.faces){gap:5px}
.rank-line{grid-template-columns:46px minmax(0,1fr)}
.lineup img{width:36px;height:36px}
.lineup>div{font-size:.8125rem;text-align:center}
.metrics{grid-column:1/-1;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.builds{grid-template-columns:1fr}
.pair{width:100%;flex-wrap:nowrap}
.pair button{flex:1}
.bar .pair select{width:0;min-width:0;flex:1}
.bar select{width:100%}
.rank,.metrics b{font-size:1rem}
.figures{grid-column:1/-1;font-size:.875rem}
.actions{grid-column:1/-1}
.actions button{flex:1}
.pager{margin-left:0}
}
</style>
