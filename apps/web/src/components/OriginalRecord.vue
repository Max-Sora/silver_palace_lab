<script setup lang="ts">
import type { Original } from '../storage/presetCatalog'
defineProps<{ record: Original }>()
</script>
<template>
  <div class="record">
    <strong>历史原档 · 只读</strong> {{ record.reason }} <span v-if="record.dps">旧版 {{ record.dps }} DPS</span>
    <details v-for="(path,i) in record.paths ?? [record.actions ?? []]" :key="i" :open="i===0">
      <summary>原轴 {{ i+1 }} · {{ path.length }} 步 · 原始动作键与毫秒时间</summary>
      <ol><li v-for="([ms,key],j) in path" :key="j">{{ ms }} ms　{{ key }}</li></ol>
    </details>
    <details><summary>原始配置与完整记录</summary><pre>{{ JSON.stringify(record,null,2) }}</pre></details>
  </div>
</template>
<style scoped>
.record { background:var(--bg-subtle); padding:12px; font-size:13px; border-radius:10px; line-height:1.8 }
ol,pre { overflow:auto; max-height:280px; padding-left:32px; font-variant-numeric:tabular-nums }
summary { cursor:pointer; color:var(--accent) }
</style>
