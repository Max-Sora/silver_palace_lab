<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { CHARACTER_MAP, switchInstructions } from '@sp-lab/engine'
import { rehearse } from '../storage/rehearsal'
import { useLabStore } from '../composables/useLabStore'

const store = useLabStore()
const emit = defineEmits<{ jump: [stepId: string, displayTick: number] }>()
const open = ref(false)
const checks = shallowRef<ReturnType<typeof rehearse>>()
const error = ref('')
function reset() { checks.value = undefined; error.value = '' }
watch([store.fixedInput, store.formulaConfig], reset, { deep: true })
function checkTiming() {
  const input = store.fixedInput.value
  if (!input || checks.value) return reset()
  try { checks.value = rehearse(input, store.formulaConfig.value) }
  catch (err) { error.value = err instanceof Error ? err.message : '无法检查当前输入' }
}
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
      <div v-if="store.fixedInput.value" class="practice">
        <button type="button" class="btn btn-sm" :aria-expanded="!!checks" @click="checkTiming">
          {{ checks ? '收起延迟检查' : '检查按键延迟' }}
        </button>
        <span v-if="error" role="alert" class="problem">{{ error }}</span>
        <template v-if="checks">
          <p>首键不动，之后按每键或只在切人时累加延迟。引擎精度 100 毫秒，50 毫秒给出两种取整结果。点击断点定位原轴，超窗只表示起手太晚。</p>
          <div class="timings" aria-label="延迟复验">
            <div v-for="c in checks" :key="c.kind + c.ms + c.round">
              <small>{{ c.kind === 'all' ? '每键' : '切人' }} +{{ c.ms }} ms
                {{ c.ms === 50 ? (c.round === 'floor' ? '向下取整' : '向上取整') : '' }}</small>
              <b v-if="c.dps != null">{{ c.dps.toLocaleString() }} DPS</b>
              <button v-else-if="c.origin" type="button" class="locate"
                @click="emit('jump', c.origin.id, c.origin.startTick)">
                第 {{ c.issue?.step }} 步 · {{ c.late ? '超窗' : '断轴' }}
              </button>
              <span v-if="c.issue && !c.late" class="reason">{{ c.issue.message }}</span>
            </div>
          </div>
        </template>
      </div>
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
.practice { margin-bottom: 10px; }
.timings { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.timings > div { display: grid; justify-items: start; align-content: start; gap: 4px; padding: 8px; border-radius: 7px; background: var(--bg-subtle); }
.locate { cursor: pointer; font: inherit; font-weight: 650; color: var(--accent); padding: 3px 0; background: none; border: 0; text-decoration: underline; }
.reason { color: var(--text-secondary); font-size: 12px; overflow-wrap: anywhere; }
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
  .timings { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .handoff { grid-template-columns: 1fr; }
  .handoff .timing { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  summary span { display: block; margin: 3px 0; }
  .log { max-height: 58vh; }
}
</style>
