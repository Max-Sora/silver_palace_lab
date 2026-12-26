<script setup lang="ts">
import { publicTeamsEnabled } from '../composables/workspaceNavigation'
import { computed, ref } from 'vue'
import { CHARACTER_MAP } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import CopyShareCode from './CopyShareCode.vue'

import {decimal} from '../storage/gearDisplay'
import {backToTeams,desk} from '../composables/teamDesk'
const store = useLabStore()
const { trial, activePage, team, fixedInput, planTitle, planNote, timelineResult } = store
const driver = computed(() => team.value.find(m => m.characterId === store.preferredDriver.value)?.characterId || undefined)
const share = computed(() => {
  const input = fixedInput.value ?? (driver.value && store.rotationSettings.value.mode === 'repeatable' ? {
    team: team.value, steps: store.steps.value, rotationSettings: store.rotationSettings.value,
    totalSeconds: timelineResult.value.totalSeconds, enemyId: store.enemyId.value,
  } : null)
  return input && { ...input, presetDriver: driver.value, title: planTitle.value || '排轴试算', description: planNote.value, authorName: '' }
})
const saving=ref(false)
const saveError=ref('')
async function keepTrial() {
  if (!trial.value || saving.value) return
  const before = trial.value
  const target = activePage.value==='timeline' ? 'timeline' : 'build'
  saving.value = true
  saveError.value = ''
  try {
    const copy = await store.saveCurrentPlan(planTitle.value,planNote.value,true)
    if(trial.value===before){if(desk.value)saveError.value='副本已保存';else store.loadSavedPlan(copy,target)}
  } catch(e) { saveError.value=e instanceof Error?e.message:'保存失败' }
  finally { saving.value=false }
}
const opening = computed(() => {
  const resources = fixedInput.value?.rotationSettings.startResources
  if (!resources) return '原生开场'
  const ratios = team.value.map(m => m.characterId && (resources[m.characterId]?.ultimate ?? NaN) / CHARACTER_MAP.get(m.characterId)!.ultMax)
  if (ratios.every(n => n === 1)) return '满能'
  if (ratios.every(n => n === 0)) return '零能'
  return '自定义开场'
})
</script>

<template>
  <aside class="trial-bar" aria-label="工作区试算">
    <div class="context">
      <button v-if="publicTeamsEnabled" class="btn btn-sm" @click="desk?backToTeams():activePage='teams'">预设配队与轴</button>
      <span v-if="driver">主控 · {{ CHARACTER_MAP.get(driver)?.name }}</span>
      <strong v-if="trial || share">{{ trial ? '试用中' : '本机试算' }}</strong>
      <span v-if="trial">{{ trial.source }}</span>
      <span v-if="share">{{ share.totalSeconds }} 秒 · {{ opening }}</span>
      <span v-if="timelineResult.warnings.length" class="warning">有 {{ timelineResult.warnings.length }} 处待修正</span>
      <b v-else-if="trial || share">{{ decimal(timelineResult.totalDamage/(fixedInput?.totalSeconds||timelineResult.totalSeconds||1)) }} DPS</b>
    </div>
    <div class="tools">
      <button v-if="store.jointUndo.value" type="button" class="btn btn-sm" @click="store.undo()">撤销试用</button>
      <button v-if="store.jointRedo.value" type="button" class="btn btn-sm" @click="store.redo()">重做试用</button>
      <button type="button" class="btn btn-sm" @click="activePage = activePage === 'build' ? 'timeline' : 'build'">
        {{ activePage === 'build' ? '查看排轴' : '调整配装' }}
      </button>
      <CopyShareCode v-if="share" :item="share" author="" :disabled="!!timelineResult.warnings.length" />
      <span v-if="saveError" role="alert">{{ saveError }}</span>
      <button v-if="trial" class="btn btn-sm btn-primary" :disabled="saving||!!timelineResult.warnings.length" @click="keepTrial">{{desk?'保存副本':'保存并编辑副本'}}</button>
      <button v-if="trial" type="button" class="btn btn-sm" title="退出试用并恢复原来的草稿与撤销记录"
        @click="backToTeams()">返回榜单并恢复草稿</button>
    </div>
  </aside>
</template>

<style scoped>
.trial-bar, .context, .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.trial-bar { padding: 9px 12px; margin-bottom: 10px; background: var(--accent-soft); border-radius: 10px; justify-content: space-between; }
.context { color: var(--text-secondary); font-size: .875rem; gap: 12px; }
.context strong, .context b { color: var(--accent); }
.tools :deep(button), .context button {min-height:44px;font-size:.9375rem}
.warning { color: var(--danger); }
@media (max-width: 620px) { .context { gap: 8px; } .tools { gap: 6px; } }
</style>
