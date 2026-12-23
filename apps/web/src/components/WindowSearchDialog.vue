<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import {
  CHARACTER_MAP, ACTION_MAP, checkReviewTeam, fixedWindow, inputKey, measureInputs, searchBattleWindow,
  type WindowRequest, type WindowSearchReport, type WindowPlan, type RotationStartResources,
} from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import { callWorker } from '../workers/engineClient'

const emit = defineEmits<{ close: [] }>()
const store = useLabStore()
const { team, fixedInput } = store
const dialog = ref<HTMLDialogElement>()
const field = measureInputs(store.timelineResult.value).field
const presetSlot = team.value.findIndex(m => m.characterId === store.preferredDriver.value)
const driver = ref(presetSlot < 0 ? field.indexOf(Math.max(...field)) : presetSlot)
const opening = ref<'keep' | 'full' | 'empty'>('keep')
const useSeed = ref(!!store.steps.value.length)
const budget = ref(180)
const allowedLoss = ref(1)
const seed = ref(103)
const requireAll = ref(true)
const working = ref(false)
const error = ref('')
const result = shallowRef<WindowSearchReport>()
const options = computed(() => result.value ? [
  { label: '进阶', plan: result.value.best },
  { label: '常规', plan: result.value.regular },
] : [])
const resources = computed<RotationStartResources | undefined>(() => {
  if (opening.value === 'keep') return fixedInput.value?.rotationSettings.startResources
  return Object.fromEntries(team.value.filter(b => b.characterId).map(b => {
    const id = b.characterId!
    return [id, { ...fixedInput.value?.rotationSettings.startResources?.[id],
      ultimate: opening.value === 'full' ? CHARACTER_MAP.get(id)!.ultMax : 0 }]
  }))
})
const same = computed(() => result.value?.best && result.value.regular &&
  inputKey(result.value.best.steps) === inputKey(result.value.regular.steps))
let era = 0
watch([driver, useSeed, budget, allowedLoss, seed, requireAll, opening, fixedInput], () => {
  era++
  result.value = undefined
  error.value = ''
}, { deep: true })
onMounted(() => dialog.value?.showModal())
async function run() {
  const target = fixedInput.value
  if (!target || working.value) return
  const ver = ++era
  error.value = ''
  result.value = undefined
  working.value = true
  try {
    checkReviewTeam(target.team, store.formulaConfig.value)
    if (!Number.isInteger(seed.value) || !Number.isFinite(allowedLoss.value)) throw new Error('种子或常规容差无效')
    const request: WindowRequest = {
      team: target.team, enemy: store.enemy.value, config: store.formulaConfig.value,
      battleTicks: target.rotationSettings.battleWindowTicks!, driverSlot: driver.value, requireAll: requireAll.value,
      startResources: resources.value, tolerance: allowedLoss.value / 100, budget: budget.value, seed: seed.value,
      ...(useSeed.value && { warmStarts: [target.steps] }),
    }
    const response = await callWorker<WindowSearchReport>('window_search', request, () => searchBattleWindow(request))
    if (ver === era) result.value = response
  } catch (err) { error.value = err instanceof Error ? err.message : '计算未完成' }
  finally { working.value = false }
}
function apply(plan: WindowPlan) {
  const input = fixedInput.value
  if (!input) return
  try {
    const rotationSettings = fixedWindow(input.rotationSettings.battleWindowTicks!, resources.value)
    store.applyWindowPlan({ ...input, steps: plan.steps, rotationSettings }, plan.score.totalDamage)
    dialog.value?.close()
  } catch (err) { error.value = err instanceof Error ? err.message : '复验失败' }
}
</script>

<template>
  <dialog ref="dialog" class="window-search" aria-label="固定窗搜轴" @close="emit('close')">
    <header><strong>固定 {{ fixedInput?.totalSeconds }} 秒 · 本机搜轴</strong>
      <button type="button" class="btn btn-sm" @click="dialog?.close()">关闭</button></header>
    <p>按战斗时间结算至窗尾，包括脱手命中。未要求下一轮能原样循环。</p>
    <fieldset :disabled="working">
      <label>站场角色
        <select v-model.number="driver" class="field-select">
          <option v-for="m in team" :key="m.slot" :value="m.slot">{{ CHARACTER_MAP.get(m.characterId ?? '')?.name ?? '空位' }}</option>
        </select>
      </label>
      <label>绝技充能
        <select v-model="opening" class="field-select">
          <option value="keep">保留原开场</option><option value="full">全员满能</option><option value="empty">全员零能</option>
        </select>
      </label>
      <label>重放预算
        <select v-model.number="budget" class="field-select">
          <option v-for="n in [60, 180, 674, 1500]" :key="n" :value="n">{{ n }} 次</option>
        </select>
      </label>
      <label>固定种子<input v-model.number="seed" class="field-input" type="number" step="1" /></label>
      <label>常规容差 (%)<input v-model.number="allowedLoss" class="field-input" type="number" min="0" max="100" step="0.1" /></label>
      <div>
        <label><input v-model="requireAll" type="checkbox" />四人均行动</label>
        <label><input v-model="useSeed" type="checkbox" :disabled="!store.steps.value.length" />沿用当前轴作起点</label>
      </div>
    </fieldset>
    <button class="btn btn-primary" type="button" :disabled="working" @click="run">
      {{ working ? '本机计算中…' : useSeed ? '从当前轴优化' : '独立盲搜' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="result">
      <p role="status">重放 {{ result.calls }} 次 · 合法 {{ result.legal }} 次 · 符合条件 {{ result.eligible }} 条 ·
        {{ (result.elapsedMs / 1000).toFixed(2) }} 秒</p>
      <p v-if="result.rejectedSeeds.length">原轴未采用 · {{ result.rejectedSeeds[0] }}</p>
      <p v-if="result.error">{{ result.error }}</p>
      <p v-if="same">当前预算下两种手法相同。</p>
      <template v-for="item in options" :key="item.label">
        <article v-if="item.plan && (!same || item.label === '进阶')">
          <div>
            <strong>{{ same ? '常规与进阶' : item.label }} · {{ item.plan.score.dps.toLocaleString() }} DPS</strong>
            <p>{{ item.plan.steps.length }} 步 · 切换 {{ item.plan.score.switches }} 次 · 绝技 {{ item.plan.score.ultimates }} 次</p>
          </div>
          <button class="btn btn-sm" @click="apply(item.plan)">复验并应用</button>
          <details><summary>预览手法</summary><ol><li v-for="s in item.plan.steps" :key="s.id">
            {{ (s.startTick / 10).toFixed(1) }} 秒 · {{ CHARACTER_MAP.get(team[s.slot].characterId!)?.name }} · {{ ACTION_MAP.get(s.actionId)?.shortName }}
          </li></ol></details>
        </article>
      </template>
    </template>
  </dialog>
</template>

<style scoped>
.window-search { color: var(--text-primary); border: 1px solid var(--border-strong); background: var(--bg-surface); border-radius: 14px;
  width: min(580px, 94vw); max-height: 88vh; padding: 18px; font-size: 13px; margin: auto; }
.window-search::backdrop { background: rgb(5 12 22 / 55%); }
header, article { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
header strong { font-size: 17px; }
fieldset { display: grid; gap: 12px; grid-template-columns: 1fr 1fr; padding: 0; border: 0; margin: 15px 0; }
fieldset > label { display: grid; gap: 6px; min-width: 0; }
fieldset div label { display: flex; align-items: center; gap: 4px; margin: 6px 0; }
article { background: var(--bg-subtle); border-radius: 9px; padding: 12px; margin: 8px 0; }
article details { flex-basis: 100%; }
p { color: var(--text-secondary); line-height: 1.6; margin: 6px 0; }
[role=alert] { color: var(--danger); }
summary { cursor: pointer; color: var(--accent); }
li { margin: 5px 0; }
</style>
