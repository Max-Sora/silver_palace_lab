import { ref, shallowRef, watch, nextTick } from 'vue'
import { useLabStore } from './useLabStore'
import { getPreset, type Preset, type PresetCheck } from '../storage/presetCatalog'
import type { ClockHistory, JointSnapshot } from '../storage/rosterBoard'

type Readout = { preset: Preset; check: PresetCheck; history?: ClockHistory; joint?: JointSnapshot }
export type Route = { compare?:'stock'|'paired'|'fixed'; id:string; label:string; dps:number; link:string; read:(signal:AbortSignal)=>Promise<Readout> }
export type DeskRow = { anchor:string; routes:Route[] }
export const presetRoute=(p:Preset):Route=>({id:p.id,label:p.variant||p.row.method,dps:p.row.damage/p.row.seconds,
 link:'?preset='+encodeURIComponent(p.id),read:async signal=>({preset:p,check:await getPreset(p,signal)})})
export const desk=shallowRef<{
 rows:DeskRow[]; index:number; route:Route; original:string; score:number; preset:Preset
 migration?:ClockHistory; joint?:JointSnapshot
}>()
export const panels=['看轴','装备','换装','养成','伤害','贡献'] as const
export type Panel=typeof panels[number]
export type Category='motive'|'suit'|'book'|'note'
export const focus=ref(0),pane=ref<Panel>('看轴'),category=ref<Category>('motive'),loadError=ref(''),loading=ref(false)
export const signature=()=>{
 const s=useLabStore()
 return JSON.stringify([s.fixedInput.value,s.formulaConfig.value])
}
type Position={focus:number;panel:Panel;category:Category;left:number;scroll:number}
const sessions=new Map<string,Position&{resume:()=>void}>()
let task:AbortController|undefined,backY=0,returning=false,depth=0
const tracks=()=>document.getElementById('rotation-tracks')
function position():Position{
 return {focus:focus.value,panel:pane.value,category:category.value,left:tracks()?.scrollLeft??0,scroll:window.scrollY}
}
function hold(){
 const s=useLabStore(),d=desk.value
 if(!s.trial.value||!d)return
 sessions.delete(d.route.id)
 sessions.set(d.route.id,{resume:s.suspendTrial(),...position()})
 if(sessions.size>16)sessions.delete(sessions.keys().next().value!)
}
let frame=0
function scrollToPosition(p?:Partial<Position>){
 cancelAnimationFrame(frame)
 void nextTick(()=>{frame=requestAnimationFrame(()=>{
   if(!desk.value)return
   window.scrollTo(0,p?.scroll??0)
   const x=tracks()
   if(x&&p?.left!==undefined)x.scrollLeft=p.left
 })})
}
function tabUrl(route:Route,p:Position){
 const u=new URL(route.link,document.baseURI)
 if(p.panel!=='看轴')u.searchParams.set('view',String(panels.indexOf(p.panel)))
 if(p.panel!=='看轴'||p.focus!==desk.value?.preset.row.driver)u.searchParams.set('member',String(p.focus))
 if(p.category!=='motive')u.searchParams.set('item',p.category)
 return u.pathname+u.search
}
function update(push=false){
 const d=desk.value
 if(!d||!history.state?.spDesk)return
 const pos=position(),state={...history.state,spDesk:d.route.id,pos,depth}
 if(push)history.pushState(state,'',tabUrl(d.route,pos))
 else history.replaceState(state,'',tabUrl(d.route,pos))
}
export function openPanel(next:Panel,member=focus.value,kind?:Category){
 if(member<0||member>3)return
 const changed=next!==pane.value
 const track=changed&&!!desk.value&&!loading.value
 if(track)update()
 focus.value=member
 if(kind)category.value=kind
 pane.value=next
 if(track)depth++
 update(track)
 if(changed)scrollToPosition()
}
export function backPanel(){
 if(depth>0&&desk.value&&history.state?.spDesk)history.back()
 else backToTeams()
}
export async function enter(rows:DeskRow[],index:number,route=rows[index].routes[0],at?:number,reset=false,back=false){
 task?.abort()
 const c=task=new AbortController(),store=useLabStore(),departure=window.scrollY
 const incoming=new URLSearchParams(location.search)
 const before=history.state
 loadError.value='';loading.value=true
 try{
  const {preset,check,joint,history:migration}=await route.read(c.signal)
  if(c.signal.aborted)return
  const prior=desk.value
  if(!prior&&!back)backY=before?.spDesk?before.y??0:departure
  hold()
  await store.usePreset(preset,check,'trial',()=>!c.signal.aborted)
  if(c.signal.aborted)return
  if(reset)sessions.delete(route.id)
  const saved=sessions.get(route.id),original=signature()
  saved?.resume()
  const direct=!prior&&(incoming.has('lineup')||incoming.has('preset')||incoming.has('pick'))
  const restored=before?.spDesk===route.id&&!reset&&!prior?before.pos as Position:undefined
  const member=direct&&incoming.has('member')?Number(incoming.get('member')):-1
  const kind=direct?incoming.get('item'):''
  focus.value=restored?.focus??(Number.isInteger(member)&&member>=0&&member<=3?member:at??saved?.focus??preset.row.driver)
  pane.value=restored?.panel??(direct&&incoming.has('view')?panels[Number(incoming.get('view'))]:undefined)??(at!==undefined||route.compare&&route.compare!=='stock'?'装备':saved?.panel??'看轴')
  category.value=restored?.category??(kind==='book'||kind==='suit'||kind==='note'?kind:saved?.category??'motive')
  desk.value={rows,index,route,original,preset,migration,joint,score:preset.row.damage/preset.row.seconds}
  const spFilter=route.link.startsWith('?lineup=')?before?.spFilter:undefined
  depth=before?.spDesk?before.depth??0:0
  const state={spDesk:route.id,spFilter,y:backY,depth,pos:position()}
  if(!prior&&!back&&!before?.spDesk){
   // Keep the actual listing URL (including opening, profile and filters) on the previous entry.
   history.replaceState({spListing:true,spFilter},'',direct?location.pathname:location.href)
   history.pushState(state,'',tabUrl(route,state.pos))
  }else history.replaceState(state,'',tabUrl(route,state.pos))
  scrollToPosition(restored??saved??{left:0})
 }catch(e){if(!c.signal.aborted)loadError.value=e instanceof Error?e.message:String(e)}
 finally{if(task===c)loading.value=false}
}
let last:typeof desk.value
function leave(){
 returning=true;task?.abort();loading.value=false
 const s=useLabStore();hold();last=desk.value;desk.value=undefined;depth=0
 s.endTrial('teams');returning=false
 void nextTick(()=>requestAnimationFrame(()=>window.scrollTo(0,backY)))
}
export function backToTeams(){
 if(desk.value&&history.state?.spDesk)history.go(-(depth+1))
 else if(desk.value)leave()
 else useLabStore().endTrial('teams')
}
export function installDesk(){
 const s=useLabStore()
 const stop=watch(s.activePage,p=>{
  if(returning||!desk.value||['timeline','build','support','growth'].includes(p))return
  task?.abort();loading.value=false;last=desk.value;desk.value=undefined;depth=0
  history.replaceState(null,'',location.pathname)
 },{flush:'sync'})
 function pop(){
  const state=history.state
  if(desk.value&&state?.spDesk&&state.pos){
   const d=desk.value,p=state.pos as Position
   depth=state.depth??0
   if(d.route.id!==state.spDesk){
    const i=d.rows.findIndex(a=>a.routes.some(x=>x.id===state.spDesk))
    const r=d.rows[i]?.routes.find(x=>x.id===state.spDesk)
    if(r){hold();desk.value=undefined;void enter(d.rows,i,r,undefined,false,true);return}
   }
   focus.value=p.focus;category.value=p.category;pane.value=p.panel
   s.activePage.value='timeline'
   scrollToPosition(p)
  }else if(desk.value)leave()
  else if(last&&state?.spDesk===last.route.id)void enter(last.rows,last.index,last.route,undefined,false,true)
 }
 window.addEventListener('popstate',pop)
 return ()=>{stop();window.removeEventListener('popstate',pop)}
}
