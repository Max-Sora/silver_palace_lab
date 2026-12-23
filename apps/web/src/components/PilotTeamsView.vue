<script lang="ts">
import { reactive } from 'vue'
// Keep the last filters on return without persisting a trial to the workspace.
const filters = reactive({ opening: 100, driver: '', member: '', route: 'regular', seconds: 60, page: 1 })
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { CHARACTERS, CHARACTER_MAP, ENEMY_MAP, computeTeamStats } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import { checkPage, verifyFile, type PublicTeam, type TeamFile, type TeamPage } from '../storage/teamReview'
import { buildCompactRotationGroups, buildSquadCards } from './rotationPresentation'
import RotationLoadButtons, { type RotationDestination } from './RotationLoadButtons.vue'
import RotationPresentation from './RotationPresentation.vue'

const store = useLabStore()
const rules = __REVIEW_RULES__
const page = shallowRef<TeamPage>()
const loading = ref(false)
const failure = ref('')
const pending = ref('')
const detailError = ref('')
const detail = shallowRef<Awaited<ReturnType<typeof verifyFile>>>()
let listQuery: AbortController | undefined
let itemQuery: AbortController | undefined
const fmt = (n: number) => n.toLocaleString('zh-CN')
const title = (r: PublicTeam) => {
  const m = r.members[r.driver]
  return `${CHARACTER_MAP.get(m.id)?.name} P${m.potential} · ${r.route === 'regular' ? '常规' : '进阶'}${r.seconds} 秒`
}
const presentation = computed(() => {
  const d = detail.value
  if (!d) return
  const team = d.input.team
  const cards = buildSquadCards(team, computeTeamStats(team, ENEMY_MAP.get(d.input.enemyId)!).members, d.summary.slots)
  return { cards, groups: buildCompactRotationGroups(d.timeline.events, cards, d.input.steps) }
})
async function fetchJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(new URL('./pilot/' + path, document.baseURI), {
    mode: 'same-origin', credentials: 'omit', redirect: 'error', signal, cache: 'no-store',
  })
  if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error('试点数据暂时不可用')
  return res.json()
}
async function loadPage() {
  listQuery?.abort()
  itemQuery?.abort()
  const request = listQuery = new AbortController()
  failure.value = detailError.value = pending.value = ''
  loading.value = true
  detail.value = page.value = undefined
  const params = new URLSearchParams({ rules })
  for (const [k, value] of Object.entries(filters)) params.set(k, String(value))
  try {
    const data = await fetchJson<TeamPage>('teams?' + params, request.signal)
    if (request.signal.aborted) return
    const checked = checkPage(data, rules)
    if (checked.page !== filters.page || checked.rows.some(r => r.opening !== filters.opening || r.route !== filters.route ||
        r.seconds !== filters.seconds || filters.driver && filters.driver !== r.members[r.driver].id ||
        filters.member && !r.members.some(m => m.id === filters.member))) throw new Error('当前条件尚未覆盖')
    page.value = checked
  } catch (error) {
    if (!request.signal.aborted) failure.value = error instanceof Error ? error.message : '试点列表加载失败'
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}
watch(() => [filters.route, filters.opening, filters.driver, filters.member, filters.seconds], () => { filters.page = 1 }, { flush: 'sync' })
watch(filters, loadPage, { immediate: true })
onBeforeUnmount(() => { listQuery?.abort(); itemQuery?.abort() })

async function select(row: PublicTeam, destination?: RotationDestination) {
  itemQuery?.abort()
  const request = itemQuery = new AbortController()
  detailError.value = ''
  if (detail.value?.row.key === row.key && !destination) { detail.value = undefined; return }
  pending.value = row.key
  try {
    if (detail.value?.row.key !== row.key) {
      detail.value = undefined
      const file = await fetchJson<TeamFile>('team/' + row.key + '.json', request.signal)
      const checked = await verifyFile(file, row, rules)
      if (request.signal.aborted) return
      detail.value = checked
    }
    if (destination && detail.value) {
      store.openTrial(detail.value.input, { title: title(row), source: row.source, driver: row.members[row.driver].id }, destination)
      window.scrollTo(0, 0)
    }
  } catch (error) {
    if (!request.signal.aborted) detailError.value = error instanceof Error ? error.message : '排轴载入失败'
  } finally {
    if (!request.signal.aborted) pending.value = ''
  }
}
</script>

<template>
  <section class="public-teams" aria-label="公共配队">
    <div class="card filters">
      <div class="feed-title">
        <h2>试点队伍</h2><span class="source">公开预计算</span>
        <span v-if="page" class="muted">已覆盖 {{ page.scenarios }} 个场景</span>
      </div>
      <div class="controls">
        <div class="segmented" role="group" aria-label="手法选择">
          <button type="button" :aria-pressed="filters.route === 'regular'" @click="filters.route = 'regular'">常规</button>
          <button type="button" :aria-pressed="filters.route === 'advanced'" @click="filters.route = 'advanced'">进阶</button>
        </div>
        <div class="segmented" role="group" aria-label="初始充能">
          <button type="button" :aria-pressed="filters.opening === 100" @click="filters.opening = 100">满能</button>
          <button type="button" :aria-pressed="filters.opening === 0" @click="filters.opening = 0">零能</button>
        </div>
        <label>站场角色<select v-model="filters.driver" class="field-select" aria-label="站场角色">
          <option value="">不限</option>
          <option v-for="c in CHARACTERS" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select></label>
        <label>包含成员<select v-model="filters.member" class="field-select" aria-label="包含成员">
          <option value="">不限</option>
          <option v-for="c in CHARACTERS" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select></label>
        <label>时长<select v-model.number="filters.seconds" class="field-select" aria-label="时长">
          <option v-for="n in [15, 30, 60, 90, 120]" :key="n" :value="n">{{ n }} 秒</option>
        </select></label>
        <button type="button" class="btn btn-sm" @click="Object.assign(filters, { driver: '', member: '', seconds: 60, page: 1 })">清除筛选</button>
      </div>
      <p class="muted">
        {{ filters.route === 'regular' ? '常规在本组最高伤害 1% 以内优先少切换、少按键。' : '进阶展示本组已验证的最高伤害，可能需要紧凑衔接。' }}
        固定战斗时长，四人都出场。历史队伍按本版规则重算，与玩家投稿和本机试算分开。
      </p>
    </div>

    <div v-if="loading" class="card muted" role="status">读取试点队伍…</div>
    <div v-else-if="failure" class="card" role="alert">{{ failure }} <button class="btn btn-sm" @click="loadPage">重新读取</button></div>
    <div v-else-if="!page?.count" class="card" role="status">当前条件尚未覆盖。试试 60 秒或放宽角色筛选。</div>
    <template v-else>
      <div class="list-summary">
        <strong>团队秒伤 · {{ page.count }} 队</strong>
        <nav v-if="page.pages > 1" aria-label="试点翻页">
          <button type="button" class="btn btn-sm" :disabled="page.page <= 1" @click="filters.page--">上一页</button>
          <span>{{ page.page }} / {{ page.pages }}</span>
          <button type="button" class="btn btn-sm" :disabled="page.page >= page.pages" @click="filters.page++">下一页</button>
        </nav>
      </div>
      <p v-if="detailError" class="problem" role="alert">{{ detailError }}</p>
      <article v-for="(row, i) in page.rows" :key="row.key" class="card team">
        <div class="line">
          <div>
            <div class="lead">
              <span class="position">{{ (page.page - 1) * page.pageSize + i + 1 }}</span>
              <strong>{{ CHARACTER_MAP.get(row.members[row.driver].id)?.name }}站场</strong>
              <span class="source">{{ row.source }}</span>
            </div>
            <div class="metrics"><b>{{ fmt(row.dps) }}</b> DPS</div>
            <div class="muted">{{ ENEMY_MAP.get(row.enemyId)?.name }} · {{ row.seconds }} 秒</div>
          </div>
          <div class="members">
            <button v-for="(m,index) in row.members" :key="m.id" type="button" class="member"
              :class="{ driver: index === row.driver }" :title="'只看包含' + CHARACTER_MAP.get(m.id)?.name + '的队伍'"
              @click="filters.member = filters.member === m.id ? '' : m.id">
              <img alt="" :src="CHARACTER_MAP.get(m.id)?.avatarUrl" />
              <span>{{ CHARACTER_MAP.get(m.id)?.name }}<small>P{{ m.potential }} · {{ m.motive ? 'R' + m.refinement : '无动机' }}</small></span>
            </button>
          </div>
          <div class="route">
            <strong>{{ row.steps }} 步 · 切换 {{ row.switches }} 次</strong>
            <span class="muted">{{ row.method }} · {{ row.plans }} 条候选</span>
            <span v-if="page.shared?.includes(row.key)" class="matched">常规与进阶同轴</span>
          </div>
          <div class="actions">
            <RotationLoadButtons @load="select(row, $event)" />
            <button type="button" class="toggle" :aria-expanded="detail?.row.key === row.key" @click="select(row)">
              {{ pending === row.key ? '正在复核…' : detail?.row.key === row.key ? '收起详情 ▴' : '查看配装与手法 ▾' }}
            </button>
          </div>
        </div>
        <div v-if="detail?.row.key === row.key && presentation" class="expanded">
          <p>本机重放一致 · 总伤 {{ fmt(row.damage) }} · 直伤 {{ fmt(detail.summary.directDamage) }} · 谐振 {{ fmt(detail.summary.resonanceDamage) }}</p>
          <RotationPresentation :squad-cards="presentation.cards" :groups="presentation.groups"
            :total-seconds="row.seconds" :action-count="row.steps" show-build-details />
        </div>
      </article>
    </template>
  </section>
</template>

<style scoped>
.public-teams { display: grid; gap: 12px; font-variant-numeric: tabular-nums; }
.public-teams > *, .line > * { min-width: 0; }
.feed-title, .controls, .lead, .list-summary, nav, label, .member { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.feed-title h2, p { margin: 0; }
.source, .position { padding: 3px 7px; background: var(--accent-soft); color: var(--accent); border-radius: 5px; font-size: 12px; }
.controls { margin: 15px 0 10px; gap: 12px; }
.segmented { display: flex; background: var(--bg-subtle); padding: 3px; border-radius: 8px; }
.segmented button, .toggle, .member { font: inherit; color: inherit; border: none; background: transparent; cursor: pointer; }
.segmented button { padding: 6px 14px; border-radius: 6px; }
.segmented button[aria-pressed=true] { background: var(--bg-surface); color: var(--accent); box-shadow: var(--shadow-sm); font-weight: 600; }
label { gap: 5px; }
.muted { font-size: 12px; color: var(--text-secondary); line-height: 1.6; }
.list-summary { justify-content: space-between; padding: 0 3px; }
.line { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(430px, 2.5fr) minmax(145px, .85fr) auto; align-items: center; gap: 16px; }
.lead { gap: 6px; }
.metrics { margin: 4px 0; color: var(--accent); font-weight: 600; font-size: 12px; }
.metrics b { font-size: 26px; letter-spacing: -.5px; }
.members { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; }
.member { flex-direction: column; padding: 5px 0; gap: 5px; text-align: center; font-size: 13px; line-height: 1.4; border-radius: 8px; }
.member:hover { background: var(--bg-hover); }
.member img { height: 48px; width: 48px; border-radius: 10px; object-fit: cover; background: var(--bg-subtle); }
.member.driver img { box-shadow: 0 0 0 2px var(--gold); }
.member small { display: block; color: var(--text-secondary); }
.route, .actions { display: grid; gap: 6px; }
.matched { color: var(--success); font-size: 12px; }
.toggle { color: var(--accent); font-size: 13px; padding: 4px; }
.toggle:hover { text-decoration: underline; }
.problem { color: var(--danger); }
.expanded { border-top: 1px solid var(--border-subtle); margin-top: 16px; padding-top: 14px; }
.expanded p { margin-bottom: 12px; }
@media (max-width: 1150px) {
  .line { grid-template-columns: 1fr 1fr; }
  .members, .actions { grid-column: 1 / -1; }
  .route { grid-area: 1 / 2; text-align: right; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; }
}
@media (max-width: 620px) {
  .controls { gap: 10px; }
  label { display: grid; flex: 1; }
  label select { min-width: 72px; max-width: 100%; width: 100%; }
  .line { gap: 10px; }
  .member { font-size: 12px; }
  .member img { width: 40px; height: 40px; }
  .actions { justify-content: center; }
}
</style>
