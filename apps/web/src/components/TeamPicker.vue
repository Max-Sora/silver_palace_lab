<script setup lang="ts">
import { ref } from 'vue'
import { CHARACTER_MAP } from '@sp-lab/engine'
import { emptyChoice, nextChoice, type Choice } from '../storage/rosterBoard'
const props=defineProps<{ ids:string[]; modelValue:Choice }>()
const emit=defineEmits<{ 'update:modelValue':[value:Choice] }>()
const lead=ref(false)
const name=(id:string)=>CHARACTER_MAP.get(id)?.name??id
function state(id:string) {
  const m=props.modelValue
  return m.driver===id?'主控':m.must.includes(id)?'必带':m.omit.includes(id)?'排除':'不限'
}
function pick(id:string) {
  emit('update:modelValue',nextChoice(props.modelValue,id,lead.value))
  lead.value=false
}
</script>
<template>
  <div class="team-picker">
    <div class="strip">
      <button class="btn btn-sm" :aria-pressed="lead" @click="lead=!lead">{{ lead?'点击头像锁定主控':modelValue.driver?'主控 · '+name(modelValue.driver):'选择主控' }}</button>
      <span v-if="!lead">点头像切换　<b>必带</b> → <em>排除</em> → 不限</span>
      <button class="btn btn-sm reset" @click="lead=false;emit('update:modelValue',emptyChoice())">重置角色</button>
    </div>
    <div class="faces">
      <button v-for="id in ids" :key="id" :data-character="id" :data-state="state(id)" :aria-label="name(id)+' · '+state(id)"
        :title="name(id)+' · '+state(id)" @click="pick(id)">
        <img :src="CHARACTER_MAP.get(id)?.avatarUrl" alt="">
        <span>{{ name(id) }}</span>
        <strong v-if="state(id)!=='不限'">{{ state(id)==='主控'?'★':state(id)==='必带'?'✓':'−' }}</strong>
      </button>
    </div>
  </div>
</template>
<style scoped>
.strip,.faces button{display:flex;align-items:center;gap:6px}
.strip{flex-wrap:wrap;margin-bottom:9px;font-size:12px;color:var(--text-secondary)}
.reset{margin-left:auto}
.faces{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px}
.faces button{position:relative;cursor:pointer;justify-content:flex-start;min-width:0;padding:4px 6px;border-radius:9px;border:1px solid transparent;background:var(--bg-subtle);color:inherit;font:inherit;font-size:12px}
.faces img{border-radius:50%;width:29px;height:29px;object-fit:cover}
.faces button:hover,.faces button:focus-visible{border-color:var(--accent)}
.faces [data-state="主控"],.faces [data-state="必带"],.strip [aria-pressed=true]{background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent);color:var(--accent)}
.faces [data-state="排除"]{box-shadow:inset 0 0 0 1px var(--danger);color:var(--danger)}
.faces [data-state="排除"] img{filter:grayscale(1);opacity:.6}
strong{position:absolute;right:-3px;top:-4px;color:white;background:var(--accent);border-radius:9px;min-width:16px;text-align:center}
[data-state="排除"] strong{background:var(--danger)}
b{color:var(--accent)}em{color:var(--danger);font-style:normal}
@media(max-width:640px){.faces{display:flex;flex-wrap:wrap;gap:6px}.faces button{padding:2px}.faces img{width:32px;height:32px}.faces span{display:none}.strip{font-size:11px;gap:4px}.strip span{order:3;width:100%}}
.strip,.faces button{font-size:.875rem}
.faces button,.strip button{min-height:44px;min-width:44px}
.faces img{width:38px;height:38px}
@media(max-width:640px){.faces button{justify-content:center;padding:2px}}
</style>
