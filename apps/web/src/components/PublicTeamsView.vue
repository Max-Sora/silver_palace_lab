<script lang="ts">
import { reactive, ref } from 'vue'
import { initialQuery } from '../storage/presetCatalog'
const q = reactive(initialQuery())
const page = ref(1)
const tab = ref(new URLSearchParams(location.search).has('preset')||new URLSearchParams(location.search).has('board')?'全部档案':'配队排行榜')
import { emptyChoice } from '../storage/rosterBoard'
const selection = ref(emptyChoice())
</script>
<script setup lang="ts">
import { decimal, signed } from '../storage/gearDisplay'
import {installDesk,enter,presetRoute,loadError} from '../composables/teamDesk'
import RankHome from './RankHome.vue'
import { computed, defineAsyncComponent, onBeforeUnmount, shallowRef, watch } from 'vue'
import { CHARACTER_MAP, ACTION_MAP, ENEMY_MAP, MOTIVE_MAP, computeTeamStats, createDefaultFormulaConfig } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import { clearQuery, matchesPreset, matchesTeam, getCatalog, getPreset, slicePage, formName, historyPage, linkedHistory, getOriginal,
  type Preset, type Catalog, type HistoryItem, type Original, type PresetCheck } from '../storage/presetCatalog'
import { decodeShareCode, ShareReplayError, type Snapshot } from '../storage/shareCode'
import { buildCompactRotationGroups, buildSquadCards } from './rotationPresentation'
import TeamPicker from './TeamPicker.vue'
import OriginalRecord from './OriginalRecord.vue'
import RotationPresentation from './RotationPresentation.vue'
const BoardView = defineAsyncComponent(() => import('./RosterBoard.vue'))
const Pilot = defineAsyncComponent(() => import('./PilotTeamsView.vue'))
const remote = import.meta.env.VITE_PILOT_FEED === '1'
const store = useLabStore()
const showRank=ref(tab.value==='配队排行榜')
watch(tab,t=>{if(t==='配队排行榜')showRank.value=true})
const catalog = shallowRef<Catalog>()
const err = ref(''), msg = ref(''), busy = ref(''), code = ref('')
const invalidShare=shallowRef<Snapshot>()
const preview = shallowRef<Awaited<ReturnType<typeof decodeShareCode>>>()
const selected = reactive<Record<string, string>>({})
const detail = shallowRef<{ id: string; check: PresetCheck }>()
const raw = shallowRef<{ id: string; record: Original }>()
const past = shallowRef<HistoryItem[]>([])
const archived = computed(() => tab.value === '历史对照')
const linkedGroups=computed(()=>new Set(catalog.value?.entries.filter(e=>e.archive).map(e=>e.group)))
const groups = computed(() => catalog.value?.groups.filter(g => !archived.value || g.shard || linkedGroups.value.has(g.id)) ?? [])
const profile = computed(() => groups.value.find(g => g.id === q.group))
const tabs = computed(() => ['配队排行榜','常用档','历史与研究', ...(catalog.value?.board ? ['全配队榜'] : []), '全部档案', '我的方案', ...(catalog.value?.groups.some(g => g.shard)||linkedGroups.value.size ? ['历史对照'] : []),
  ...(catalog.value?.blocked?.length ? ['待迁移'] : []), ...(remote ? ['试点榜'] : [])])
const entries = computed(() => catalog.value?.entries ?? [])
const names = (id: string) => CHARACTER_MAP.get(id)?.name ?? id
const common = computed(() => groups.value.filter(g => ['常用','原生示例'].includes(g.section)))
const shortcuts = computed(() => [...common.value.filter(g => !g.id.endsWith('-0') && !/K[24]-/.test(g.id)),
  ...groups.value.filter(g => ['legacy/P0','legacy/all4','legacy/five','legacy/P6R1'].includes(g.id))])
const all = computed(() => entries.value.flatMap(p => p.row.members))
const distinct = <T,>(values: T[]) => [...new Set(values)]
const ids = computed(() => distinct([...all.value, ...past.value.flatMap(r => r.members)].map(m => m.id)))
const weapons = computed(() => distinct([...all.value, ...past.value.flatMap(r => r.members)].flatMap(m => m.motive ? [m.motive] : [])))
const variants = computed(() => {
  const m = new Map<string, Preset[]>()
  for (const p of entries.value) {
    if (!m.has(p.ref)) m.set(p.ref, [])
    m.get(p.ref)!.push(p)
  }
  return m
})
function priority(p: Preset) {
  const i = shortcuts.value.findIndex(g => g.id === p.group)
  return i < 0 ? shortcuts.value.length : i
}
function version(p: Preset) {
  if (p.variant) return p.variant
  if (p.ref === 'afu') return p.title.split(' · ').at(-1)
  if (p.form === 'search' && p.archive) return p.row.method.split(' · ')[0] + '档重搜'
  return formName[p.form]
}
const choice = computed({
  get: () => ({...selection.value,driver:q.driver}),
  set: v => { selection.value=v; q.driver=v.driver; q.member='' },
})
function applies(ids:string[]) {
  return selection.value.must.every(id=>ids.includes(id)) && !selection.value.omit.some(id=>ids.includes(id))
}
const asc=ref(false),source=ref('')
function better(a:Preset,b:Preset){
 return b.row.damage/b.row.seconds-a.row.damage/a.row.seconds||a.row.switches-b.row.switches||a.row.steps-b.row.steps||a.id.localeCompare(b.id)
}
function model(p:Preset){return p.form==='easy'?'easy':p.row.route}
function keyFor(p:Preset){
 const r=p.row
 return [r.enemyId,r.seconds,r.opening,r.members[r.driver].id,...r.members.map(m=>m.id+'.'+m.potential).sort()].join('/')
}
const winners=computed(()=>{
 const hits=new Map<string,Preset[]>(),filter={...q,form:'',group:profile.value?.alias||q.group}
 for(const p of entries.value){
  if(tab.value==='常用档'&&!p.variant)continue
  if(tab.value==='历史与研究'&&p.variant)continue
  if(tab.value==='常用档'&&!common.value.some(g=>g.id===p.group))continue
  if(!matchesPreset(p,filter)||!applies(p.row.members.map(m=>m.id))||q.form&&model(p)!==q.form)continue
  if(source.value==='base'&&p.variant==='V6 联合优化')continue
  if(source.value==='cap'&&p.row.members.some(m=>(MOTIVE_MAP.get(m.motive??'')?.rarity??9)>4||Number(m.refinement)>1))continue
  const k=keyFor(p),list=hits.get(k)??[]
  list.push(p);hits.set(k,list)
 }
 return [...hits.values()].map(v=>v.sort(better)).sort((a,b)=>asc.value?-better(a[0],b[0]):better(a[0],b[0]))
})
const results=computed(()=>slicePage(winners.value.map(v=>v[0]),page.value,10))
const siblings=computed(()=>new Map(winners.value.map(v=>[v[0].id,v])))
const deskRows=computed(()=>winners.value.map(v=>({anchor:v[0].id,routes:v.map(presetRoute)})))
function openDesk(p:Preset,at?:number){
 const i=winners.value.findIndex(v=>v.some(x=>x.id===p.id))
 const list=i<0?[{anchor:p.id,routes:(variants.value.get(p.ref)??[p]).map(presetRoute)}]:deskRows.value
 void enter(list,Math.max(i,0),presetRoute(p),at)
}
function browse(t:string){
 go(t==='预设配队'?'常用档':t)
 if(!catalog.value)void start()
}
function home(){go('配队排行榜');window.scrollTo(0,0)}
window.addEventListener('sp-home',home)
const uninstall=installDesk()
onBeforeUnmount(()=>{uninstall();window.removeEventListener('sp-home',home)})
watch([asc,source],()=>page.value=1)
const historyRows = computed(() => slicePage(past.value.filter(r => matchesTeam(r,q) && applies(r.members.map(m=>m.id)) && [r.id,r.title||'',...r.members.map(m=>names(m.id))].join(' ').includes(q.search.trim())),page.value))
const blockedRows = computed(() => slicePage((catalog.value?.blocked ?? []).filter(r => !q.group || r.group===q.group),page.value))
const pager = computed(() => archived.value ? historyRows.value : tab.value === '待迁移' ? blockedRows.value : results.value)
const presentation = computed(() => {
  const d = detail.value?.check
  if (!d) return
  const { team, enemyId, steps } = d.input
  const cards = buildSquadCards(team, computeTeamStats(team, ENEMY_MAP.get(enemyId)!).members, d.summary.slots)
  const ult = steps.find(s => ACTION_MAP.get(s.actionId)?.skillType === 'Ultimate')
  return { cards, groups: buildCompactRotationGroups(d.timeline.events, cards, steps),
    first: ult ? names(team[ult.slot].characterId!) + ' · 第 ' + (steps.indexOf(ult)+1) + ' 步' : '无' }
})
let controller: AbortController | undefined
function cancel() {
  controller?.abort()
  err.value = msg.value = busy.value = ''
  raw.value = detail.value = undefined
}
async function request(id: string, run: (signal: AbortSignal) => Promise<void>) {
  cancel()
  const ctrl = controller = new AbortController()
  busy.value = id
  try { await run(ctrl.signal) }
  catch (e) { if (!ctrl.signal.aborted) err.value = e instanceof Error ? e.message : '载入失败，请重试' }
  finally { if (!ctrl.signal.aborted) busy.value = '' }
}
onBeforeUnmount(cancel)
function go(t: string, group = '') {
  cancel()
  selection.value=emptyChoice()
  tab.value = t;source.value=''
  Object.assign(q, t === '常用档' && !group ? {...initialQuery(),form:''} : clearQuery(), {group})
  if (t === '历史对照' && !group) q.group = groups.value[0]?.id ?? ''
  page.value = 1
}
watch([q, tab, selection], () => {
  page.value = 1
  for (const key in selected) delete selected[key]
}, { flush:'sync' })
watch([q, page, tab, selection], () => { if (busy.value !== '目录' && busy.value !== '历史') cancel() }, {flush:'sync'})
function fetchPast() {
  past.value = []
  const g = profile.value
  if (!archived.value || !g) { if (busy.value === '历史') cancel(); return }
  if(!g.shard){
    past.value=linkedHistory(entries.value,g.id)
    if(busy.value==='历史')cancel()
    return
  }
  void request('历史', async signal => {
    const data = await historyPage(g,signal)
    if (!signal.aborted) past.value = data
  })
}
watch([profile,tab], fetchPast)
function use(p: Preset, action?: 'load'|'save'|'trial'|'default') {
  if (!action && detail.value?.id === p.id) return cancel()
  return request(p.id, async signal => {
    const check = await getPreset(p,signal)
    if (signal.aborted) return
    if (!action) { detail.value = { id:p.id,check }; return }
    await store.usePreset(p,check,action,() => !signal.aborted)
    if (signal.aborted) return
    if (action === 'save') msg.value = '已保存独立副本，可在「我的方案」重开。'
    else window.scrollTo(0,0)
  })
}
function original(id: string, key: string, group?: string) {
  if (raw.value?.id === id) return cancel()
  void request(id, async signal => {
    const record = await getOriginal(key,signal,group,id)
    if (!signal.aborted) raw.value = {id,record}
  })
}
function link(p: Preset) {
  const u = new URL(location.pathname,location.origin)
  u.searchParams.set('preset',p.id)
  return u.href
}
async function start() {
  await request('目录',async signal => {
    const data = await getCatalog(signal)
    if (signal.aborted) return
    catalog.value = data
    if(archived.value&&!profile.value)q.group=groups.value[0]?.id??''
    const url = new URL(location.href)
    if(data.board && url.searchParams.has('board')){go('全配队榜');url.searchParams.delete('board');return}
    const id = url.searchParams.get('preset')
    if (!id) return
    const entry = data.entries.find(p => p.id===id)
    if (!entry) throw Error('当前包缺少此预设。请切换到对应版本，或清除条件。')
    url.searchParams.delete('preset')
    window.history.replaceState(null,'',url)
    go('全部档案',entry.group)
    q.search = entry.ref
    openDesk(entry)
  })
}
function readShare() {
  preview.value = invalidShare.value = undefined
  const text=code.value.trim()
  void request('分享码',async signal => {
    try {
      const item = await decodeShareCode(text,createDefaultFormulaConfig())
      if (!signal.aborted&&code.value.trim()===text) preview.value = item
    } catch(err) {
      if(signal.aborted||text!==code.value.trim())return
      if(err instanceof ShareReplayError)invalidShare.value=err.draft
      throw err
    }
  })
}
if(tab.value!=='配队排行榜')void start()
</script>

<template>
  <RankHome v-if="showRank" v-show="tab==='配队排行榜'" @browse="browse"/>
  <section v-if="tab!=='配队排行榜'" class="shelf" :class="{'division-open':tab==='全配队榜'}" aria-label="预设配队与轴">
    <div class="card controls">
      <header><h2>预设配队与轴</h2>
        <select v-if="tab==='全配队榜'" class="division-tabs" aria-label="切换目录分区" :value="tab" @change="go(($event.target as HTMLSelectElement).value)">
          <option v-for="t in tabs" :key="t" :value="t">{{ t }}</option>
        </select>
        <nav aria-label="目录分区">
        <button v-for="t in tabs" :key="t" :aria-pressed="t===tab" @click="go(t)">{{ t }}</button>
      </nav></header>
      <template v-if="catalog && tab!=='我的方案' && tab!=='试点榜' && tab!=='全配队榜'">
        <div v-if="!archived && tab!=='待迁移'" class="picks">
          <button v-for="g in shortcuts" :key="g.id" :aria-pressed="g.id===q.group" @click="go('全部档案',g.id)">{{ g.label.replace(' · 满能','') }}</button>
          <button v-if="entries.some(p=>p.edition)" @click="go('全部档案');q.search='系列转制'">启示转制</button>
        </div>
        <div class="line">
          <select v-if="!archived" v-model="asc" aria-label="团队排序"><option :value="false">团队 DPS ↓</option><option :value="true">团队 DPS ↑</option></select>
          <select v-if="!archived" v-model="source" aria-label="版本限制"><option value="">全部版本</option><option value="base">仅原装</option><option value="cap">动机 ≤4★ R1</option></select>
          <select aria-label="档案"  :value="q.group" @change="go(tab==='常用档'?'全部档案':tab,($event.target as HTMLSelectElement).value)">
            <option v-if="!archived" value="">{{ tab==='常用档'?'全部常用档':'全部档案' }}</option>
            <optgroup v-for="s in distinct(groups.map(g=>g.section))" :key="s" :label="s">
              <option v-for="g in groups.filter(g=>g.section===s)" :key="g.id" :value="g.id">{{ g.label }}</option>
            </optgroup>
          </select>
          <template v-if="tab!=='待迁移'">
            <select v-if="!archived" v-model="q.form" aria-label="轴类型"><option value="">全部手法</option><option v-for="(v,k) in {regular:formName.regular,advanced:formName.advanced,easy:formName.easy}" :key="k" :value="k">{{ v }}</option></select>
            <select v-if="!archived" v-model="q.seconds" aria-label="时长"><option value="">全部时长</option><option v-for="n in distinct(entries.map(p=>p.row.seconds)).sort((a,b)=>a-b)" :key="n" :value="String(n)">{{ n }} 秒</option></select>
            <select v-if="!archived" v-model="q.opening" aria-label="开局"><option value="">全部开局</option><option value="100">满能</option><option value="0">零能</option></select>
            <input v-model="q.search" type="search" aria-label="搜索" :placeholder="archived?'角色、名称、原档 ID':'角色、名称、预设 ID'" />
          </template>
          <button class="btn btn-sm" @click="go(archived||tab==='待迁移'?tab:'全部档案')">清除条件</button>
        </div>
        <TeamPicker v-if="tab!=='待迁移'" v-model="choice" :ids="ids"/>
        <details v-if="tab!=='待迁移'">
          <summary>更多筛选 · 主控、成员、潜能、动机与目标</summary>
          <div class="line">
            <select v-model="q.driver" aria-label="主控"><option value="">全部主控</option><option v-for="id in ids" :key="id" :value="id">{{ names(id) }}</option></select>
            <select v-model="q.member" aria-label="成员"><option value="">任意成员</option><option v-for="id in ids" :key="id" :value="id">{{ names(id) }}</option></select>
            <select v-model="q.potential" aria-label="主控潜能"><option value="">主控潜能</option><option v-for="n in 7" :key="n" :value="String(n-1)">P{{ n-1 }}</option></select>
            <select v-model="q.motive" aria-label="动机"><option value="">全部动机</option><option v-for="id in weapons" :key="id" :value="id">{{ MOTIVE_MAP.get(id)?.name ?? id }}</option></select>
            <select v-if="!archived" v-model="q.enemy" aria-label="目标"><option value="">全部目标</option><option v-for="id in distinct(entries.map(p=>p.row.enemyId))" :key="id" :value="id">{{ ENEMY_MAP.get(id)?.name }}</option></select>
          </div>
        </details>
        <p v-if="profile">{{ profile.query }} {{ profile.reason }}
          <button v-if="profile.shard && !archived && tab!=='待迁移'" class="btn btn-sm" @click="go('历史对照',profile.id)">历史原档 · {{ profile.count }}</button>
        </p>
      </template>
    </div>
    <p v-if="busy" role="status">正在读取并校验…</p>
    <p v-if="msg" role="status">{{ msg }}</p>
    <p v-if="loadError" role="alert">{{loadError}}</p>
    <p v-if="err" role="alert" class="failure">{{ err }} <button class="btn" @click="archived?fetchPast():start()">重新读取</button></p>
    <BoardView v-if="catalog?.board && tab==='全配队榜'" :board="catalog.board"/>
    <Pilot v-else-if="remote && tab==='试点榜'" />
    <template v-else-if="tab==='我的方案'">
      <div class="card line">
        <input v-model="code" placeholder="粘贴 SP1 分享码" @input="preview=invalidShare=undefined" />
        <button class="btn" @click="readShare">预览分享码</button>
        <button v-if="invalidShare" @click="store.importPlazaRotation(invalidShare)">打开待修复草稿</button>
        <template v-if="preview">
          <b>{{ preview.title }} · {{ preview.steps.length }} 步 · {{ (preview.totalDamage/preview.totalSeconds).toFixed(2) }} DPS</b>
          <button class="btn" @click="store.importPlazaRotation(preview)">在排轴中打开</button>
        </template>
      </div>
      <p v-if="!store.savedPlans.value.length">当前浏览器尚无本机方案。可从常用档保存副本。</p>
      <article v-for="plan in store.savedPlans.value" :key="plan.id" class="card line">
        <strong>{{ plan.title }}</strong>{{ plan.steps.length }} 步 · {{ plan.rotationSettings?.battleWindowTicks ? decimal(plan.totalDamage*10/plan.rotationSettings.battleWindowTicks) : '存档 '+plan.dps }} DPS
        <button class="btn" @click="store.loadSavedPlan(plan)">打开副本</button>
        <button class="btn btn-sm" @click="store.loadSavedPlan(plan,'build')">编辑配装</button>
        <button v-if="entries.some(p=>p.id===plan.preset?.id)" class="btn btn-sm" @click="go('全部档案');q.search=plan.preset!.id">查看原预设</button>
      </article>
    </template>
    <template v-else-if="catalog">
      <header>
        <strong>{{ pager.count }} {{ archived?'条历史记录':tab==='待迁移'?'条待迁移记录':'组预设' }}</strong>
        <div class="line">
          <button class="btn btn-sm" :disabled="pager.current===1" @click="page--">上一页</button>
          {{ pager.current }} / {{ pager.pages }}
          <button class="btn btn-sm" :disabled="pager.current===pager.pages" @click="page++">下一页</button>
        </div>
      </header>
      <p v-if="!pager.count && !busy && !err" class="card">
        {{ profile?.shard && !archived ? '本档暂无匹配的可执行手法。可查阅历史原档。' : '筛选无结果。请清除条件或切换档案。' }}
        <button v-if="catalog.blocked?.some(r=>r.group===q.group)" class="btn" @click="go('待迁移',q.group)">查看待迁移原因</button>
      </p>
      <template v-if="archived">
        <p>原始分数不参与当前计分。<template v-if="!profile?.shard">成员和筛选条件取自对应的 V6 转制队伍。</template>点击查看原装备与毫秒轴。</p>
        <article v-for="r in historyRows.rows" :key="r.id" class="card">
          <div class="line"><b v-for="(m,i) in r.members" :key="i">{{ i===r.driver?'主控 ':'' }}{{ names(m.id) }} P{{ m.potential }} R{{ m.refinement }}</b>
            <span v-if="r.originalFile">{{r.title}}</span>
            <span v-else>{{ r.steps.join(' / ') }} 步 · 旧版 {{ r.dps.join(' / ') }} DPS</span>
            <button class="btn btn-sm" @click="original(r.id,r.raw,r.originalFile?undefined:q.group)">查看原档</button>
            <button v-if="r.linked||variants.has(q.group+'/'+r.id)" class="btn" @click="go('全部档案',q.group); q.search=r.id">查看转制</button>
          </div>
          <OriginalRecord v-if="raw?.id===r.id" :record="raw.record"/>
        </article>
      </template>
      <template v-else-if="tab==='待迁移'">
        <article v-for="r in blockedRows.rows" :key="r.id" class="card">
          <strong>{{ r.title }} · {{ r.steps }} 步</strong>
          <p>{{ r.members.map(m=>names(m.id)).join(' · ') }}　{{ r.reason }}</p>
          <button class="btn" @click="original(r.id,r.archive)">查看原档</button>
          <OriginalRecord v-if="raw?.id===r.id" :record="raw.record"/>
        </article>
      </template>
      <template v-else>
        <article v-for="(p,pi) in results.rows" :key="p.id" tabindex="0" @keydown.enter.self="openDesk(p)" @click="!($event.target as Element).closest('button,a,select,summary,details,.detail,.person')&&openDesk(p)"  class="card squad" :data-preset="p.id">
          <header><h3>#{{(results.current-1)*10+pi+1}} · {{p.title}} · {{version(p)}} · 实际{{model(p)==='advanced'?'进阶':model(p)==='easy'?'简化':'常规'}}</h3><strong class="score">{{ decimal(p.row.damage/p.row.seconds) }} <small>DPS</small></strong></header>
          <div class="members">
            <div v-for="(m,i) in p.row.members" :key="i" class="person" tabindex="0" role="button" @click="openDesk(p,i)" @keydown.enter.stop="openDesk(p,i)" :class="{driver:i===p.row.driver}">
              <img :src="CHARACTER_MAP.get(m.id)?.avatarUrl" alt=""/>
              <div><b>{{ names(m.id) }}</b><span>{{ i===p.row.driver?'主控 · ':'' }}P{{ m.potential }} {{ m.motive?'R'+m.refinement:'无动机' }}</span></div>
            </div>
          </div>
          <div class="modes">
            <button v-for="v in siblings.get(p.id)" :key="v.id" :aria-pressed="p.id===v.id" @click="openDesk(v)">
              {{ version(v) }} · {{decimal(v.row.damage/v.row.seconds)}} ({{signed(v.row.damage/v.row.seconds-p.row.damage/p.row.seconds)}})
            </button>
            <button v-if="p.archive" @click="original(p.id,p.archive)">V5 原装原轴</button>
          </div>
          <p v-if="variants.get(p.ref)!.some(v => v.id!==p.id && v.row.key===p.row.key)">当前轴与同组的其他入口相同。</p>
          <p v-if="p.edition">启示版本已转换 · 查看「配装与差异」核对原属性。</p>
          <p v-if="p.form==='search' && p.archive && !p.variant">保留原档配装，已重新搜索动作。</p>
          <p>{{ ENEMY_MAP.get(p.row.enemyId)?.name }} · {{ p.row.opening?'满能':'零能' }} · {{ p.row.seconds }} 秒 · {{ p.row.steps }} 步 · {{ p.row.switches }} 次切人</p>
          <p><span class="ok">✓ 回放通过</span>　{{ p.row.source }} · {{ p.row.method }} <span v-if="p.form==='advanced'||(p.form==='search' && p.row.seconds<30)"> · 极限样本，留意切人时点</span></p>
          <div class="line">
            <button class="btn primary" @click="openDesk(p)">看轴与换装</button>
            <button class="btn" @click="use(p,'load')">载入配装和轴</button>
            <button class="btn" @click="use(p)">{{ detail?.id===p.id?'收起':'配装与差异' }}</button>
            <button class="btn btn-sm" @click="use(p,'save')">保存为我的方案</button>
            <button class="btn btn-sm" @click="use(p,'default')">设为启动默认</button>
            <a :href="link(p)">直达链接</a>
          </div>
          <OriginalRecord v-if="raw?.id===p.id" :record="raw.record"/>
          <div v-if="detail?.id===p.id && presentation" class="detail">
            <div v-if="p.edition" class="edition">
              <strong>{{ names(p.edition.owner) }} · 少年的烦恼</strong>
              <p>旧版 Lv.60 · 三项研读 → 现版 Lv.1 · 单项研读</p>
              <p>现版按佩戴者攻击力提供全队重力增伤，最高 12%。旧版效果数值待核实，勿把两版分差当作换装收益。</p>
              <details><summary>查看映射编号</summary>启示 {{ p.edition.source }} → {{ p.edition.target }} · 效果 {{ p.edition.prior }} → {{ p.edition.current }}</details>
            </div>
            <p>{{ p.note }}</p>
            <p>首大 {{ presentation.first }} · 总伤 {{ p.row.damage.toLocaleString() }} · 直伤 {{ detail.check.summary.directDamage }} · 谐振 {{ detail.check.summary.resonanceDamage }}</p>
            <RotationPresentation :squad-cards="presentation.cards" :groups="presentation.groups" :total-seconds="p.row.seconds" :action-count="p.row.steps" show-build-details/>
          </div>
        </article>
      </template>
    </template>
  </section>
</template>

<style scoped>
.shelf,.squad,.controls { display:grid; gap:12px; grid-template-columns:minmax(0,1fr); min-width:0 }
.card { padding:16px; min-width:0 }
header,.line,.picks,nav,.modes,.person {display:flex;align-items:center;flex-wrap:wrap;gap:8px}
header {justify-content:space-between}
h2,h3,p {margin:0}
h2 {font-size:20px}
h3,.score {font-size:18px}
.score,.ok,a,summary,.driver b {color:var(--accent)}
p,.person span,summary,.line,a,small {font-size:13px;line-height:1.5}
p,.person span {color:var(--text-secondary);overflow-wrap:anywhere}
p[role=alert] {color:var(--danger)}
.failure {position:sticky;top:108px;z-index:4;background:var(--bg-surface);padding:10px;border-radius:8px;box-shadow:var(--shadow-sm)}
nav,.modes {background:var(--bg-subtle);border-radius:10px;padding:4px;gap:3px;width:fit-content}
nav button,.modes button,.picks button {padding:7px 12px;font-size:13px;border-radius:7px;border:none;color:inherit;cursor:pointer;background:transparent;font-family:inherit}
nav button[aria-pressed=true],.modes button[aria-pressed=true] {background:var(--bg-surface);color:var(--accent);box-shadow:var(--shadow-sm);font-weight:600}
.picks button[aria-pressed=true] {box-shadow: inset 0 0 0 1px var(--accent);background:var(--accent-soft);color:var(--accent)}
.picks button {background:var(--bg-subtle)}
.primary {background:var(--accent);color:white;font-weight:600}
button:not(:disabled):hover {box-shadow:inset 0 0 0 1px var(--accent)}
select,input {border:1px solid var(--border-subtle);background:var(--bg-subtle);border-radius:8px;padding:7px 9px;min-width:0;max-width:100%;font-size:13px;color:inherit}
input {flex:1;min-width:140px}
summary {cursor:pointer}
details .line {margin-top:8px}
.members {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.person {background:var(--bg-subtle);border-radius:10px;padding:8px;font-size:14px}
.driver {background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)}
.person span {display:block;font-variant-numeric:tabular-nums}
.person img {width:50px;height:50px;object-fit:cover;border-radius:9px}
.edition {padding:12px;background:var(--accent-soft);border-radius:10px;line-height:1.8}
.detail {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;overflow:auto}
@media(max-width:760px){
  .members {grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
  .card {padding:11px}
  .person {gap:4px;padding:5px;font-size:13px}
  .person span {font-size:11px}
  .person img {width:36px;height:36px}
  nav button,.modes button,.picks button {font-size:12px;padding:6px 8px}
  .line select {flex:1 0 38%}
  .line select:first-child {flex-basis:100%}
  .line input {min-width:110px}
  .picks {gap:5px}
  h3,.score {font-size:15px}
  nav {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));width:100%}
  nav button {padding:6px}
  .controls {gap:8px}
  .modes {max-width:100%}
  .modes button {font-size:11px;padding:6px}
  .squad {gap:8px}
}
.shelf{font-size:1rem;line-height:1.55}
.shelf :is(nav button,.btn,.modes button,.picks button,.line input,.line select){font-size:.9375rem;min-height:44px}
.shelf small,.person,.person span{font-size:.875rem}
.shelf .person img{width:42px;height:42px}
.shelf .score{font-size:1.375rem;font-variant-numeric:tabular-nums}
.shelf h3{font-size:1.05rem}
@media(max-width:520px){.shelf nav button{font-size:.875rem;padding:4px 1px}.shelf nav{grid-template-columns:repeat(3,minmax(0,1fr))}.shelf .line select{max-width:100%}}
.division-tabs{display:none}
@media(max-width:760px){
  .division-open .controls{padding:6px 10px}
  .division-open .controls nav{display:none}
  .division-open .controls h2{font-size:1rem;margin:0}
  .division-open .division-tabs{display:block;color:inherit;background:var(--bg-subtle);border:0;border-radius:8px;min-height:44px;font:inherit;padding-inline:8px;max-width:100%}
}
</style>
