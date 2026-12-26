<script setup lang="ts">
import {computed,ref,shallowRef,watch,onBeforeUnmount} from 'vue'
import {chosenEdits} from '../storage/finishGear'
import {createDefaultFormulaConfig,withTeamStudy,describeWindow,CHARACTER_MAP,ENEMY_MAP,reviewRotation,withoutOutgoing,REVELATION_MAP,measureInputs,searchBattleWindow,type WindowRequest} from '@sp-lab/engine'
import {getCatalog} from '../storage/presetCatalog'
import {cancelGear,gearTask,loadoutRules}from '../storage/gearCache'
import {runStudy,type LocalOptions}from '../storage/localStudy'
import {stages}from '../storage/pairedTeams'
import {supportObservation,loadSupportPlan}from '../storage/supportGear'
import {familiarName as name,type RankMode}from '../storage/teamRank'
import {loadDivision,emptyChoice,type Board,type Result}from '../storage/rosterBoard'
import {comparison,type Observation}from '../storage/support'
import {useLabStore}from '../composables/useLabStore'
import {workSlot}from '../composables/workspaceNavigation'
import {callWorker}from '../workers/engineClient'
import TeamPicker from './TeamPicker.vue'
import BuildSummary from './BuildSummary.vue'
const store=useLabStore(),board=shallowRef<Board>(),data=shallowRef<Result[]>([])
const pick=ref(emptyChoice()),slug=ref('restored/latest/C01'),opening=ref(100),advanced=ref(false),stars=ref(3),owned=ref(false)
const groups=computed(()=>board.value?.groups.filter(g=>g.opening===opening.value&&g.slug.startsWith('restored/'))??[])
const group=computed(()=>groups.value.find(g=>g.slug===slug.value))
const driver=computed(()=>data.value[0]?.leader??'')
const slot=ref(workSlot.value??1),busy=ref(''),error=ref(''),notice=ref('')
const A=ref(''),B=ref('')
const ids=computed(()=>[...new Set(data.value.flatMap(r=>r.members))])
const basis=ref<RankMode>('stock')
const supportsJoint=computed(()=>data.value.length&&data.value.every(r=>r.regular.length===12&&(!r.advanced||r.advanced.length===12)))
const fmt=(n:number|null)=>n===null?'—':n.toFixed(2)
const validCount=computed(()=>data.value.filter(r=>!advanced.value||!!r.advanced).length)
const expected=computed(()=>group.value?.teams??0)
function observe(data:Result[],leader:string){
 const held=new Set(store.activeBox.value.characters.map(x=>x.characterId))
 return data.filter(r=>r.leader===leader&&(!advanced.value||!!r.advanced)&&(!pick.value.driver||r.leader===pick.value.driver)&&
  pick.value.must.every(k=>r.members.includes(k))&&!pick.value.omit.some(k=>r.members.includes(k))&&
  (!owned.value||r.members.every(k=>held.has(k)))&&r.members.filter(k=>k!==r.leader&&CHARACTER_MAP.get(k)?.rarity===5).length<=stars.value)
  .flatMap(r=>supportObservation(r,advanced.value,basis.value)??[])
}
const rows=computed(()=>observe(data.value,driver.value))
const matrix=shallowRef<Array<{g:string;s:ReturnType<typeof comparison>['list']}>>([])
const scanning=ref(false)
let scan:AbortController|undefined
function stopMatrix(){scan?.abort();matrix.value=[];scanning.value=false}
watch([opening,advanced,stars,pick,owned,basis],stopMatrix,{deep:true})
async function buildMatrix(){
 stopMatrix();const controller=scan=new AbortController()
 scanning.value=true
 try{
  for(const g of groups.value){
   const v=await loadDivision(board.value!,g,controller.signal)
   if(controller.signal.aborted)return
   const lead=v[0]?.leader
   if(!lead)continue
   const s=comparison(observe(v,lead),lead,'','').list
   matrix.value=[...matrix.value,{g:g.label,s}]
  }
 }catch(e){if(!controller.signal.aborted)error.value=String(e)}
 finally{if(!controller.signal.aborted)scanning.value=false}
}
const stats=computed(()=>comparison(rows.value,driver.value,A.value,B.value))
const detail=shallowRef<Awaited<ReturnType<typeof loadSupportPlan>>>()
let ctrl:AbortController|undefined
function reset(){ctrl?.abort();busy.value=error.value=notice.value='';detail.value=undefined}
let disposed=false
async function start(){
 try{
  const v=await getCatalog()
  if(disposed)return
  if(!v.board?.archiveVersion)throw Error('当前包没有历史实装分档，请载入完整包')
  const h=store.preferredDriver.value
  if(h){
   const m=store.team.value.find(m=>m.characterId===h)
   const target=h==='1501'?'C01':h==='1001'?(m?.constellation===2?'D21':'D01'):h==='1009'?'K'+(m?.constellation??0):''
   const match=target&&v.board.groups.find(g=>g.slug==='restored/latest/'+target)
   if(match)slug.value=match.slug
  }
  board.value=v.board
 }catch(e){error.value=String(e)}
}
void start()
async function load(){
 reset();data.value=[];pick.value=emptyChoice()
 if(!board.value||!group.value)return
 const t=ctrl=new AbortController();busy.value='读取实装分档…'
 try{
  const v=await loadDivision(board.value,group.value,t.signal)
  if(t.signal.aborted)return
  if(v.some(r=>r.leader!==v[0].leader||r.regular[6]==null))throw Error('缺少锁定主控或个人伤害')
  if(!v.every(r=>r.regular.length===12&&(!r.advanced||r.advanced.length===12)))basis.value='stock'
  data.value=v;A.value=stats.value.list[0]?.id??'';B.value=stats.value.list[1]?.id??''
 }catch(e){if(!t.signal.aborted)error.value=String(e)}
 finally{if(!t.signal.aborted)busy.value=''}
}
watch(group,load)
watch([advanced,stars,pick,owned,A,B,basis],()=>{if(data.value.length)reset()})
onBeforeUnmount(()=>{disposed=true;stopMatrix();reset();generation++})
async function show(z:Observation,actor?:string){
 reset()
 const t=ctrl=new AbortController();busy.value='复核动作…'
 try{const d=await loadSupportPlan(board.value!,group.value!,z.r,advanced.value,basis.value,t.signal)
  if(!t.signal.aborted){
    const at=d.check.input.team.findIndex(v=>v.characterId===actor)
    if(at>=0)slot.value=at
    detail.value=d
  }
 }catch(e){if(!t.signal.aborted)error.value=String(e)}finally{if(!t.signal.aborted)busy.value=''}
}
async function use(action:'save'|'trial'){
 const x=detail.value;if(!x)return
 try{await store.usePreset(x.preset,x.check,action,()=>detail.value===x);if(action==='save')notice.value='已另存至我的方案'}
 catch(e){error.value=String(e)}
}
const effects=computed(()=>{
 const x=detail.value;if(!x)return []
 const input=x.check.input,source=slot.value,base=x.check.timeline
 const ids=new Map<string,string>()
 for(const b of base.buffSpans)if(b.sourceSlot===source&&b.targetSlot!==source)ids.set(b.id,b.name)
 ids.set('ult-share','命中向队友分享绝技能量')
 ids.set('shield-link','为队友上盾与护盾触发')
 ids.set('party-heal','队友治疗与治疗触发')
 ids.set('personal-reactor','独立诊断 · 个人反应釜获取')
 ids.set('resonance-input','独立诊断 · 本人谐振积蓄')
 const book=REVELATION_MAP.get(input.team[source]?.revelationId??'')
 if(book&&[9031,9071,9112,9151].includes(book.affixId))ids.set('book-'+book.affixId,book.name)
 return [...ids.keys(),''].map(id=>{
  const r=withoutOutgoing(source,id||undefined,()=>reviewRotation(input,createDefaultFormulaConfig()))
  const first=base.events.findIndex((e,i)=>e.breakdown.expectedDamage!==r.timeline.events[i]?.breakdown.expectedDamage)
  const state=(s:typeof base.snapshots[number])=>JSON.stringify([s.slotUlt,s.slotReactor,s.slotResource,s.enemyResonance])
  const fork=base.snapshots.find((s,j)=>!r.timeline.snapshots[j]||state(s)!==state(r.timeline.snapshots[j]))
  const end=base.snapshots.at(-1),alt=r.timeline.snapshots.at(-1)
  const resource=input.team.map(m=>{
   const i=m.slot
   return name(m.characterId!)+' 绝技 '+fmt((end?.slotUlt[i]??0)-(alt?.slotUlt[i]??0))+' / 釜 '+fmt((end?.slotReactor[i]??0)-(alt?.slotReactor[i]??0))
  }).join(' · ')
  return {id,resource,name:ids.get(id)??'合并关闭',loss:r.issue?null:(base.totalDamage-r.timeline.totalDamage)/60,
   who:Object.values(base.slotDamage).map((d,i)=>name(input.team[i].characterId!)+ ' '+fmt((d-r.timeline.slotDamage[i])/60)).join(' · '),
   first:(first<0?'无直伤分叉':'直伤第 '+(first+1)+' 步')+(fork?' · 资源首次分叉 '+fork.timeSec.toFixed(2)+' 秒':''),problem:r.issue?.message,windows:base.buffSpans.filter(b=>b.id===id&&b.sourceSlot===source).map(b=>b.startTick/10+'–'+Math.min(b.endTick,600)/10+'s').join(' / ')}
 })
})
const tune=ref(false)
const checks=ref<Record<string,string>>({})
let revision=0
watch([detail,slot],()=>{checks.value={};revision++})
async function control(id:string){
 const x=detail.value;if(!x)return
 const ver=revision,s=slot.value,input=x.check.input
 const request:WindowRequest={team:input.team,enemy:ENEMY_MAP.get(input.enemyId)!,config:createDefaultFormulaConfig(),battleTicks:input.rotationSettings.battleWindowTicks!,driverSlot:x.preset.row.driver,startResources:input.rotationSettings.startResources,budget:112,seed:103,requireAll:true}
 checks.value[id]='重排中…'
 try{
  const effect=id||undefined
  const a=await callWorker('window_search',request,()=>searchBattleWindow(request))
  if(ver!==revision)return
  const b=await callWorker('support_control',{slot:s,effect,request},()=>withoutOutgoing(s,effect,()=>searchBattleWindow(request)))
  if(ver!==revision)return
  checks.value[id]=a.best&&b.best?'正常 '+fmt(a.best.score.totalDamage/input.totalSeconds)+' / 关闭 '+fmt(b.best.score.totalDamage/input.totalSeconds)+' · 重排净差 '+fmt((a.best.score.totalDamage-b.best.score.totalDamage)/input.totalSeconds)+' DPS · 调用 '+a.calls+' / '+b.calls:'预算内缺少合法对照轴'
 }catch(e){if(ver===revision)checks.value[id]=String(e)}
}
const replacement=shallowRef<{before:{builds:WindowRequest['team'];plan:NonNullable<ReturnType<typeof searchBattleWindow>['best']>};summary:string;input:WindowRequest['team'];plan:NonNullable<ReturnType<typeof searchBattleWindow>['best']>;request:WindowRequest}>()
const candidate=ref(''),pending=ref(false),progress=ref('')
const owner=Symbol()
onBeforeUnmount(()=>cancelGear(owner))
function interrupt(){generation++;pending.value=false;progress.value='';cancelGear(owner)}
let generation=0
const current=store.fixedInput
const available=computed(()=>ids.value.filter(id=>!store.team.value.some(m=>m.characterId===id)))
watch([current,slot,candidate,data,tune,rows],()=>{replacement.value=undefined;interrupt()})
async function swap(){
 const input=current.value;if(!input)return
 const n=++generation;pending.value=true;error.value=''
 try{
  const id=candidate.value,at=slot.value
  const retained=input.team.filter(m=>m.slot!==at).map(m=>m.characterId!)
  const shared=(row:Observation)=>retained.filter(key=>row.r.members.includes(key)).length
  const r=rows.value.filter(v=>v.r.members.includes(id)).sort((a,b)=>shared(b)-shared(a)||b.team-a.team||a.r.id.localeCompare(b.r.id))[0]?.r
  if(!r)throw Error('该角色没有符合条件的实装，请调整筛选')
  const d=await loadSupportPlan(board.value!,group.value!,r,advanced.value,basis.value,new AbortController().signal)
  if(n!==generation)return
  const fresh=d.check.input.team.find(m=>m.characterId===id)!
  const team=input.team.map((m,i)=>i===at?{...fresh,slot:i}:m)
  const resources={...input.rotationSettings.startResources},old=team[at]&&input.team[at].characterId!
  const pct=(resources[old]?.ultimate??0)/CHARACTER_MAP.get(old)!.ultMax
  if(![0,1].includes(pct)||resources[old]?.reactor!==0)throw Error('自定义资源无法跨角色对应，请先切换满能或零能')
  delete resources[old];resources[id]={ultimate:CHARACTER_MAP.get(id)!.ultMax*pct,reactor:0}
  const field=measureInputs(store.timelineResult.value).field,driverSlot=field.indexOf(Math.max(...field))
  if(at===driverSlot)throw Error('同位试换请保留站场主控')
  const req:WindowRequest={team,enemy:ENEMY_MAP.get(input.enemyId)!,config:store.formulaConfig.value,battleTicks:input.rotationSettings.battleWindowTicks!,startResources:resources,requireAll:true,driverSlot,budget:112,seed:103}
  const trial=async (r:WindowRequest)=>{
    const who=r.team[at].characterId===id?'替补队':'原队'
    progress.value=who+' · 搜索出场顺序'
    const result=await gearTask('window_search',r,()=>searchBattleWindow(r),owner)
    if(n!==generation)throw Error('已更换队伍')
    if(!result.best)throw Error(result.error??'未搜到合法轴')
    let plan=result.best,builds=r.team
    if(tune.value){
      const source:LocalOptions={
        input:{...input,team:builds,steps:plan.steps,rotationSettings:{...input.rotationSettings,startResources:r.startResources}},
        config:r.config,slot:driverSlot,driverSlot,scope:'theory',family:'both',ceiling:4,locks:{catalyst:true},
        budget:28,seed:103,thorough:false,all:true,contract:loadoutRules
      }
      const answer=await gearTask('joint_study',{source},()=>runStudy({source}),owner,p=>{
        if(n===generation)progress.value=who+' · '+p.label+' · '+p.count+' 次'
      })
      if(n!==generation)throw Error('已更换队伍')
      const j=answer.paired.runs[answer.pick]
      const steps=answer.paired.steps[j.selected]
      if(answer.pick===1)builds=withTeamStudy(source,chosenEdits(answer))
      const replay=reviewRotation({...source.input,team:builds,steps},r.config)
      if(!replay.summary||replay.summary.totalDamage!==j.grid[j.selected].score?.damage||replay.summary.totalDamage<plan.score.totalDamage)throw Error('联合装备方案复验不一致')
      plan={...plan,steps,score:describeWindow(replay.timeline)}
    }
    return {plan,builds}
  }
  const before=await trial({...req,team:input.team,startResources:input.rotationSettings.startResources})
  if(n!==generation)return
  const after=await trial(req)
  const s=after.plan.score,a=before.plan.score,t=s.firstUltimate[at]
  const detail=reviewRotation({...input,team:after.builds,steps:after.plan.steps,rotationSettings:{...input.rotationSettings,startResources:resources}},req.config)
  if(detail.issue||detail.summary?.totalDamage!==s.totalDamage)throw Error(detail.issue?.message??'复验不一致')
  const buffs=[...new Set(detail.timeline.buffSpans.filter(b=>b.sourceSlot===at).map(b=>b.name))]
  const summary='同预算原队 '+fmt(a.totalDamage/input.totalSeconds)+' DPS · 同预算差 '+fmt((s.totalDamage-a.totalDamage)/input.totalSeconds)+' · 主控差 '+fmt((s.damageBySlot[driverSlot]-a.damageBySlot[driverSlot])/input.totalSeconds)+' · 替补个人 '+fmt(s.damageBySlot[at]/input.totalSeconds)+' DPS · 切换 '+s.switches+' 次 · 替补首大 '+(t==null?'未开':t/10+' 秒')+' · '+after.plan.steps.length+' 步 · '+(buffs.join('、')||'未记录增益')
  if(n===generation)replacement.value={before,input:after.builds,plan:after.plan,request:req,summary}
 }catch(e){if(n===generation)error.value=String(e)}finally{if(n===generation)pending.value=false}
}
async function saveBefore(){
 const z=replacement.value,v=current.value;if(!z||!v)return
 try{await store.savePlanCopy({...v,team:z.before.builds,steps:z.before.plan.steps},z.before.plan.score.totalDamage,'同位试换 · 原队重排');notice.value='已保存原队重排副本'}
 catch(e){error.value=String(e)}
}
async function apply(save=false){
 const z=replacement.value,v=current.value;if(!z||!v)return
 const x={...v,team:z.input,steps:z.plan.steps,rotationSettings:{...v.rotationSettings,startResources:z.request.startResources}}
 try{if(save){await store.savePlanCopy(x,z.plan.score.totalDamage,'同位试换 · '+name(candidate.value));notice.value='已保存替换副本'}
 else store.applyWindowPlan(x,z.plan.score.totalDamage)}catch(e){error.value=String(e)}
}
</script>
<template>
<section class="decision">
 <header><h2>辅助榜</h2><small>固定主控与两名队友，比较第四人 · 60 秒单体</small></header>
 <div class="strip">
  <select v-model="slug" aria-label="辅助榜档位"><option v-for="g in groups" :key="g.slug" :value="g.slug">{{g.label}}{{g.slug.startsWith('restored/gear/')?' · 原配装档':''}}</option></select>
  <select v-model.number="opening" aria-label="初始绝技"><option :value="100">满能</option><option :value="0">零能</option></select>
  <select v-if="supportsJoint" v-model="basis" aria-label="辅助榜配装"><option v-for="(t,k) in stages" :value="k" :key="k">{{t}}</option></select>
  <select v-model="advanced" aria-label="手法"><option :value="false">常规</option><option :value="true">进阶</option></select>
  <select v-model.number="stars" aria-label="五星队友"><option v-for="s in [3,2,1,0]" :key="s" :value="s">五星队友 ≤ {{s}}</option></select>
  <label><input type="checkbox" v-model="owned"> 只看持有 · 公共练度</label>
 </div>
 <small v-if="basis!=='stock'">以所选手法为起点。比较时会调整全队配装，同名团队增益按可叠加计算，实机待核。</small>
 <p v-if="busy">{{busy}}</p><p role="alert" v-if="error">{{error}} <button @click="board?load():start()">重试</button></p>
 <details><summary>必带与排除角色</summary><TeamPicker v-model="pick" :ids="ids"/></details>
 <p>{{name(driver)}}站场 · 已验证 {{validCount}} / {{expected}} 队 · 缺 {{expected-validCount}} · 筛选后 {{rows.length}} 队</p>
 <details v-if="current" :open="workSlot!==null"><summary>我的队第四人换谁</summary>
 <div class="strip"><select v-model.number="slot" aria-label="替换位置"><option v-for="m in current.team" :value="m.slot" :key="m.slot">{{name(m.characterId!)}}</option></select>
 <select v-model="candidate" aria-label="替补"><option value="">选择替补</option><option v-for="key in available" :value="key" :key="key">{{name(key)}}</option></select>
 <label><input v-model="tune" type="checkbox">双方全队快速重配</label>
 <button :disabled="pending||!candidate" @click="swap">{{pending?'搜索中…':tune?'双方重配并重搜':'锁定其余三人重搜'}}</button>
 <span v-if="pending" role="status">{{progress}}</span><button v-if="pending" @click="interrupt">停止替补试算</button>
 <small>从当前档取与队友重合最多的替补样本。{{tune?'双方按相同预算联换行装、启示、四星及以下动机和同等级附记，保留已有专属作对照。':'保留其余三人的装备。'}}</small>
 <button v-if="store.jointUndo.value" @click="store.undo()">撤销替换</button></div>
 <small>原队和替补队各用 112 次搜索。启用全队重配后，每边再对原装与联换各重排 28 次，按团队总伤取高。</small>
 <div v-if="replacement" class="strip">团队 {{fmt(replacement.plan.score.totalDamage/current.totalSeconds)}} DPS · 比当前轴 {{fmt((replacement.plan.score.totalDamage-store.timelineResult.value.totalDamage)/current.totalSeconds)}} · {{replacement.summary}} · 替补 {{fmt(replacement.plan.score.damageBySlot[slot]/current.totalSeconds)}} · 切人 {{replacement.plan.score.switches}} 次
 <button @click="apply()">应用副本</button><button @click="saveBefore">另存原队</button><button @click="apply(true)">另存替换</button></div></details>
 <details><summary>跨主控对照 · 中位增幅与组数</summary>
 <button :disabled="scanning" @click="buildMatrix">按当前筛选计算</button> <button v-if="scanning" @click="stopMatrix">取消</button>
 <div v-if="matrix.length" class="scroll"><table><thead><tr><th>站场档位</th><th v-for="k in ids" :key="k">{{name(k)}}</th></tr></thead><tbody>
 <tr v-for="m in matrix" :key="m.g"><td>{{m.g}}</td><td v-for="k in ids" :key="k"><span v-for="z in m.s.filter(v=>v.id===k)" :key="k" :style="{background:(z.median??0)>0?'#16a08533':'#e6616133'}">{{fmt(z.median)}}% · {{z.n}}</span></td></tr>
 </tbody></table></div></details>
 <div class="strip"><strong>同位对比</strong>
 <select v-model="A" aria-label="候选 A"><option v-for="r in stats.list" :key="r.id" :value="r.id">{{name(r.id)}}</option></select> 对
 <select v-model="B" aria-label="候选 B"><option v-for="r in stats.list" :key="r.id" :value="r.id">{{name(r.id)}}</option></select>
 <template v-if="stats.pairs.length">{{stats.pairs.length}} 组 · {{stats.wins}} 胜 {{stats.ties}} 平 {{stats.losses}} 负 · Δ {{fmt(stats.diff)}} DPS · {{fmt(stats.ratio)}}%
 <small>按差值中位数选代表队，切换口径时代表队可能变化。</small>
 <button @click="show(stats.pairs[0].left,A)">代表队 A</button><button @click="show(stats.pairs[0].right,B)">代表队 B</button></template><span v-else>无共同样本</span></div>
 <article v-if="detail" class="decision-card">
 <div class="strip"><strong>{{stages[basis]}} · {{fmt(detail.check.summary.totalDamage/detail.check.input.totalSeconds)}} DPS</strong>
 <span>{{detail.check.input.team.map(m=>name(m.characterId!)).join(' / ')}}</span>
 <button @click="use('trial')">试用并看轴</button><button @click="use('save')">保存为我的方案</button>{{notice}}</div>
 <div class="members-grid"><div v-for="m in detail.check.input.team" :key="m.slot"><BuildSummary :m="m"/><button @click="slot=m.slot">查看贡献</button></div></div>
 <p class="personal">{{name(detail.check.input.team[slot].characterId!)}} · 本人 {{fmt((detail.check.timeline.slotDamage[slot]??0)/detail.check.input.totalSeconds)}} DPS · 以下为固定轴关闭对外效果后的团队损失</p>
 <small>固定轴保留自身动作。重排对照使用相同预算，允许其他队员调整动作。覆盖注册的增益、敌方减益和启示光环。合并关闭包含绝技分享、队友上盾及治疗。个人回釜和谐振积蓄仅为独立诊断。各项不能相加。</small>
 <details v-for="x in effects" :key="x.name"><summary>{{x.name}} · {{x.problem||fmt(x.loss)}}</summary>{{x.problem||x.who}} · {{x.first}} · {{x.windows}}
 <p v-if="!x.problem">末态差 · {{x.resource}}</p>
 <button :disabled="checks[x.id]==='重排中…'" @click="control(x.id)">同预算重排对照</button> {{checks[x.id]}}</details>
 </article>
 <p v-if="!stats.list.length&&!busy">没有至少两名可比队友，请放宽筛选。</p>
 <template v-else><small>相对同组三人基准的中位数，含本人伤害、配装和团队联动。区间为 P25–P75。</small>
 <div class="scroll support-list"><table><thead><tr><th>队友</th><th>团队 Δ</th><th>区间 %</th><th>团队 Δ DPS</th><th>站场 Δ</th><th>组数</th><th>高于中位</th><th>验证轴</th></tr></thead>
 <tbody><tr v-for="s in stats.list" :key="s.id"><td><img :src="CHARACTER_MAP.get(s.id)?.avatarUrl">{{name(s.id)}}</td><td>{{fmt(s.median)}}%</td><td>{{fmt(s.p25)}} ～ {{fmt(s.p75)}}</td><td>{{fmt(s.absolute)}}</td><td>{{fmt(s.own)}}%</td><td>{{s.n}}</td><td>{{fmt(s.positive)}}%</td><td><button @click="show(s.typical,s.id)">典型队</button> <button @click="show(s.top,s.id)">最高队</button></td></tr></tbody></table></div></template>
</section>
</template>

<style scoped>
.decision :is(button,summary,select){scroll-margin:16px}
.decision :is(p,details,small,.decision-card){overflow-wrap:anywhere}
.decision label:has(input[type="checkbox"]){display:inline-flex;min-height:44px;gap:5px;align-items:center}
.decision input[type=checkbox]{width:18px;height:18px}
.personal{font-weight:700}
.support-list button+button{margin-inline-start:6px}
@media(max-width:850px){
 .decision header{gap:2px}
 .decision .decision-card,.members-grid>div{min-width:0;padding:9px}
 .decision .members-grid{grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr))}
 .support-list table,.support-list tbody{display:block;min-width:0;max-width:100%}
 .support-list thead{display:none}
 .support-list tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;margin-block:8px;padding:10px;border:1px solid var(--border-subtle);border-radius:12px}
 .support-list td,.support-list td:first-child{position:static;min-width:0;max-width:none;box-shadow:none;white-space:normal;overflow-wrap:anywhere;border:0;padding:0;font-size:1rem;text-align:left}
 .support-list td:first-child,.support-list td:nth-child(3),.support-list td:last-child{grid-column:1/-1}
 .support-list td:first-child{font-weight:650;font-size:1.125rem}
 .support-list td:before{font-size:.875rem;color:var(--text-secondary);display:block}
 .support-list td:nth-child(2):before{content:'团队变化'}
 .support-list td:nth-child(2){grid-row:2;grid-column:1}
 .support-list td:nth-child(4){grid-row:2;grid-column:2}
 .support-list td:nth-child(3):before{content:'四分位区间'}
 .support-list td:nth-child(4):before{content:'团队 DPS 差值'}
 .support-list td:nth-child(5):before{content:'主控伤害变化'}
 .support-list td:nth-child(6):before{content:'可比组数'}
 .support-list td:nth-child(7):before{content:'高于中位'}
 .support-list td:last-child{display:flex}
 .support-list td:last-child button{flex:1}
}
</style>