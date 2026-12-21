<script setup lang="ts">
import { computed } from 'vue'
import { CHARACTER_MAP } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import CopyShareCode from './CopyShareCode.vue'

const store = useLabStore()
const { trial, activePage, team, fixedInput, planTitle, planNote, timelineResult } = store
const share = computed(() => fixedInput.value && {
  ...fixedInput.value, title: planTitle.value || '固定窗试算', description: planNote.value, authorName: '',
})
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
  <aside v-if="trial || share" class="trial-bar" aria-label="工作区试算">
    <div class="context">
      <strong>{{ trial ? '试用中' : '本机试算' }}</strong>
      <span v-if="trial">{{ trial.source }}</span>
      <span v-if="share">{{ share.totalSeconds }} 秒 · {{ opening }}</span>
      <span v-if="timelineResult.warnings.length" class="warning">有 {{ timelineResult.warnings.length }} 处待修正</span>
      <b v-else>{{ timelineResult.dps.toLocaleString() }} DPS</b>
    </div>
    <div class="tools">
      <button v-if="store.jointUndo.value" type="button" class="btn btn-sm" @click="store.undo()">撤销试用</button>
      <button v-if="store.jointRedo.value" type="button" class="btn btn-sm" @click="store.redo()">重做试用</button>
      <button type="button" class="btn btn-sm" @click="activePage = activePage === 'build' ? 'timeline' : 'build'">
        {{ activePage === 'build' ? '查看排轴' : '调整配装' }}
      </button>
      <CopyShareCode v-if="share" :item="share" author="" :disabled="!!timelineResult.warnings.length" />
      <button v-if="trial" type="button" class="btn btn-sm" title="退出试用并恢复原来的草稿与撤销记录"
        @click="store.endTrial('teams')">返回榜单并恢复草稿</button>
    </div>
  </aside>
</template>

<style scoped>
.trial-bar, .context, .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.trial-bar { padding: 9px 12px; margin-bottom: 10px; background: var(--accent-soft); border-radius: 10px; justify-content: space-between; }
.context { color: var(--text-secondary); font-size: 13px; gap: 12px; }
.context strong, .context b { color: var(--accent); }
.warning { color: var(--danger); }
@media (max-width: 620px) { .context { gap: 8px; } .tools { gap: 6px; } }
</style>
