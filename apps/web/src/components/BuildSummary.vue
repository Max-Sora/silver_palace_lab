<script setup lang="ts">
import {computed}from 'vue'
import {getEquippedGear,getMotiveRefinement,formatGearAttribute,computeTeamStats,ENEMY_MAP,
 computeMemberCatalystPower,getMaxRevelationStudyLevels,SUIT_MAP,CATALYST_MAP,type TeamMemberBuild} from '@sp-lab/engine'
import {bookSource}from '../storage/legacyEquipment'
import {motiveSource,dungeon,icon,motive,revelation,who,suit,noteText,bookVersion,provenance,decimal,outfitLabel} from '../storage/gearDisplay'
import {singleAura} from '../storage/stackProof'
import {isolateBook} from '../storage/gearProof'
import {openPanel,type Category} from '../composables/teamDesk'
import {useLabStore}from '../composables/useLabStore'

const props=defineProps<{m:TeamMemberBuild;interactive?:boolean}>()
const store=useLabStore()
const book=computed(()=>revelation(props.m.revelationId))
const weapon=computed(()=>motive(props.m.motiveId))
const currentSet=computed(()=>suit(props.m))
const gear=computed(()=>getEquippedGear(props.m))
const details=computed(()=>props.interactive?computeTeamStats(store.team.value,ENEMY_MAP.get(store.enemyId.value)!).members.get(props.m.slot):undefined)
const probe=computed(()=>{
 const input=store.fixedInput.value
 if(!props.interactive||!input||!book.value||store.timelineResult.value.warnings.length)return
 try{
  const passive=isolateBook(input,store.formulaConfig.value,props.m.slot,store.timelineResult.value)
  if(!passive)return
  const aura=singleAura(input,store.formulaConfig.value)
  return {...passive,aura:aura?.effects.some(e=>e.slots.includes(props.m.slot))?aura:undefined,seconds:input.totalSeconds}
 }catch{return}
})
function compare(kind:Category){if(props.interactive)openPanel('换装',props.m.slot,kind)}
function expand(e:MouseEvent){
 const c=(e.currentTarget as HTMLElement)?.closest('article')?.querySelector('details')
 if(c)c.open=!c.open
}
const conflicts=computed(()=>store.team.value.filter(b=>b.motiveId&&b.motiveId===props.m.motiveId&&b.slot!==props.m.slot).map(who))
const stock=computed(()=>store.activeBox.value?.motives.filter(v=>v.motiveId===props.m.motiveId&&v.refinement===props.m.motiveRefinement).length)
</script>
<template>
 <div class="summary-gear">
  <h3 v-if="!interactive">{{who(m)}} P{{m.constellation}} · Lv.{{m.level}}</h3>
  <article class="item weapon">
   <div class="line">
    <button class="image" @click="expand" aria-label="查看动机效果"><img v-if="weapon" :src="weapon.iconUrl" alt=""><span v-else>—</span></button>
    <button class="title" @click="interactive?compare('motive'):expand($event)">
     <b>{{weapon?.name??'未装备动机'}}</b><small v-if="weapon">{{weapon.rarity}}★ · Lv.{{m.motiveLevel??m.level}} · 共感 R{{m.motiveRefinement}}</small>
    </button>
    <button class="change" v-if="interactive" @click="compare('motive')">换动机</button>
   </div>
   <p v-if="weapon">{{motiveSource(weapon.id)}}</p>
   <details v-if="weapon"><summary>动机效果与来源</summary>
    <p>{{getMotiveRefinement(weapon,m.motiveRefinement)?.desc||'未核实'}}</p>
    <p v-if="interactive">当前仓库同共感记录 {{stock??0}} 件 · {{conflicts.length?'队内另有 '+conflicts.join('、')+' 佩戴同名动机':'无其他同名使用者'}}</p>
    <small>来源版本 {{provenance.motives}} · {{weapon.id}}</small>
    <p v-if="weapon.id==='12051001'"><a :href="provenance.detective" target="_blank" rel="noreferrer">1.0 礼包公告</a> · <a :href="provenance.price" target="_blank" rel="noreferrer">国区商店价格</a>，请以所在地区商店为准。</p>
   </details>
  </article>
  <article class="item suit">
   <div class="line">
    <button class="title" @click="expand">
     <b>{{currentSet?.name??'行装混搭'}} · {{currentSet?'四件已激活':'无四件套效果'}}</b>
     <small v-if="!currentSet">{{outfitLabel(m)}}</small>
     <small v-if="currentSet?.threshold&&details">{{details.suitThresholdMet?'静态达标':'静态未达标'}} · {{currentSet.threshold.desc}}</small>
    </button>
    <button v-if="interactive" class="change" @click="compare('suit')">换行装</button>
   </div>
   <div class="parts">
    <button v-for="p in gear" :key="p.id" @click="expand">
     <img :src="icon(p)" alt=""><span>{{p.name}}<small>{{p.slot}} · Lv.{{p.level}} +{{p.refinement}}</small><small>{{dungeon(p.suitId)}}</small></span>
    </button>
   </div>
   <p v-if="!gear.length">{{m.gearIds?'明确空槽':'未提供行装'}}</p>
   <p v-if="currentSet">{{currentSet.effectText}}</p>
   <details><summary>部位词条与副本</summary>
    <p v-for="p in gear" :key="p.id"><b>{{SUIT_MAP.get(p.suitId)?.name}} · {{p.name}}</b> {{p.rarity}}★<br>
     {{[...p.main,...p.sub].map(x=>formatGearAttribute(x).label+formatGearAttribute(x).valueText).join(' · ')}}<br>副本 {{dungeon(p.suitId)}} · {{p.id}}</p>
    <a target="_blank" rel="noreferrer" :href="provenance.wiki">{{provenance.ver}} 社区表</a> · 副本为获取途径，非必掉
   </details>
  </article>
  <article class="item book" v-if="book">
   <div class="line">
    <button class="image" @click="expand" aria-label="查看启示效果"><img :src="book.iconUrl" alt=""></button>
    <button class="title" @click="interactive?compare('book'):expand($event)">
     <b>《{{book.name}}》</b><small>{{bookVersion(book.id)}}</small>
    </button>
    <button class="change" v-if="interactive" @click="compare('book')">换启示</button>
   </div>
   <p>{{book.mainStat.label}} {{formatGearAttribute(book.mainStat).valueText}}</p>
   <div class="attributes">
    <div v-for="(a,i) in book.substats" :key="a.key">
     <span>{{a.label}}</span>
     <small>研读 {{m.revelationStudyLevels[i]??0}}/{{getMaxRevelationStudyLevels(book)[i]}}</small>
     <b>{{formatGearAttribute({key:a.key,value:a.levels[m.revelationStudyLevels[i]??0]??0}).valueText}}</b>
    </div>
   </div>
   <p>被动条件 · {{book.passiveText}}</p>
   <aside v-if="probe"><b>{{probe.title}}</b><p>{{probe.why}}{{probe.desc}}{{probe.issue}}</p>
    <p v-if="probe.aura">{{probe.aura.label}} 按叠加计算，实机待核。仅保留最强一本的团队效果 {{probe.aura.damage!=null?decimal(probe.aura.damage/probe.seconds)+' DPS':probe.aura.error}}</p>
    <small v-if="probe.spans.length">首次 {{(probe.first!/10).toFixed(1)}}s · 状态覆盖 {{decimal(probe.ticks/10)}} 秒，区间内本人 {{probe.hits}} 次直伤。命中不一定受益。</small>
   </aside>
   <p>{{bookSource(book.id)}}</p>
   <details><summary>版本与获取记录</summary>
    <p>{{book.id}} · 附记池 {{book.enchantmentPools?.join('/')||'未核实'}} · 效果 {{book.affixId}}</p>
    <a :href="provenance.inn" target="_blank" rel="noreferrer">希尔伯特旅馆 · 社区获取记录</a>，历史转制与原生版本分开计算。
   </details>
  </article>
  <button v-else-if="interactive" class="change" @click="compare('book')">未装备启示 · 查看候选</button>
  <article class="item">
   <div class="line"><b>附记</b><button class="change" v-if="interactive" @click="compare('note')">对比附记</button></div>
   <p>{{noteText(m)}}</p>
  </article>
  <article class="item">
   <b>催化剂 · 功率 {{computeMemberCatalystPower(m.catalystIds)}}</b>
   <p>{{m.catalystIds?.map(k=>CATALYST_MAP.get(k)?.name).join('、')||(m.catalystIds?'此档未装备':'原档未提供')}}</p>
   <button v-if="interactive" class="change" @click="compare('motive')">联合调整与功率限制</button>
  </article>
 </div>
</template>
<style scoped>
.summary-gear{display:grid;gap:10px;overflow-wrap:anywhere;line-height:1.5;min-width:0;text-align:left}
.item{padding:14px;border:1px solid var(--border-subtle);background:var(--bg-surface);border-radius:14px;min-width:0}
.line,.parts button{display:flex;gap:10px;align-items:center;justify-content:space-between}
button{color:inherit;text-align:left;display:block;background:transparent;border:0;padding:0;min-height:44px;font:inherit;min-width:44px}
.title{flex:1;min-width:0}
b,.parts button{font-size:1.0625rem}
.change,summary,a{color:var(--accent)}
.change{border-radius:9px;padding:6px 10px;background:var(--accent-soft);font-size:.9375rem}
summary{padding:10px 0;min-height:44px;cursor:pointer}
p{margin:6px 0 0}small{display:block;font-size:.875rem;color:var(--text-secondary)}
.attributes{padding-top:5px}
.attributes>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:5px;margin:3px 0}
.attributes b{margin-left:auto;color:var(--gold)}
aside{padding:10px;border-left:3px solid var(--accent);background:var(--accent-soft);border-radius:6px;margin:8px 0}
aside p{margin:3px 0}
img{display:block;width:46px;height:46px;object-fit:contain;background:var(--bg-subtle);border-radius:9px;flex:none}
.parts{display:grid;gap:6px;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));margin:10px 0}
.parts button{justify-content:flex-start;gap:8px;padding:8px;background:var(--bg-subtle);border-radius:10px;font-weight:600}
.parts small{font-weight:400}.parts img{width:40px;height:40px}
@media(max-width:540px){.item{padding:11px}.line{gap:6px}.change{padding-inline:7px}.image img{width:42px}}
</style>
