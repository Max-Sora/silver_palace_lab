<script setup lang="ts">
import {computed}from 'vue'
import {CHARACTER_MAP,MOTIVE_MAP,REVELATION_MAP,getEquippedGear,getRevelationResearchEffects,SUIT_MAP,CATALYST_MAP,computeMemberCatalystPower,getMaxRevelationStudyLevels,type TeamMemberBuild} from '@sp-lab/engine'
import {bookSource}from '../storage/legacyEquipment'
const props=defineProps<{m:TeamMemberBuild}>()
const book=computed(()=>REVELATION_MAP.get(props.m.revelationId??''))
const gear=computed(()=>getEquippedGear(props.m))
</script>
<template>
  <strong>{{ CHARACTER_MAP.get(m.characterId!)?.name }} P{{m.constellation}} · Lv.{{m.level}}</strong>
  <span>{{ MOTIVE_MAP.get(m.motiveId??'')?.name??'未装备动机' }} R{{m.motiveRefinement}} · Lv.{{m.motiveLevel}}</span>
  <span>{{gear.length===4&&gear.every(p=>p.suitId===gear[0].suitId)?SUIT_MAP.get(gear[0].suitId)?.name+' · 四件':'混搭或未集齐四件'}}</span>
  <small v-for="p in gear" :key="p.id">{{p.name}} · Lv.{{p.level}} +{{m.gearRefinements?.[p.slot]??0}}</small>
  <small v-if="!gear.length">{{m.gearIds?'明确空槽':'未提供行装'}}</small>
  <details v-if="book"><summary>{{book.name}} {{book.rarity}}★ Lv.{{book.level}}</summary>
  {{book.id}} · {{book.passiveText}}<br>{{bookSource(book.id)}}</details>
  <span>研读 {{book?.substats.map((s,i)=>m.revelationStudyLevels[i]+'/'+getMaxRevelationStudyLevels(book)[i]).join(' · ')||'未配启示'}}</span>
  <small>附记 {{getRevelationResearchEffects(m.revelationResearch).map(z=>z.label).join(' · ')||'未提供'}}</small>
  <small>催化剂 {{m.catalystIds?.map(k=>CATALYST_MAP.get(k)?.name).join('、')||(m.catalystIds?'此档未装备':'原档未提供')}} · 功率 {{computeMemberCatalystPower(m.catalystIds)}}</small>
</template>
<style scoped>summary{cursor:pointer;color:var(--accent)}small,details{overflow-wrap:anywhere;font-size:12px;line-height:1.6}</style>