import {ref,shallowRef,watch,nextTick} from 'vue'
import {useLabStore} from './useLabStore'
import {getPreset,type Preset,type PresetCheck} from '../storage/presetCatalog'
export type Route={id:string;label:string;dps:number;link:string;read:(signal:AbortSignal)=>Promise<{preset:Preset;check:PresetCheck}>}
export type DeskRow={anchor:string;routes:Route[]}
export const presetRoute=(p:Preset):Route=>({id:p.id,label:p.variant||p.row.method,dps:p.row.dps,link:'?preset='+encodeURIComponent(p.id),
 read:async signal=>({preset:p,check:await getPreset(p,signal)})})
export const desk=shallowRef<{rows:DeskRow[];index:number;route:Route;original:string;score:number}>()
export const focus=ref(0),pane=ref<'装备'|'换装'|'养成'|'贡献'|'动作'>('装备'),loadError=ref(''),loading=ref(false)
const sessions=new Map<string,{resume:()=>void;focus:number;panel:typeof pane.value;left:number}>()
let task:AbortController|undefined,backY=0,returning=false
export const signature=()=>JSON.stringify(useLabStore().fixedInput.value)
function hold(){
 const s=useLabStore(),d=desk.value
 if(!s.trial.value||!d)return
 sessions.set(d.route.id,{resume:s.suspendTrial(),focus:focus.value,panel:pane.value,left:document.getElementById('rotation-tracks')?.scrollLeft??0})
}
export async function enter(rows:DeskRow[],index:number,route=rows[index].routes[0],at?:number,reset=false,back=false){
 task?.abort()
 const c=task=new AbortController()
 const store=useLabStore()
 const departure=window.scrollY
 loadError.value='';loading.value=true
 try{
  const {preset,check}=await route.read(c.signal)
  if(c.signal.aborted)return
  const prior=desk.value
  if(!prior&&!back)backY=history.state?.spDesk?history.state.y??0:departure
  hold()
  await store.usePreset(preset,check,'trial',()=>!c.signal.aborted)
  if(c.signal.aborted)return
  if(reset)sessions.delete(route.id)
  const saved=sessions.get(route.id)
  const original=signature()
  saved?.resume()
  focus.value=at??saved?.focus??preset.row.driver
  pane.value=at!==undefined?'装备':saved?.panel??'装备'
  desk.value={rows,index,route,original,score:prior?.rows[prior.index].anchor===rows[index].anchor?prior.score:preset.row.damage/preset.row.seconds}
  const spFilter=route.link.startsWith('?lineup=')?history.state?.spFilter:undefined
  const state={spDesk:route.id,spFilter,y:backY}
  if(!prior&&!back&&!history.state?.spDesk){
   history.replaceState({spListing:true,spFilter},'',location.pathname)
   history.pushState(state,'',route.link)
  }else history.replaceState(state,'',route.link)
  await nextTick()
  if(!prior)window.scrollTo(0,0)
  const el=document.getElementById('rotation-tracks')
  if(el)el.scrollLeft=saved?.left??0
 }catch(e){if(!c.signal.aborted)loadError.value=String(e)}
 finally{if(task===c)loading.value=false}
}
let last:typeof desk.value
function leave(){
 returning=true;task?.abort();loading.value=false
 const s=useLabStore();hold();last=desk.value;desk.value=undefined
 s.endTrial('teams');returning=false
 nextTick(()=>requestAnimationFrame(()=>window.scrollTo(0,backY)))
}
export function backToTeams(){
 if(desk.value&&history.state?.spDesk)history.back()
 else if(desk.value)leave()
 else useLabStore().endTrial('teams')
}
export function installDesk(){
 const s=useLabStore()
 const stop=watch(s.activePage,p=>{
  if(returning||!desk.value||['timeline','build','support','growth'].includes(p))return
  task?.abort();loading.value=false;last=desk.value;desk.value=undefined
  history.replaceState(null,'',location.pathname)
 },{flush:'sync'})
 function pop(){
  if(desk.value)leave()
  else if(last&&history.state?.spDesk===last.route.id)void enter(last.rows,last.index,last.route,undefined,false,true)
 }
 window.addEventListener('popstate',pop)
 return ()=>{stop();window.removeEventListener('popstate',pop)}
}
