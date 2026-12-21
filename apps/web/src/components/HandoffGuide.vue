<script setup lang="ts">
import { computed, ref } from 'vue'
import { CHARACTER_MAP, switchInstructions } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'

const store = useLabStore()
const emit = defineEmits<{ jump: [stepId: string, displayTick: number] }>()
const open = ref(false)
const rows = computed(() => switchInstructions(store.timelineResult.value, store.initialForegroundSlot.value ?? 0,
  { steps: store.steps.value, config: store.formulaConfig.value }))
const who = (s: number) => CHARACTER_MAP.get(store.team.value[s]?.characterId ?? '')
const time = (tick: number) => (tick / 10).toFixed(1) + 's'
const action = (name?: string, key?: string) => name ? name + (key && key !== name ? ' · ' + key : '') : '初始站场'
</script>

<template>
  <details class="handoffs card" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary>逐次切人教学 <span>查看离场、切入、回切与后台命中</span></summary>
    <template v-if="open">
      <p v-if="rows.length">点任一行定位时间轴。最早交接只考虑动作衔接，还需满足资源条件。后台统计不含切出或回切同刻的命中。</p>
      <p v-else>当前轴没有换人。</p>
      <div class="log">
        <button type="button" v-for="(r, i) in rows" :key="r.stepId" class="handoff"
          :aria-current="r.stepId === store.selectedStepId.value ? 'step' : undefined" @click="emit('jump', r.stepId, r.entry)">
          <span class="timing"><strong>{{ i + 1 }} · {{ time(r.entry) }}</strong><small>战斗 {{ time(r.battle) }} · 第 {{ r.index + 1 }} 步</small></span>
          <span class="sequence">
            <span><img :src="who(r.from)?.avatarUrl" alt="" />{{ who(r.from)?.name }} · {{ action(r.last, r.previousInput) }}</span>
            <strong><img :src="who(r.to)?.avatarUrl" alt="" />切 {{ who(r.to)?.name }} · {{ action(r.first, r.inputKey) }}</strong>
            <small v-if="r.returnKey && r.returnTick != null">{{ time(r.returnTick) }} 切回 {{ who(r.from)?.name }} · {{ action(r.returnKey, r.returnInput) }}</small>
            <small v-else>本段之后未切回</small>
          </span>
          <span class="conditions">
            <strong v-if="r.warning" class="problem">{{ r.warning }}</strong>
            <span v-if="r.chain">{{ r.chain.characterName }}反应釜 {{ r.chain.before.toFixed(1) }} → {{ r.chain.after.toFixed(1) }}</span>
            <span v-else-if="r.chainCost">奇袭需要 {{ r.chainCost }} 反应釜</span>
            <span v-if="r.cost">绝技能量 {{ r.ult.toFixed(1) }} / {{ r.cost }}</span>
            <span v-for="c in r.requirements" :key="c">{{ c }}</span>
            <span v-if="r.ammo">本次用弹 {{ r.ammo }}</span>
            <span v-if="r.release != null">最早交接 {{ time(r.release) }}{{ r.early ? ' · 提前离场' : '' }}</span>
            <span v-else-if="!r.last">开场换人</span>
            <span v-else>取消窗待测</span>
            <small>后台 {{ r.backgroundHits }} 直击 · {{ r.echoes }} 谐振 · {{ r.damage.toLocaleString() }} 伤害</small>
          </span>
        </button>
      </div>
    </template>
  </details>
</template>

<style scoped>
.handoffs { margin: 0 0 12px; padding: 12px 16px; font-size: 13px; }
summary { color: var(--accent); font-weight: 650; cursor: pointer; }
summary span, small, p { color: var(--text-secondary); font-size: 12px; font-weight: 400; }
summary span { margin-left: 10px; }
.log { display: grid; gap: 6px; max-height: min(46vh, 420px); overflow: auto; }
.handoff { display: grid; grid-template-columns: minmax(123px, .5fr) 2fr 1.35fr; align-items: center; gap: 8px 14px;
  border-radius: 8px; background: var(--bg-subtle); border: 1px solid transparent; padding: 10px;
  cursor: pointer; color: var(--text-primary); text-align: left; font: inherit; font-variant-numeric: tabular-nums; }
.handoff > span { display: grid; gap: 4px; }
.handoff:hover, [aria-current] { border-color: var(--accent); background: var(--accent-soft); }
strong { color: var(--accent); }
.problem { color: var(--danger); }
img { width: 22px; height: 22px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
@media (max-width: 700px) {
  .handoff { grid-template-columns: 1fr; }
  .handoff .timing { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  summary span { display: block; margin: 3px 0; }
  .log { max-height: 58vh; }
}
</style>
