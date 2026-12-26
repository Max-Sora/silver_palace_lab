<script setup lang="ts">
import { computed, nextTick, onMounted, onActivated, onDeactivated, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  ACTION_MAP, CHARACTER_MAP, MOTIVE_MAP, REVELATION_MAP, SUIT_MAP, CATALYST_MAP,
  getMotiveRefinement, getEquippedGear, getRevelationResearchEffects, computeTeamCatalystPower,
  getTeamCatalystPowerLimit, gearChoices, gearIssue, growthChoices, rankWindowGear, withGear,
  evaluateGear, optimizeWindowGear, measureInputs, shortlistGear,
  type CharacterLoadoutRankingResult, type GearChoice, type GearScope,
  type EquipmentReplay, type JointRequest, type JointResult, type WindowGearInput, type TeamMemberBuild,
} from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import {gearTask as callWorker,timing,cancelGear} from '../storage/gearCache'
import {bookSource} from '../storage/legacyEquipment'
import { decimal,bookVersion,motiveSource,dungeon,who } from '../storage/gearDisplay'
import JointExplore from './JointExplore.vue'
import JointAdvice from './JointAdvice.vue'
import { desk,openPanel,category,signature as inputSignature } from '../composables/teamDesk'
import LoadoutRankComparison from './LoadoutRankComparison.vue'

const props = defineProps<{ slot: number; focusGear?: 'motive' | 'suit' | 'book' | 'note' | 'growth'; query?:string }>()
const store = useLabStore()
const tabs = { motive: '动机', suit: '行装', book: '启示', note: '附记', growth: '养成' }
type Tab = keyof typeof tabs
const tab = ref<Tab>(props.focusGear ?? 'motive')
const scope = ref<GearScope>('theory')
const budget = ref(16)
const busy = ref('')
const error = ref('')
const feedback = ref('')
const includeCatalysts = ref(false)
const ranking = shallowRef<CharacterLoadoutRankingResult>()
const results = shallowRef<JointResult>()
const mode = ref<'fixed' | 'joint'>('fixed')
const selected = ref('')
const compareEl = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const all = ref(false)
const search=ref(props.query??''),cap=ref(5),noSig=ref(false),mixed=ref(false)
const selectedIds=ref<string[]>([])
function favorites():string[]{try{const a=JSON.parse(localStorage.getItem('sp-pins')||'[]');return Array.isArray(a)?a:[]}catch{return []}}
const pins=ref(favorites())
function pin(id:string){pins.value=pins.value.includes(id)?pins.value.filter(k=>k!==id):[id,...pins.value];try{localStorage.setItem('sp-pins',JSON.stringify(pins.value))}catch{}}
function mark(id:string){selectedIds.value=selectedIds.value.includes(id)?selectedIds.value.filter(k=>k!==id):[...selectedIds.value,id].slice(-5)}
const perfLabel=ref('')
let version = 0
const owner=Symbol()
function cancel(){version++;cancelGear(owner);busy.value=''}
onBeforeUnmount(cancel)

const q = computed<WindowGearInput>(() => {
  const field = measureInputs(store.timelineResult.value).field
  const preferred = store.team.value.findIndex(b => b.characterId === store.preferredDriver.value)
  const driverSlot = field[preferred] === Math.max(...field) ? preferred : field.indexOf(Math.max(...field))
  return {
    input: store.fixedInput.value!, slot: props.slot, config: store.formulaConfig.value, driverSlot,
    scope: scope.value, box: scope.value === 'owned' ? store.activeBox.value : undefined,
  }
})
import {mixWindow,type Pattern} from '../storage/mixedGear'
const shapes=ref<Pattern>('3+1'),depth=ref(0)
const mixes=shallowRef<ReturnType<typeof mixWindow>>()
async function explore(){
 if(!ranking.value||busy.value)return
 const n=++version
 const req={q:q.value,suits:ranking.value.suits,pattern:shapes.value,depth:depth.value}
 busy.value='逐组核对行装与原轴…';error.value=''
 try{
  const answer=await callWorker('mixed_gear',req,()=>mixWindow(req),owner)
  if(n!==version)return
  mixes.value=answer;mixed.value=true;all.value=true;selected.value=answer.best[0]?.id??''
  search.value='';mode.value='fixed'
 }catch(e){if(n===version)error.value=reason(e)}
 finally{if(n===version)busy.value=''}
}
const base: GearChoice = { id: 'current', kind: 'current', label: '当前配置', patch: {} }
const current = computed(() => q.value.input.team[props.slot])
const actor = computed(() => CHARACTER_MAP.get(current.value.characterId!)!)
const pool = computed(() => {
 if(!ranking.value)return [base]
 return [...(mixes.value?.best??[]),...gearChoices(q.value, ranking.value)].map(c=>{
   if(c.blocked||c.quickDps!=null||c.kind==='current')return c
   const r=evaluateGear(q.value,c)
   return {...c,quickDps:r.score?.dps,warning:r.problem}
 })
})
const rapid = computed(() => pool.value.find(c => c.kind === 'quick'&&!c.blocked&&allowed(c)))
const set = computed(() => {
  if (!ranking.value) return []
  if (tab.value === 'growth') return growthChoices(q.value).map(c => {
    if (c.blocked) return c
    const r = evaluateGear(q.value, c)
    return { ...c, quickDps: r.score?.dps, warning: r.problem }
  }).sort((a,b) => (b.quickDps ?? 0) - (a.quickDps ?? 0))
  return pool.value.filter(c => c.kind === tab.value || tab.value === 'suit' && c.kind === 'mixed')
})
const fixedBase = computed(() => evaluateGear(q.value, base))
const planned = computed(() => results.value?.rows.filter(r => r.choice.kind !== 'current')
  .sort((a, b) => (b.planned.score?.totalDamage ?? -1) - (a.planned.score?.totalDamage ?? -1)) ?? [])
const choices = computed(() => mode.value === 'fixed' ? set.value : planned.value.map(r => r.choice))
const sameLevel=ref(false)
const signature=computed(()=>({1001:'12051001',1002:'12051001',1501:'12053001'} as Record<string,string>)[current.value.characterId!])
const allowed=(c:GearChoice)=>(!sameLevel.value||!c.patch.revelationId||REVELATION_MAP.get(c.patch.revelationId)?.level===REVELATION_MAP.get(current.value.revelationId??'')?.level)&&(!c.patch.motiveId||c.patch.motiveId===current.value.motiveId||((MOTIVE_MAP.get(c.patch.motiveId)?.rarity??9)<=cap.value&&(!noSig.value||signature.value!==c.patch.motiveId)))
// Preserve event-dependent candidates whose value is missed by ranking only the held rotation.
function priority(c:GearChoice){
  if(c.kind==='book'){
    const id=REVELATION_MAP.get(c.patch.revelationId??'')?.affixId
    return id===9191&&actor.value.element==='重力'&&q.value.input.steps.some(s=>s.slot===props.slot&&ACTION_MAP.get(s.actionId)?.skillType==='ChainSkill')
  }
  return false
}
const validScore=(c:GearChoice)=>c.blocked||c.warning?-1:c.quickDps??-1
const matches=(c:GearChoice)=>[c.id,c.label,c.patch.motiveId,c.patch.revelationId,c.patch.gearIds?.join(' '),c.label.replace('莫戈','摩戈'),c.label.replace('奉承与真心','奉承与珍惜')].join(' ').toLowerCase().includes(search.value.trim().toLowerCase())
// The optimizer omits the currently equipped item from replacements. A name or ID
// lookup should still identify it, without presenting an inert item as a recommendation.
const heldMatch=computed(()=>{
  if(mode.value!=='fixed'||!search.value.trim())return
  const m=current.value
  const t=tab.value
  const entry=t==='motive'?MOTIVE_MAP.get(m.motiveId??''):t==='book'?REVELATION_MAP.get(m.revelationId??''):
    t==='suit'&&m.suitPieceCount===4?SUIT_MAP.get(m.suitId??''):undefined
  if(!entry||!matches({...base,id:entry.id,label:entry.name}))return
  return {label:entry.name,icon:entry.iconUrl,version:t==='book'?bookVersion(m.revelationId):t==='motive'?'共感 R'+m.motiveRefinement:'四件套'}
})
const matched=computed(()=>mode.value==='joint'?choices.value:choices.value
 .filter(c=>allowed(c)&&(mixed.value||c.kind!=='mixed'||search.value)&&matches(c))
 .sort((a,b)=>validScore(b)-validScore(a)||a.id.localeCompare(b.id)))
const displayedExtras=computed(()=>matched.value.filter(c=>pins.value.includes(c.id)||priority(c)))
const manual=computed(()=>[...new Set([...picked.value,...(mixes.value?.best??[])])].filter(allowed))
const visible=computed(()=>all.value||search.value?matched.value:matched.value.slice(0,6))
const picked=computed(()=>pool.value.filter(c=>selectedIds.value.includes(c.id)&&!c.blocked&&allowed(c)))
const summary=computed(()=>({legal:matched.value.filter(c=>!c.blocked).length,ran:matched.value.filter(c=>!c.blocked&&c.quickDps!=null).length}))
watch([search,mixed,cap,noSig,sameLevel],()=>{selected.value='';all.value=false})
const activeChoice = computed(() => {
  const list = matched.value
  if(mode.value==='fixed'&&selected.value==='quick'&&rapid.value)return rapid.value
  return list.find(c => c.id === selected.value) ?? matched.value.find(c => !c.blocked) ?? base
})
const headToHead = computed(() => results.value?.rows.find(r => r.choice.id === activeChoice.value.id))
const fixed = computed(() => headToHead.value?.fixed ?? evaluateGear(q.value, activeChoice.value))
const baseline = computed(() => results.value?.baseline ?? {
  choice: base, fixed: fixedBase.value, planned: {} as EquipmentReplay, calls: 0, legal: 0,
})
const rows = computed(() => {
  const a = baseline.value, b = headToHead.value
  return [
    { key: 'G0/A0', label: '原装 · 原轴', replay: a.fixed },
    { key: 'G1/A0', label: '换装 · 原轴', replay: fixed.value, compare: a.fixed },
    ...(b ? [
      { key: 'G0/R0', label: '原装 · 重排', replay: a.planned },
      { key: 'G1/R1', label: '换装 · 重排', replay: b.planned, compare: a.planned },
    ] : []),
  ]
})
const chosen = computed(() => mode.value === 'joint' ? headToHead.value?.planned : fixed.value)
const alternative = computed(() => withGear(q.value.input.team, props.slot, activeChoice.value))
const edited = computed(() => alternative.value[props.slot])
const display = decimal
const signed = (n: number) => (n > 0 ? '+' : '') + display(n)
function delta(value?: number, from?: number) {
  if (value === undefined || from === undefined) return '—'
  const change = value - from
  return signed(change) + (from ? ` (${change > 0 ? '+' : ''}${(change / from * 100).toFixed(2)}%)` : '')
}
const metric = (r: EquipmentReplay) => r?.score?.dps
function entryDps(c: GearChoice) {
  if (c.blocked) return
  if (mode.value === 'joint') return planned.value.find(r => r.choice.id === c.id)?.planned.score?.dps
  return c.warning ? undefined : c.quickDps
}
const benchmark = computed(() => metric(mode.value === 'joint' ? baseline.value.planned : fixedBase.value))
const firstBest = computed(() => Math.max(1, benchmark.value ?? 0, ...choices.value.map(c => entryDps(c) ?? 0)))
function detail(b: TeamMemberBuild) {
  const m = MOTIVE_MAP.get(b.motiveId ?? '')
  const book = REVELATION_MAP.get(b.revelationId ?? '')
  const suit = SUIT_MAP.get(b.suitId ?? '')
  const pieces = getEquippedGear(b)
  const power = computeTeamCatalystPower(b === edited.value ? alternative.value : q.value.input.team)
  return {
    motive: m ? `${m.name} · ${m.profession} · ${m.rarity}★ · Lv.${b.motiveLevel ?? 80} R${b.motiveRefinement}` : '无动机',
    effects: m && getMotiveRefinement(m, b.motiveRefinement)?.desc,
    book: book ? `${book.name} · ${book.rarity}★ · Lv.${book.level} · 研读 ${b.revelationStudyLevels.slice(0,book.substats.length).join('/')}` : '无启示',
    passive: book?.passiveText,
    suit: suit?.name ?? (pieces.length ? '混搭' : '无行装'),
    parts: pieces.map(p => `${p.name} ${p.rarity}★ Lv.${p.level} +${p.refinement}`).join(' / '),
    suitEffect: [suit?.effectText, suit?.threshold?.desc].filter(Boolean).join(' '),
    notes: getRevelationResearchEffects(b.revelationResearch).map(n => n.label).join(' / ') || '无附记',
    power, icon: m?.iconUrl, bookIcon: book?.iconUrl, suitIcon: suit?.iconUrl,
  }
}
const configRows = computed(() => [detail(current.value), detail(edited.value)])
const beforeAfter = computed(() => [current.value, edited.value].map((b, i) => {
  const { kind, label, icon } = activeChoice.value
  const c = configRows.value[i]
  const m = MOTIVE_MAP.get(b.motiveId ?? '')
  const r = REVELATION_MAP.get(b.revelationId ?? '')
  if (kind === 'motive') return { name: m ? `${m.name} R${b.motiveRefinement}` : '未装备', icon: c.icon, effect: c.effects }
  if (kind === 'book') return { name: r ? `${r.name} · ${r.rarity}★` : '未装备', icon: c.bookIcon, effect: c.passive }
  if (kind === 'suit' || kind === 'mixed') return { name: c.suit, icon: c.suitIcon, effect: c.suitEffect }
  if (kind === 'note') return { name: c.notes }
  return i ? { name: label, icon } : { name: '当前配置' }
}))
const personalPct = computed(() => {
  const start = (mode.value === 'joint' ? baseline.value.planned : fixedBase.value).score?.damageBySlot[props.slot]
  const end = chosen.value?.score?.damageBySlot[props.slot]
  return start && end != null ? end * 100 / start : null
})
const limit = computed(() => getTeamCatalystPowerLimit(q.value.config.maxTeamCatalystPower))
const changedName = computed(() => activeChoice.value.label)
const reportMode = computed(() => scope.value === 'theory' ? '同研读、同附记预算 · 启示只换五星，按记录等级' :
  scope.value === 'owned' ? '只用当前仓库实物，整队检查占用' : '跟随原启示星级与附记预算')
const title = (c: GearChoice) => c.kind === 'motive' ? c.label + ' R' + c.patch.motiveRefinement :
  c.kind === 'book' ? c.label+' · '+bookVersion(c.patch.revelationId) : c.label
function reason(err: unknown) { return err instanceof Error ? err.message : '无法完成当前计算' }
function scrollHead() { if(panel.value?.closest('.team-desk'))return;nextTick(() => panel.value?.scrollIntoView({ block: 'start' })) }
function select(c: GearChoice) {
  selected.value = c.id
  feedback.value = ''
  nextTick(() => compareEl.value?.scrollIntoView({ block: 'start' }))
}
function chooseTab(t: Tab) {
  search.value=''
  tab.value = t
  if(t!=='growth'&&panel.value?.closest('.team-desk'))category.value=t
  mode.value = 'fixed'
  selected.value = ''
  all.value = false
  feedback.value = ''
}
let suspended=false,stale=false
async function refresh() {
  if(suspended){stale=true;return}
  stale=false
  cancel()
  const n = ++version
  ranking.value = results.value = undefined
  mixes.value=undefined
  selectedIds.value=[]
  const then=performance.now(),hit=timing.hits
  mode.value = 'fixed'
  selected.value = error.value = busy.value = ''
  all.value = false
  if (!q.value.input) return
  try {
    const data: WindowGearInput = JSON.parse(JSON.stringify(q.value))
    const problem = gearIssue(data, base) || fixedBase.value.problem
    if (problem) throw new Error(problem)
    busy.value = '正在按当前练度评估原轴…'
    const rank = await callWorker('window_loadout', data, () => rankWindowGear(data),owner)
    if (n !== version) return
    if (rank.baselineDps !== metric(fixedBase.value)) throw new Error('基准不一致，请重新载入')
    perfLabel.value=(timing.hits>hit?'缓存命中':'候选实算')+' · '+Math.round(performance.now()-then)+' ms'
    ranking.value = rank
  } catch (err) { if (n === version) error.value = reason(err) }
  finally { if (n === version) busy.value = '' }
}
watch(() => JSON.stringify(q.value), refresh, { immediate: true })
watch(() => props.focusGear, k => { if(!suspended&&k&&tab.value!==k)chooseTab(k) })
onDeactivated(()=>{suspended=true;if(busy.value)stale=true;cancel()})
onActivated(()=>{
 suspended=false
 if(props.focusGear&&props.focusGear!==tab.value)chooseTab(props.focusGear)
 if(stale)void refresh()
})
onMounted(scrollHead)

async function joint(only?: GearChoice,forced=false) {
  if (busy.value || !ranking.value) return
  const n = ++version
  error.value = feedback.value = ''
  busy.value = '重新搜索原装和候选手法…'
  const include=pool.value.filter(c=>!c.blocked&&allowed(c)&&priority(c)).map(c=>c.id)
  const request: JointRequest = { ...q.value, include, budget: budget.value, rounds: 2, seed: 103,
    choices: only ? [only] : forced?picked.value:undefined, catalysts: !only && includeCatalysts.value }
  const rank = ranking.value
  try {
    const then=performance.now(),hit=timing.hits
    if(!request.choices){
      const extras=manual.value
      const choices=shortlistGear(q.value,pool.value.filter(allowed),[...include,...extras.map(c=>c.id)])
      // Include measured cross-book winners even if neither single swap improved.
      if(scope.value!=='owned'&&desk.value?.joint&&desk.value.original===inputSignature()){
        const personal=desk.value.joint.personal.find(p=>p.slot===props.slot)
        for(const x of [personal?.cross,personal?.winner])if(x?.score)choices.push({id:'joint-'+x.route,label:x.route,kind:'quick',patch:x.patch})
      }
      request.choices=choices.filter(c=>c.kind!=='current'&&allowed(c))
    }
    const res = await callWorker<JointResult>('window_gear', { request, rank }, () => optimizeWindowGear(request, rank),owner)
    if(n===version)perfLabel.value=(timing.hits>hit?'缓存命中':'联动实算')+' · '+Math.round(performance.now()-then)+' ms'
    if (n !== version) return
    results.value = res
    mode.value = 'joint'
    selected.value = only?.id ?? (res.best.choice.id === 'current' ? planned.value[0]?.choice.id : res.best.choice.id) ?? ''
    all.value = false
    scrollHead()
  } catch (err) { if (n === version) error.value = reason(err) }
  finally { if (n === version) busy.value = '' }
}
function apply(plan: EquipmentReplay | undefined, choice: GearChoice, jump = false) {
  if (!plan?.steps || !plan.score || busy.value) return
  try {
    const problem = gearIssue(q.value, choice)
    if (problem) throw new Error(problem)
    const team = withGear(q.value.input.team, props.slot, choice)
    store.applyWindowPlan({ ...q.value.input, team, steps: plan.steps }, plan.score.totalDamage)
    feedback.value = '已应用 ' + choice.label + '，后续以当前装备为基准'
    if (jump) { store.activePage.value = 'timeline';openPanel('看轴');window.scrollTo(0, 0) }
    else scrollHead()
  } catch (err) { error.value = reason(err) }
}
const metrics = [
  ['totalDamage', '总伤害'], ['directWithoutExecution', '直伤（不含处决）'], ['execution', '处决'], ['resonanceDamage', '谐振'],
  ['resonanceCount', '谐振次数'], ['skills', '技能次数'], ['ultimates', '绝技次数'], ['switches', '切换次数'],
] as const
const spanNames = computed(() => [...new Set(rows.value.flatMap(r => r.replay.spans?.map(s => s.name) ?? []))])
function firstUlt(r: EquipmentReplay) {
  const tick = r.score?.firstUltimate[props.slot]
  return tick != null ? (tick / 10).toFixed(1) + ' 秒' : '—'
}
const pct = (n?: number) => n == null ? '—' : (n * 100).toFixed(1) + '%'
async function saveAlternative() {
  const r = chosen.value
  if (!r?.score || !r.steps) return
  try {
    await store.savePlanCopy({ ...q.value.input, team: alternative.value, steps: r.steps }, r.score.totalDamage,
      (actor.value.name + ' · ' + changedName.value).slice(0, 60))
    feedback.value = '候选已另存，当前配置未改变'
  } catch (err) { error.value = reason(err) }
}
async function saveCopy() {
  try {
    await store.saveCurrentPlan((store.planTitle.value || actor.value.name) + ' · 配装试算', store.planNote.value, true)
    feedback.value = '已另存到本机方案'
  } catch (err) { error.value = reason(err) }
}
</script>

<template>
  <section ref="panel" class="window-gear" aria-label="配装与手法">
    <header class="options">
      <div class="tabline">
        <button type="button" class="btn btn-sm" :class="{ 'btn-primary': mode === 'fixed' }" @click="chooseTab(tab)">沿用原轴</button>
        <button type="button" class="btn btn-sm" :class="{ 'btn-primary': mode === 'joint' }"
          :disabled="!!busy || !ranking" @click="joint()">配装与手法一起优化</button>
        <select v-model="scope" class="field-select" :disabled="!!busy" aria-label="装备范围">
          <option value="theory">公开理论</option><option value="owned">个人仓库</option><option value="recorded">历史同星</option>
        </select>
        <details class="limits">
          <summary>搜索范围</summary>
          <div class="row">
            <label>每项每轮
              <select v-model.number="budget" class="field-select" :disabled="!!busy">
                <option v-for="n in [8, 16, 48, 120]" :key="n" :value="n">{{ n }} 次</option>
              </select>
            </label>
            <label><input v-model="includeCatalysts" type="checkbox" :disabled="!!busy" /> 加试全队催化剂</label>
          </div>
          <small>最多两轮，保留当前配置。比较前列、资源变化、团队增益和部分两两组合。每轮将领先轴交叉复验，未穷举。</small>
        </details>
      </div>
      <div class="row baseline">
        <span>{{ actor.name }} · {{ store.windowTicks.value! / 10 }} 秒</span>
        <strong v-if="fixedBase.score">原装 {{ display(fixedBase.score.dps) }} DPS</strong>
        <span>{{ reportMode }}</span>
      </div>
      <div v-if="feedback || store.jointUndo.value || store.jointRedo.value" class="row action-row">
        <span role="status">{{ feedback }}</span>
        <button v-if="store.jointUndo.value" class="btn btn-sm" @click="store.undo(); feedback = '已恢复上一套配装和排轴'">撤销替换</button>
        <button v-if="store.jointRedo.value" class="btn btn-sm" @click="store.redo(); feedback = '已重做'">重做替换</button>
        <button class="btn btn-sm" @click="store.activePage.value = 'timeline';openPanel('看轴')">查看当前轴</button>
        <button class="btn btn-sm" @click="saveCopy()">另存配置</button>
      </div>
    </header>
    <JointExplore v-if="tab!=='growth'&&q.input" :q="q" :manual="manual" :budget="budget" :cap="cap" :exclude-motive="noSig?signature:undefined" :only-same="sameLevel" :disabled="!!busy"/>
    <details v-if="tab!=='growth'&&desk?.joint&&desk.original===inputSignature()" class="joint-more">
      <summary>上榜原装 · 联换建议与同分替换</summary>
      <JointAdvice :slot="slot"/>
    </details>
    <div v-if="error" class="problem" role="alert">{{ error }} <button class="btn btn-sm" @click="refresh">重新检查</button></div>
    <button v-if="!busy&&!ranking&&error" class="btn btn-sm" @click="refresh">重试</button>
    <div v-if="busy" role="status" class="pending">{{ busy }} <progress /><button class="btn btn-sm" @click="cancel();if(!ranking)error='已取消'">取消计算</button></div>
    <template v-if="ranking">
      <div v-if="mode === 'fixed'" class="row category">
        <button v-for="(name, k) of tabs" :key="k" class="btn btn-sm" :aria-pressed="tab === k" :disabled="!!busy" @click="chooseTab(k)">{{ name }}</button>
        <button v-if="rapid" class="btn btn-sm" :disabled="!!busy" @click="select(rapid)">快速组合对照</button>
      </div>
      <div v-if="mode==='fixed'" class="quicktools">
        <input type="search" placeholder="装备名或 ID" aria-label="检索换装" v-model="search">
        <template v-if="tab==='motive'"><select v-model.number="cap" aria-label="动机上限"><option :value="5">全部动机</option><option :value="4">≤ 4★</option><option :value="3">≤ 3★</option></select>
        <label v-if="signature"><input v-model="noSig" type="checkbox"> 排除本人专属</label></template>
        <label v-if="tab==='book'"><input type="checkbox" v-model="sameLevel"> 只比同等级</label>
        <label v-if="tab==='suit'"><input type="checkbox" v-model="mixed"> 含散件混搭</label>
        <details v-if="tab==='suit'&&mixed">
         <summary>按部位组合实算</summary>
         <select v-model="shapes" aria-label="件数组合"><option v-for="s in ['3+1','2+2','2+1+1','1+1+1+1']">{{s}}</option></select>
         <select v-model="depth" aria-label="行装检索范围"><option :value="4">前 4 套</option><option :value="6">前 6 套</option><option :value="0">全部入池套装 · 较慢</option></select>
         <button :disabled="!!busy" @click="explore">计算混搭</button>
         <p>按入池套装各部位的版本和精炼组合。混搭失去四件效果，保留单件属性。</p>
         <small v-if="mixes">{{mixes.pattern}} · {{mixes.sets}} 套 · 原始组合 {{mixes.count}} / 合法代表 {{mixes.legal}} / 可回放 {{mixes.scored}} · 展示前 32 项</small>
        </details>
        <button v-if="activeChoice!==base&&tab!=='growth'" @click="pin(activeChoice.id)">{{pins.includes(activeChoice.id)?'取消收藏':'收藏'}}</button>
        <button v-if="activeChoice!==base&&tab!=='growth'" :disabled="!!activeChoice.blocked" @click="mark(activeChoice.id)">{{selectedIds.includes(activeChoice.id)?'移出对照':'加入对照'}}</button>
        <button :disabled="!!busy||!picked.length" @click="joint(undefined,true)">强制重排 {{picked.length}} / 5</button>
        <small v-if="priority(activeChoice)">含重力奇袭，保留触发型候选参加重排</small>
        <small>本类 {{choices.length}} · 匹配 {{matched.length}} · 可用 {{summary.legal}} · 原轴有分 {{summary.ran}} · {{perfLabel}}</small>
      </div>
      <p v-if="mode === 'fixed'" class="sub">{{ ranking.motives.length }} 件动机 · {{ ranking.suits.length }} 项行装 ·
        {{ ranking.revelations.length }} 本启示 · {{ ranking.researchNotes.length }} 项附记。灰色项注明限制。</p>
      <template v-else-if="results">
        <p class="sub">入围 {{ results.rows.length }} / {{ results.screened }} · {{ results.rounds }} 轮 × 每项至多 {{ results.budget }} 次 ·
          合法 {{ results.legal }} / {{ results.calls }} 次 · 交叉复验 {{ results.crossChecks }} 次 · {{ (results.elapsedMs / 1000).toFixed(1) }} 秒</p>
        <div class="row winner">本轮最高 {{ results.best.choice.label }} · {{ display(results.best.planned.score!.dps) }} DPS
          <button v-if="results.best.choice.kind === 'current' && results.best.planned.score!.totalDamage > fixedBase.score!.totalDamage"
            class="btn btn-sm" @click="apply(results.best.planned, base)">采用原装新轴</button>
        </div>
      </template>

      <details v-if="mode==='fixed'&&displayedExtras.length" class="pinned">
       <summary>收藏与值得重排的候选（{{displayedExtras.length}}）</summary>
       <button class="btn" v-for="c in displayedExtras" @click="select(c)">{{title(c)}} · {{priority(c)?'重力奇袭条件':'已收藏'}}</button>
      </details>
      <div v-if="heldMatch" class="held-match" role="status">
        <img v-if="heldMatch.icon" :src="heldMatch.icon" width="44" height="44" alt="">
        <span>当前装备 · {{heldMatch.label}}<small>{{heldMatch.version}} · 原装 {{display(fixedBase.score!.dps)}} DPS</small></span>
        <button class="btn btn-sm" @click="search=''">看其他候选</button>
      </div>
      <p v-if="!matched.length&&!heldMatch" class="sub">当前条件没有可用替代。请检查持有、槽位与养成上限。</p>
      <div class="choices">
        <button v-for="c in visible" :key="c.id" type="button" class="gear-choice" :disabled="!!busy" @click="select(c)"
          :aria-pressed="activeChoice.id === c.id" :class="{ excluded: !!c.blocked }">
          <img v-if="c.icon" :src="c.icon" alt="" />
          <span>{{ title(c) }}<small v-if="c.blocked">{{ c.blocked }}</small></span>
          <b v-if="entryDps(c) != null">{{ display(entryDps(c)!) }} DPS</b>
          <small v-else>{{ c.blocked ? '受限' : mode === 'fixed' ? '原轴失效' : '未找到合法轴' }}</small>
          <small v-if="entryDps(c) != null" :class="entryDps(c)! >= benchmark! ? 'gain' : 'loss'">{{ delta(entryDps(c), benchmark) }}</small>
        </button>
      </div>
      <button v-if="matched.length > 6 && !search" class="btn btn-sm show-all" @click="all = !all">
        {{ all ? '收起' : '查看全部 ' + matched.length + ' 项' }}
      </button>
      <section v-if="activeChoice.kind !== 'current'" ref="compareEl" class="compare" aria-label="换装对照" :aria-busy="!!busy">
        <div class="before-after">
          <div v-for="(part, i) in beforeAfter" :key="i" class="compare-name">
            <img v-if="part.icon" :src="part.icon" alt="" />
            <strong>{{ part.name }}</strong>
          </div>
        </div>
        <div class="outcomes">
          <div v-for="cell in rows" :key="cell.key" class="outcome" :data-cell="cell.key">
            <span>{{ cell.label }}</span>
            <template v-if="cell.replay.score">
              <b>{{ display(cell.replay.score.dps) }} <small>DPS</small></b>
              <small v-if="cell.compare" :class="cell.replay.score.dps >= (cell.compare.score?.dps ?? 0) ? 'gain' : 'loss'">
                {{ delta(cell.replay.score.dps, metric(cell.compare)) }}
              </small>
            </template>
            <small v-else class="loss">{{ cell.replay.problem }}</small>
          </div>
        </div>
        <div v-if="chosen?.score && benchmark" class="bar">
          <LoadoutRankComparison :first="chosen.score.dps >= firstBest" :item="{
            pctOfBaseline: chosen.score.dps * 100 / benchmark, deltaDps: chosen.score.dps - benchmark, personalPctOfBaseline: personalPct,
            pctOfBest: Math.min(100, chosen.score.dps * 100 / firstBest),
          }" />
        </div>
        <div class="gear-desc">
          <p v-if="activeChoice.kind==='book'">{{bookSource(edited.revelationId)}}</p>
          <p v-if="activeChoice.kind==='motive'">{{motiveSource(edited.motiveId)}}</p>
          <p v-if="activeChoice.kind==='suit'||activeChoice.kind==='mixed'">副本 · {{[...new Set(getEquippedGear(edited).map(g=>dungeon(g.suitId)))].join(' / ')}}</p>
          <p v-if="mode==='fixed'&&fixed.score&&fixedBase.score">{{who(current)}} 个人变动 {{signed(((fixed.score.damageBySlot[slot]??0)-(fixedBase.score.damageBySlot[slot]??0))/q.input.totalSeconds)}} DPS</p>
          <p v-if="beforeAfter[0].effect"><b>原装</b>{{ beforeAfter[0].effect }}</p>
          <p v-if="beforeAfter[1].effect || activeChoice.description"><b>候选</b>{{ beforeAfter[1].effect || activeChoice.description }}</p>
        </div>
        <div class="row">
          <button v-if="mode==='fixed'" class="btn btn-sm" :disabled="!fixed.score||!!busy" @click="apply(fixed,activeChoice,true)">应用并看轴</button>
          <button v-if="mode === 'fixed'" class="btn btn-sm btn-primary" :disabled="!fixed.score || !!busy" @click="apply(fixed, activeChoice)">应用到当前队伍</button>
          <button v-if="mode === 'fixed'" class="btn btn-sm" :disabled="!!busy || !!activeChoice.blocked" @click="joint(activeChoice)">仅此项与原装重排</button>
          <button v-if="mode === 'joint'" class="btn btn-sm btn-primary" :disabled="!chosen?.score || !!busy" @click="apply(chosen, activeChoice)">一起应用</button>
          <button v-if="mode === 'joint'" class="btn btn-sm" :disabled="!chosen?.score || !!busy" @click="apply(chosen, activeChoice, true)">应用并看新轴</button>
          <button v-if="mode === 'joint'" class="btn btn-sm" :disabled="!fixed.score || !!busy" @click="apply(fixed, activeChoice)">只换装</button>
          <button class="btn btn-sm" :disabled="!chosen?.score || !!busy" @click="saveAlternative()">另存此方案</button>
        </div>
        <details>
          <summary>查看配装、效果与限制</summary>
          <div class="configs">
            <div v-for="(b,i) in configRows" :key="i">
              <b>{{ i ? '候选' : '原装' }}</b>
              <strong><img v-if="b.icon" :src="b.icon" alt="" />{{ b.motive }}</strong>
              <p>{{ b.effects || '未记录被动' }}</p>
              <strong><img v-if="b.bookIcon" :src="b.bookIcon" alt="" />{{ b.book }}</strong>
              <p>{{ b.passive }}</p>
              <span>附记 · {{ b.notes }}</span>
              <strong><img v-if="b.suitIcon" :src="b.suitIcon" alt="" />{{ b.suit }}</strong>
              <p>{{ b.parts }}</p><p>{{ b.suitEffect }}</p>
              <span>全队催化剂功率 {{ b.power }} / {{ limit }}</span>
            </div>
          </div>
          <p v-if="activeChoice.catalysts" v-for="m in alternative" :key="m.slot">
            {{ CHARACTER_MAP.get(m.characterId!)?.name }} · {{ m.catalystIds?.map(i => CATALYST_MAP.get(i)?.name).join(' / ') || '无催化剂' }}
          </p>
          <small>候选动机 · {{motiveSource(edited.motiveId)}}<br>候选启示 · {{bookSource(edited.revelationId)}}<br>{{reportMode}}</small>
        </details>
        <details>
          <summary>伤害拆解、首大与增益覆盖</summary>
          <div class="breakdown">
            <table>
              <thead><tr><th>全队</th><th v-for="r in rows" :key="r.key">{{ r.label }}</th></tr></thead>
              <tbody>
                <tr v-for="[key, name] of metrics" :key="key">
                  <th>{{ name }}</th>
                  <td v-for="r in rows" :key="r.key">{{ r.replay.score ? display(r.replay.score[key]) : '—' }}</td>
                </tr>
                <tr><th>本人首大</th><td v-for="r in rows" :key="r.key">{{ firstUlt(r.replay) }}</td></tr>
                <tr><th>动机触发</th><td v-for="r in rows" :key="r.key">{{ r.replay.triggers ?? '—' }}</td></tr>
                <tr><th>动机覆盖</th><td v-for="r in rows" :key="r.key">{{ pct(r.replay.uptime) }}</td></tr>
                <tr v-for="name in spanNames" :key="name"><th>{{ name }}</th>
                  <td v-for="r in rows" :key="r.key">{{ pct(r.replay.spans?.find(s => s.name === name)?.share) }}</td></tr>
              </tbody>
            </table>
          </div>
          <small>全队直伤扣除处决后单列，处决触发的谐振只计入谐振。首大使用战斗时间。按本人提供的增益区间取并集，分发多人只计一次规则触发。常驻和未记录的特殊被动显示 —。</small>
        </details>
        <details v-if="chosen?.steps">
          <summary>{{ mode === 'joint' ? '查看新轴' : '查看原轴' }} · {{ chosen.steps.length }} 步</summary>
          <ol class="sequence">
            <li v-for="s in chosen.steps" :key="s.id">
              <time>{{ (s.startTick / 10).toFixed(1) }} 秒</time>
              {{ CHARACTER_MAP.get(alternative[s.slot].characterId!)?.name }} · {{ ACTION_MAP.get(s.actionId)?.shortName }}
            </li>
          </ol>
        </details>
      </section>

    </template>
  </section>
</template>

<style scoped>
.held-match{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:10px;background:var(--bg-subtle);border-radius:10px}
.held-match span{min-width:130px;flex:1;font-weight:600}
.held-match small{display:block;font-weight:400;line-height:1.6}
.held-match img{object-fit:contain}
.window-gear { scroll-margin-top: 76px; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; font-size: .9375rem; font-variant-numeric: tabular-nums; }
.window-gear p { margin: 0; }
.tabline, .row, .compare-name, .pending, .configs strong { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
.options { display: grid; gap: 8px; }
.options select { width: auto; font-size: .875rem; padding: 5px 8px; }
.baseline, .sub, .outcome span, .configs p, .configs span, details > small, .gear-desc { font-size: .875rem; color: var(--text-secondary); line-height: 1.65; }
.baseline strong, .winner, .action-row { color: var(--accent); }
.category button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
.pending, .problem, .winner { padding: 9px; background: var(--bg-subtle); border-radius: 7px; }
.problem, .loss { color: var(--danger); }
.gain { color: var(--success); }
.compare { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); border: 1px solid var(--border-strong); padding: 12px; border-radius: 10px; }
.compare-name { flex-wrap: nowrap; min-width: 0; }
.compare-name strong { font-size: .9375rem; line-height: 1.45; overflow-wrap: anywhere; }
.compare-name img { flex-shrink: 0; }
.gear-desc b { padding-right: 6px; color: var(--text-primary); }
.gear-desc p + p { margin-top: 5px; }
.gear-desc p + p b { color: var(--accent); }
.window-gear img { width: 30px; height: 30px; object-fit: contain; border-radius: 5px; }
.before-after, .outcomes, .configs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.outcome { display: grid; align-content: start; gap: 2px; padding: 8px 10px; border-radius: 8px; background: var(--bg-subtle); }
.outcome:nth-child(even) { background: var(--accent-soft); }
.outcome b { font-size: 17px; }
.outcome b small { font-size: 11px; }
.outcome small, .gear-choice small { font-size: .875rem; }
.bar { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: 12px; }
details { border-top: 1px solid var(--border-subtle); padding-top: 6px; }
summary { color: var(--accent); font-weight: 600; cursor: pointer; padding: 3px 0; }
.limits { border: 0; padding: 0; font-size: .875rem; }
.limits[open] { flex-basis: 100%; }
.configs { gap: 14px; margin: 9px 0; }
.configs strong { margin-top: 9px; }
.configs p { overflow-wrap: anywhere; }
.breakdown { overflow-x: auto; margin: 8px 0; }
.breakdown table { min-width: 100%; border-collapse: collapse; font-size: .875rem; }
.breakdown th, .breakdown td { border-bottom: 1px solid var(--border-subtle); padding: 6px; text-align: right; white-space: nowrap; }
.breakdown th:first-child { text-align: left; }
.sequence { padding-left: 28px; max-height: 260px; overflow: auto; line-height: 1.85; }
.sequence time { display: inline-block; width: 64px; color: var(--text-secondary); }
.choices { display: grid; gap: 5px; }
.gear-choice { display: grid; grid-template-columns: auto minmax(0,1fr) auto minmax(112px, auto); align-items: center;
  padding: 8px; border: 1px solid var(--border-subtle); background: var(--bg-surface); border-radius: 8px; gap: 8px; text-align: left;
  color: var(--text-primary); font: inherit; cursor: pointer; }
.gear-choice span { grid-column: 2; overflow-wrap: anywhere; }
.gear-choice small { display: block; }
.gear-choice > small:last-child { text-align: right; }
.gear-choice:hover { background: var(--bg-hover); }
.gear-choice[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); }
.gear-choice.excluded { color: var(--text-secondary); background: var(--bg-subtle); }
.show-all { justify-self: start; }
@media (max-width: 680px) {
  .window-gear { scroll-margin-top: 196px; }
  .compare { padding: 9px; }
  .bar, .configs { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .gear-choice { grid-template-columns: auto 1fr auto; gap: 5px; font-size: .875rem; }
  .gear-choice > small { grid-column: 2 / -1; }
  .outcome { padding: 6px; }
  .compare-name { gap: 4px; }
  .compare-name strong { font-size: .875rem; }
  .compare-name img { width: 24px; height: 24px; }
}
 .window-gear{container:gear / inline-size;font-size:1rem;line-height:1.5}
.window-gear :is(button,summary,.btn,.field-select,input[type=search],select){min-height:44px;font-size:.9375rem}
.window-gear :is(button,.btn){white-space:normal;overflow-wrap:anywhere;line-height:1.35}
.window-gear .gear-choice{font-size:1rem;border-radius:11px}
.window-gear summary{cursor:pointer;display:flex;align-items:center;color:var(--accent)}
.window-gear summary:before{content:'›';font-size:1.2em;margin-right:6px}
.window-gear details[open]>summary:before{transform:rotate(90deg)}
.window-gear img{width:42px;height:42px}
.window-gear small{font-size:.875rem}
.window-gear .choices{overflow:visible;max-height:none}
.window-gear .compare{scroll-margin-top:150px}
.window-gear .compare-name strong{font-size:1.0625rem}
.window-gear .pinned button{width:100%;margin-bottom:5px}
.quicktools{overflow-wrap:anywhere}
@container gear (max-width:740px){
 .gear-choice{grid-template-columns:auto minmax(0,1fr) auto;gap:6px}
 .gear-choice>small:last-child{grid-column:2/-1}
 .configs,.bar,.before-after{grid-template-columns:minmax(0,1fr)}
 .outcomes{grid-template-columns:repeat(2,minmax(0,1fr))}
 .quicktools,.options,.gear-choice,.category,.compare{min-width:0}
 .window-gear input[type=search]{max-width:100%;min-width:100px}
 .tabline,.row{flex-wrap:wrap}
 .compare-name{min-width:0}
 .outcome b{white-space:normal;overflow-wrap:anywhere}
}
@container gear (max-width:400px){
 .gear-choice{grid-template-columns:auto minmax(0,1fr)}
 .gear-choice b{grid-column:2}.gear-choice>small:last-child{text-align:left}
 .gear-choice>img{grid-row:span 2}
}
</style>
