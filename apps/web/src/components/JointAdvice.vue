<script setup lang="ts">
import {computed,ref,shallowRef,watch} from 'vue'
import {checkLocked,equipCatalysts,type LocalOptions} from '../storage/localStudy'
import { CATALYST_MAP,getEquippedGear, equivalentPieces,publicOutfits,reviewRotation,withTeamStudy,gearKey,
 type ReviewInput, type Patch, type TrialScore, type Proposal, type TimelineResult } from '@sp-lab/engine'
import { useLabStore } from '../composables/useLabStore'
import { desk, signature, openPanel } from '../composables/teamDesk'
import { changesText, decimal, signed, percent, who, icon, dungeon, revelation, motive, motiveSource } from '../storage/gearDisplay'
import {isolateBook,panelStats,traceDelta} from '../storage/gearProof'
import {chosenEdits} from '../storage/finishGear'
import {controlReplays} from '../storage/gearAttribution'
import {singleAura} from '../storage/stackProof'
import {bookSource} from '../storage/legacyEquipment'
import type {JointSnapshot} from '../storage/rosterBoard'

const props=defineProps<{slot:number; custom?:JointSnapshot;request?:LocalOptions}>()
const store=useLabStore()
const data=computed(()=>props.custom??(desk.value?.original===signature()?desk.value?.joint:undefined))
const study=computed(()=>data.value?.personal.find(p=>p.slot===props.slot))
const input=computed(()=>store.fixedInput.value!)
const member=computed(()=>input.value.team[props.slot])
const original=computed(()=>store.timelineResult.value)
const damage=computed(()=>original.value.totalDamage)
const secs=computed(()=>input.value.totalSeconds)
type Panel='cross'|'winner'|'team'|'first'|'second'|'replan'|'basePlan'|'simple'|'complete'|'mixed'|'motivation'|'note'
const active=ref<Panel>('cross'),details=ref(false),error=ref('')
const edits=shallowRef<Record<number,Patch>>({})
const choices=computed(()=>{
 const a=study.value
 if(!a)return []
 const options:{id:Panel;title:string;result?:Proposal;score?:TrialScore}[]=[]
 const add=(id:Panel,title:string,result?:Proposal)=>{if(result?.score)options.push({id,title,result,score:result.score})}
 add('cross','行装＋启示',a.cross)
 if(gearKey(a.winner.patch)!==gearKey(a.cross.patch))add('winner','含动机和附记',a.winner)
 if(data.value&&data.value.personal.length>1)options.push({id:'team',title:'全队联换',score:data.value.team.score})
 else if(data.value&&data.value.team.score.damage>(a.winner.score?.damage??0))options.push({id:'team',title:'同轴复查',score:data.value.team.score})
 return options
})
const report=computed(()=>{
 const a=study.value
 if(!a)return []
 return ([['simple','只改一项',a.simple],['complete','整套与启示',a.complete],['mixed','混搭与启示',a.mixed],
 ['motivation','含动机变动',a.motivation],['note','含附记变动',a.note]] as [Panel,string,Proposal|undefined][])
 .flatMap(([id,title,r])=>r?.score?[{id,title,result:r,score:r.score}]:[])
})
const grid=computed(()=>{
 const a=study.value,d=data.value
 if(!a||!d)return []
 return [{id:'stock',title:'上榜原装',score:d.paired.runs[0].grid[0].score},
 {id:'first',title:'只换行装',...a.a},{id:'second',title:a.b.route.includes('合法附记')?'启示及附记':'只换启示',...a.b},
 {id:'cross',title:'行装＋启示',...a.cross}]
})
const paired=computed(()=>data.value?.paired)
const runs=computed(()=>paired.value?.runs.map((r,i)=>({id:(i?'replan':'basePlan') as Panel,title:i?'联换后重排':'原装重排',score:r.grid[r.selected]?.score,axis:r.selected})))
function line(a:Panel){
 const s=study.value!
 return a==='first'?s.a:a==='second'?s.b:a==='team'||a==='basePlan'||a==='replan'?undefined:s[a]
}
const proposal=computed(()=>study.value&&line(active.value))
const actual=computed(()=>data.value&&(active.value==='team'?data.value.team.score:
 active.value==='basePlan'?runs.value?.[0].score:active.value==='replan'?runs.value?.[1].score:proposal.value?.score))
const steps=computed(()=>{
 const d=paired.value
 return !d||!['basePlan','replan'].includes(active.value)?input.value.steps:d.steps[d.runs[active.value==='basePlan'?0:1].selected]
})
const patches=computed(()=>{
 if(!data.value)return {}
 const selected=proposal.value?{[props.slot]:proposal.value.patch}:active.value==='basePlan'?{}:active.value==='replan'?chosenEdits(data.value):data.value.team.edits
 return {...selected,...edits.value}
})
const allocation=computed(()=>['team','replan'].includes(active.value)?data.value?.catalysts:undefined)
const catalystRows=computed(()=>(allocation.value?.ids??[]).flatMap((ids,i)=>{
 const b=input.value.team[i],old=b.catalystIds??[]
 const label=(items:string[])=>items.map(id=>CATALYST_MAP.get(id)?.name??id).join('、')||'无'
 return JSON.stringify(ids)===JSON.stringify(old)?[]:[who(b)+' · '+label(old)+' → '+label(ids)]
}))
const changes=computed(()=>Object.entries(patches.value).flatMap(([key,p])=>{
 if(!p)return []
 const before=input.value.team[+key],after={...before,...p}
 const items=changesText(before,p),gear=getEquippedGear(after)
 const a=getEquippedGear(before)
 return items.length?[{key,name:who(before),items,p,gear:gear.filter(g=>!a.some(j=>g.id===j.id&&g.refinement===j.refinement)),
  book:after.revelationId!==before.revelationId?revelation(after.revelationId):undefined,
  weapon:before.motiveId!==after.motiveId?motive(after.motiveId):undefined}]:[]
}))
const revised=computed(()=>changes.value.length>0||catalystRows.value.length>0||JSON.stringify(steps.value)!==JSON.stringify(input.value.steps))
const delta=computed(()=>actual.value?actual.value.damage-damage.value:0)
function pick(id:Panel){active.value=id;edits.value={};error.value=''}
watch([data,()=>props.slot],()=>{
 details.value=false
 const a=study.value
 if(props.custom&&(props.request?.all||props.custom.team.score.damage>(a?.winner.score?.damage??0))){pick('team');return}
 if(!props.custom&&data.value&&desk.value?.route.compare==='paired'){
   pick(data.value.pick===1?'replan':'basePlan')
   return
 }
 if(!props.custom&&data.value&&desk.value?.route.compare==='fixed'){
   pick('team')
   return
 }
 pick(a?.cross.score&&a.cross.score.damage>damage.value?'cross':a?.winner.score&&a.winner.score.damage>damage.value?'winner':data.value?.personal.length===1?'cross':'team')
},{immediate:true})
const restoration=computed(()=>{
 const d=data.value,f=d?.finish
 if(!d||!f||!['team','replan'].includes(active.value))return ''
 const fixed=active.value==='team',index=fixed?0:d.paired.runs[1].selected
 const part=f.reason[index]
 if(!part)return ''
 const name=part==='notes'?'附记':part==='motive'?'动机':'动机和附记'
 const gain=(actual.value?.damage??0)-(fixed?f.fixedBefore:f.pairedBefore)
 return '保留原'+name+'。'+(gain>0?'同一批输入复查后，较联换初筛多 '+decimal(gain/secs.value)+' DPS。':'')
})
const sameAxis=computed(()=>!['basePlan','replan'].includes(active.value))
const equivalents=computed(()=>{
 if(!proposal.value?.patch.gearIds||props.request?.scope==='owned')return []
 const ids=proposal.value.patch.gearIds!
 const group=publicOutfits(member.value).find(g=>g.parts.every((pool,i)=>pool.some(item=>item.id===ids[i]))&&g.patch.suitId===proposal.value?.patch.suitId)
 const now=patches.value[props.slot]?.gearIds??ids
 return group?equivalentPieces(group,now).flatMap((items,i)=>items.length>1&&!props.request?.locks?.gear?.[i]?[{i,slot:items[0].slot,items,id:now[i]}]:[]):[]
})
function verified(change=patches.value){
 const a=actual.value
 if(!a||!data.value)throw Error('当前方案已变化，请重新对比')
 const x=input.value,config=store.formulaConfig.value
 const request={...props.request,input:x,slot:props.slot,config,scope:props.request?.scope??'theory'}
 let team=withTeamStudy(request,JSON.parse(JSON.stringify(change)))
 if(allocation.value?.ids){
    if(!props.request?.all||props.request.locks?.catalyst!==false)throw Error('当前条件不允许重新分配催化剂')
    team=equipCatalysts({...request,input:{...x,team}},allocation.value.ids)
 }
 if(props.request)checkLocked(props.request,team)
 const candidate:ReviewInput={...x,team,steps:steps.value}
 const check=reviewRotation(candidate,config)
 if(!check.summary||check.summary.totalDamage!==a.damage||check.timeline.directDamage!==a.direct||
    check.timeline.resonanceDamage!==a.resonance||a.own.some((n,i)=>(check.timeline.slotDamage[i]??0)!==n))
    throw Error(check.issue?.message??'逐事件复核未通过，已保留原装与当前轴')
 return {candidate,t:check.timeline}
}
function alternate(i:number,id:string){
 try{
  const patch=patches.value[props.slot]!,gearIds=[...patch.gearIds!]
  gearIds[i]=id
  const change={[props.slot]:{...patch,gearIds}}
  verified(change);edits.value=change;error.value=''
 }catch(err){error.value=String(err)}
}
const proof=computed(()=>{
 if(!data.value||!actual.value||!revised.value)return
 try{
  const {candidate,t}=verified()
  const b=panelStats(input.value,props.slot),a=panelStats(candidate,props.slot)
  const book=candidate.team[props.slot].revelationId
  const effect=book!==member.value.revelationId?isolateBook(candidate,store.formulaConfig.value,props.slot,t):undefined
  const before=original.value
  return {before:b,after:a,book,effect,t,candidate,aura:singleAura(candidate,store.formulaConfig.value),trace:traceDelta(before,t)}
 }catch(err){return {error:String(err)}}
})
const controls=computed(()=>{
 const winner=details.value?proof.value?.candidate:undefined
 if(!winner)return []
 return controlReplays({...props.request,slot:props.slot,input:input.value,config:store.formulaConfig.value,scope:props.request?.scope??'theory'},winner)
})
function apply(jump:boolean){
 if(!actual.value)return
 try{
  const {candidate}=verified()
  store.applyWindowPlan(candidate,actual.value.damage)
  if(jump)openPanel('看轴')
 }catch(e){error.value=e instanceof Error?e.message:String(e)}
}
const time=(tick:number)=>(tick/10).toFixed(1)+'s'
const split=(t:TimelineResult)=>t.events.filter(x=>x.skillType==='Ultimate').map(x=>who(input.value.team[x.slot])+time(x.startTick)).join(' · ')||'无'
function seek(id:string){
 const s=store.steps.value.find(x=>x.id===id)
 if(!s)return
 store.cursorTick.value=s.startTick;store.selectedStepId.value=id;openPanel('看轴')
}
</script>

<template>
 <section class="joint" v-if="data&&study&&actual">
  <header><b>{{sameAxis?'同轴对照':active==='basePlan'?'原装重排':'联换重排'}}</b>
   <small>{{custom?'本机计算':'上榜原装'}} {{decimal(damage/secs)}} DPS</small>
  </header>
  <div class="choices">
   <button v-for="c in choices" :key="c.id" :aria-pressed="active===c.id" @click="pick(c.id)">
    {{c.title}}<strong v-if="c.score">{{percent(c.score.damage,damage)}}</strong>
   </button>
  </div>
  <div class="total"><strong>{{decimal(actual.damage/secs)}} <small>DPS</small></strong>
   <b :class="delta<0?'neg':'pos'">{{signed(delta/secs)}} · {{percent(actual.damage,damage)}}</b>
  </div>
  <p v-if="active==='cross'&&study.a.score&&study.b.score&&study.a.score.damage<damage&&study.b.score.damage<damage&&delta>0" class="tip">建议一起换。单换行装 {{percent(study.a.score.damage,damage)}}，单换启示 {{percent(study.b.score.damage,damage)}}。</p>
  <p v-else-if="!revised">{{choices.some(c=>c.score&&c.score.damage>damage)?'这一项与原装相同，切换上方联换方案可看提升。':'已比较的候选未超过当前配置。'}}</p>
  <p v-else-if="delta<=0">对照项 · 本轮没有提高团队秒伤。</p>
  <p v-else-if="sameAxis&&active!=='team'">保留三名队友与全部按键时点。</p>
  <p v-if="restoration" class="tip">{{restoration}}</p>
  <div v-for="a in changes" :key="a.key" class="outfit">
   <b v-if="changes.length>1||+a.key!==slot">{{a.name}} · </b>{{a.items.join('、')}}
   <div class="icons">
    <img v-if="a.weapon" :src="a.weapon.iconUrl" :alt="a.weapon.name">
    <img v-for="g in a.gear" :key="g.id" :src="icon(g)" :alt="g.name">
    <img v-if="a.book" :src="a.book.iconUrl" :alt="a.book.name">
   </div>
  </div>
  <div v-if="allocation" class="outfit">
    <b>加试全队催化剂</b>
    <span v-if="allocation.ids"> · 同轴初筛 {{signed(((data.finish?.fixedBefore??data.team.score.damage)-allocation.baseline)/secs)}} DPS</span>
    <p v-for="r in catalystRows" :key="r">{{r}}</p>
    <p v-if="allocation.reason">{{allocation.reason}}</p>
   </div>
   <div v-if="proof?.error||error" class="neg" role="alert">{{error||proof?.error}}</div>
  <div class="cta" v-if="revised">
   <button class="primary" :disabled="!!proof?.error" @click="apply(false)">{{sameAxis?'试穿整套':'试用此轴'}}</button>
   <button :disabled="!!proof?.error" @click="apply(true)">应用并看轴</button>
  </div>
  <div v-if="proof?.t" class="why">
   <p v-if="proof.before&&proof.after">普通暴击 {{decimal(100*proof.before.stats.critRate)}}% → {{decimal(100*proof.after.stats.critRate)}}% · 谐振暴击 {{decimal(100*proof.before.stats.ampRate)}}% → {{decimal(100*proof.after.stats.ampRate)}}%</p>
   <p>直伤 {{signed(actual.direct-original.directDamage)}}，谐振 {{signed(actual.resonance-original.resonanceDamage)}}。触发 {{original.resonanceCount}} → {{actual.count}} 次。</p>
   <p v-if="proof.aura" class="sensitive">{{proof.aura.label}} 按多本叠加计算，实机待核。<template v-if="proof.aura.damage!=null">仅保留最强一本的团队效果，同轴 {{decimal(proof.aura.damage/secs)}} DPS。</template><template v-else>单本对照未通过 · {{proof.aura.error}}</template></p>
    <p v-if="proof.effect">{{revelation(proof.book)?.name}} · {{proof.effect.title}}。{{proof.effect.desc}}<span v-if="proof.effect.without!=null&&proof.effect.without<damage&&delta>0" class="sensitive">关掉此效果会翻转结果，触发规则待实机核实。</span></p>
  </div>
  <details @toggle="details=($event.target as HTMLDetailsElement).open">
   <summary>单换、联换与逐击依据</summary>
   <div class="scores" v-for="g in grid" :key="g.id">
    <span>{{custom&&g.id==='stock'?'当前原装':g.title}}</span>
    <template v-if="g.score"><b>{{decimal(g.score.damage/secs)}}</b><span>{{percent(g.score.damage,damage)}}</span></template>
    <span v-else class="neg">{{'failure' in g?g.failure?.message:'不可用'}}</span>
   </div>
   <p v-if="data.finish?.byAxis?.[data.paired.runs[1].selected]">这条重排轴的配装与同轴推荐不同。切换对照时会同步切换装备。</p>
   <div v-for="c in report" :key="c.id" class="scores">
    <button @click="pick(c.id)" :aria-pressed="active===c.id">{{c.title}}</button>
    <b>{{decimal(c.score!.damage/secs)}}</b><span>{{percent(c.score!.damage,damage)}}</span>
   </div>
   <p>本人直伤与谐振合计 {{signed((actual.own[slot]-(original.slotDamage[slot]??0))/secs)}} DPS。</p>
   <section v-if="controls.length" class="restore-check" aria-label="动机和附记的同轴对照">
    <b>保留新配装和按键，只换回指定项</b>
    <div v-for="c in controls" :key="c.key">
     <span>{{c.title}} · {{c.slots.map(i=>who(input.team[i])).join('、')}}</span>
     <span v-if="c.damage!=null">{{decimal(c.damage/secs)}} DPS · 选中方案比它
      <strong :class="actual.damage>=c.damage?'pos':'neg'">{{signed((actual.damage-c.damage)/secs)}} DPS（{{percent(actual.damage,c.damage)}}）</strong>
     </span>
     <span v-else class="neg">无法对照 · {{c.blocked}}</span>
    </div>
    <small>保留选中方案的队友、其他装备和轴。各项收益不能直接相加。</small>
   </section>
   <div v-for="a in changes" :key="a.key" class="source">
    <p v-if="a.weapon">{{a.weapon.name}} · {{motiveSource(a.weapon.id)}}</p>
    <p v-for="g in a.gear" :key="g.id">{{g.name}} +{{g.refinement}} · {{dungeon(g.suitId)}}</p>
    <p v-if="a.book">{{a.book.name}} · {{bookSource(a.book.id)}}</p>
   </div>
   <template v-if="proof?.t&&details">
    <p>当前大招 {{split(original)}}<br>对照大招 {{split(proof.t)}}</p>
    <p v-if="proof.trace.first">首个伤害或资源变化在第 {{proof.trace.first.i+1}} 步。</p>
    <details><summary>逐步直伤、谐振与资源</summary>
     <button class="event" v-for="r in proof.trace.changes" :key="r.i" @click="seek(r.e.stepId)">
      <b>{{r.i+1}} · {{time(r.e.startTick)}} {{r.e.shortName}}<span v-if="r.e.actionId!==r.other.actionId"> → {{time(r.other.startTick)}} {{r.other.shortName}}</span></b>
      <span>直伤 {{signed(r.d)}} · 谐振 {{signed(r.rd)}}</span>
      <small>按键前反应釜 {{decimal(r.e.reactorBefore)}} → {{decimal(r.other.reactorBefore)}} · 绝技 {{decimal(r.e.ultBefore)}} → {{decimal(r.other.ultBefore)}}</small>
     </button>
    </details>
   </template>
  </details>
  <details v-if="equivalents.length"><summary>同分替换 · 逐件核对副本</summary>
   <div v-for="g in equivalents" :key="g.slot" class="alternates">
    <b>{{g.slot}}</b>
    <button v-for="p in g.items" :key="p.id" :aria-pressed="g.id===p.id" @click="alternate(g.i,p.id)">
     <img :src="icon(p)" alt=""><span>{{p.name}}<small>{{dungeon(p.suitId)}}</small></span><small>{{g.id===p.id?'已选':'选用'}}</small>
    </button>
   </div>
  </details>
  <details v-if="runs&&paired">
   <summary>同预算重排 · 每边 {{paired.budget}} 次<template v-if="data.reserve?.reruns"> × 2 轮</template></summary>
   <p>{{data.personal.length>1?'全队联换':'本人联换'}}与原装各自搜索，互换结果轴。保留合法原轴。</p>
   <p v-if="data.reserve?.reruns">补选提高了同轴伤害，双方从相同起点再搜一轮。同轴较补选前多 {{decimal((data.team.score.damage-data.reserve.before)/secs)}} DPS。<template v-if="data.reserve.retained">部分时间轴沿用上一轮的更高分配装。</template></p>
   <p v-if="runs[0].score&&runs[1].score">仅换装 {{signed((data.team.score.damage-damage)/secs)}} DPS · 仅换轴 {{signed((runs[0].score.damage-damage)/secs)}} DPS · 同时调整 {{signed((runs[1].score.damage-damage)/secs)}} DPS</p>
   <div class="scores" v-for="r in runs" :key="r.id">
    <button v-if="r.score" @click="pick(r.id)" :aria-pressed="active===r.id">{{r.title}}</button>
    <template v-if="r.score"><b>{{decimal(r.score.damage/secs)}}</b><span>{{percent(r.score.damage,damage)}}</span></template>
   </div>
   <p v-if="runs[0].score&&runs[1].score">重排后，联换相对原装 {{percent(runs[1].score.damage,runs[0].score.damage)}}。相同轴已去重，共 {{paired.steps.length}} 条。</p>
  </details>
  <small>本人固定轴比较 {{study.tested}} 套，{{study.legal}} 套合法。<template v-if="data.personal.length>1">全队初筛 {{data.team.tests}} 次。</template><template v-if="data.reserve">补选复查 {{data.reserve.scans+data.reserve.extraTests}} 次。</template>只显示已比较范围内结果。</small>
  <details v-if="Object.keys(study.reasons).length"><summary>未通过的候选</summary><p v-for="(count,msg) in study.reasons">{{count}} 次 · {{msg}}</p></details>
 </section>
 <div v-else-if="!custom" class="local">
  <b>{{store.jointUndo.value?'试穿已生效':'当前配置'}}</b>
  <p>已按当前装备和轴计算。{{store.jointUndo.value?'撤销可回到换装前。':'可在换装页按自己的约束搜索。'}}</p>
  <button @click="openPanel('换装',slot)">换装与联合优化</button>
  <button v-if="store.jointUndo.value" @click="store.undo()">撤销试穿</button>
 </div>
</template>

<style scoped>
.joint,.local{margin-bottom:12px;padding:14px;border-radius:14px;border:1px solid var(--border-strong);background:var(--bg-surface);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;line-height:1.5}
header,.total,.scores,.icons,.cta,.alternates button{display:flex;align-items:center;gap:6px;justify-content:space-between;flex-wrap:wrap}
.choices{margin:10px 0;display:flex;gap:6px}
button,.choices button{font:inherit;color:inherit;background:var(--bg-subtle);border-radius:9px;min-height:44px;padding:7px 10px;border:1px solid var(--border-strong)}
button[aria-pressed=true]{color:var(--accent);background:var(--accent-soft);border-color:var(--accent)}
.choices button{font-size:.9375rem;padding:8px 3px;line-height:1.4;flex:1;text-wrap:balance}
.choices strong,.alternates small,.sensitive{display:block}
.total strong{font-size:1.5rem;letter-spacing:-.03em}
small,.source{font-size:.875rem;color:var(--text-secondary)}
.pos{color:var(--success)}.neg{color:var(--danger)}.tip,.sensitive{color:var(--gold)}
p,.outfit{margin:6px 0}
.icons{justify-content:flex-start;margin:6px 0}
img{width:42px;height:42px;object-fit:contain;border-radius:8px;background:var(--bg-subtle)}
.outfit{font-size:1.0625rem;font-weight:600}
.cta button{flex:1}.cta .primary{background:var(--accent);color:var(--accent-text);font-weight:650}
.cta{margin:10px 0}
.why{padding:6px 10px;background:var(--bg-subtle);border-radius:9px;font-size:.9375rem}
summary{padding:10px 0;min-height:44px;color:var(--accent);cursor:pointer;font-weight:600}
details{border-top:1px solid var(--border-subtle);margin-top:5px}
.scores{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;text-align:right;padding:6px 0}
.scores>*:first-child{text-align:left}
.event,.alternates button{width:100%;text-align:left;margin:4px 0}.event span,.event small{display:block}.alternates button>span{flex:1}
@media(max-width:480px){.joint{padding:10px}.choices button{font-size:.875rem}.scores{font-size:.9375rem}}
.restore-check{margin-block:12px;padding:12px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px;line-height:1.5;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.restore-check>div{display:grid;gap:2px;margin:8px 0;padding-top:8px;border-top:1px solid var(--border)}
.restore-check small{font-size:max(14px,.875rem);color:var(--text-muted)}
</style>
