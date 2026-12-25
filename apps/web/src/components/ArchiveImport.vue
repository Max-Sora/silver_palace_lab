<script setup lang="ts">
import {computed,ref,onBeforeUnmount} from 'vue'
import {CHARACTER_MAP,type OwnedCharacterItem} from '@sp-lab/engine'
import {usePlayerBoxStore} from '../composables/usePlayerBoxStore'
const ids:Record<string,string>={detective:'1001',firtho:'1003',alf:'1004',grimm:'1005',lorin:'1006',argos:'1007',bentham:'1008','captain-kaboom':'1009',skink:'1010',cordelia:'1011',susan:'1013',feys:'1014',gucia:'1016',cinderella:'1501',gratia:'1502',rex:'1503','cynthia-ii':'1505',morgane:'1507',tinsley:'1509'}
const store=usePlayerBoxStore()
const options=computed(()=>Object.values(ids).map(id=>id==='1001'&&store.hiddenDetectiveId.value===id?'1002':id))
const items=ref<OwnedCharacterItem[]>([]),status=ref(''),busy=ref(false),raw=ref(''),key=ref(''),index=ref(0)
const profiles=ref<{title:string;data:{owned:string[];items?:Record<string,{id?:number;level?:number;psyche?:number;skills?:number[]}>}}[]>([])
function suggest(id:string,level?:number,p?:number,skill?:number){
 const old=store.activeBox.value.characters.find(x=>x.characterId===id)
 const row={characterId:id,level:level??old?.level??80,constellation:p??old?.constellation??0,skillLevel:skill??old?.skillLevel??10}
 if(!items.value.some(m=>m.characterId===id))items.value.push(row)
}
function stage(){
 items.value=[];status.value=''
 const data=profiles.value[index.value]?.data
 if(!Array.isArray(data?.owned))return
 for(const k of data.owned){
  const id=Object.hasOwn(ids,k)?ids[k]:''
  const b=data.items?.[k]
  if(!id||!options.value.includes(id)||b?.id&&String(b.id)!==id)continue
  const levels=b?.skills
  suggest(id,b?.level,b?.psyche,Array.isArray(levels)&&levels.length===4&&new Set(levels).size===1?levels[0]:undefined)
 }
 status.value='可核对 '+items.value.length+' / '+data.owned.length+' 人。异级技能无法折为单级，请手工确认。'
}
function parse(text:string){
 try{
  const x=JSON.parse(text)
  profiles.value=Array.isArray(x?.list)?x.list:[{title:'旧档',data:x.data??x}]
  index.value=Number.isInteger(x.active)&&profiles.value[x.active]?x.active:0
  stage()
  if(!profiles.value[index.value]?.data?.owned)throw Error('不支持的 V5 档案')
 }catch(e){items.value=[];profiles.value=[];status.value=String(e)}
}
function local(){try{parse(localStorage.getItem('sp41:profiles')??'null')}catch(e){status.value=String(e)}}
type Ocr={recognize:(img:File)=>Promise<{data:{text:string}}> ;terminate:()=>Promise<unknown>}
type Api={createWorker:(l:string,n:number,o:object)=>Promise<Ocr>}
let worker:Ocr|undefined,run=0
function cancel(){run++;busy.value=false;void worker?.terminate();worker=undefined}
onBeforeUnmount(cancel)
async function scan(list:File[]){
 if(busy.value||!list.length)return
 const seq=++run
 busy.value=true;status.value='正在准备本地识别…';raw.value=''
 try{
  const dir=new URL('./ocr/',document.baseURI).href
  const w=window as Window&{Tesseract?:Api}
  if(!w.Tesseract)await new Promise<void>((ok,no)=>{
   const s=document.createElement('script');s.src=dir+'tesseract.min.js';s.onload=()=>ok();s.onerror=()=>no(Error('识别组件读取失败'));document.head.append(s)
  })
  if(run!==seq)return
  const task=await w.Tesseract!.createWorker('chi_sim',1,{workerPath:dir+'worker.min.js',corePath:dir+'tesseract-core-lstm.wasm.js',langPath:dir.slice(0,-1),workerBlobURL:false})
  if(run!==seq){void task.terminate();return}
  worker=task
  for(const [i,file] of list.entries()){
   if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>16*1024*1024)throw Error('请使用小于 16 MB 的 PNG、JPEG 或 WebP')
   status.value='本地识别 '+(i+1)+' / '+list.length
   const {data}=await task.recognize(file)
   if(seq!==run)return
   raw.value+=data.text+'\n'
   const text=data.text.replace(/\s+/g,'')
   const found=options.value.filter(id=>text.includes(CHARACTER_MAP.get(id)!.name))
   for(const id of found){
    const solo=found.length===1
    suggest(id,solo?Number(text.match(/(?:Lv\.?|等级)(\d{1,2})(?!\d)/i)?.[1])||undefined:undefined,solo&&/P[0-6](?!\d)/.test(text)?Number(text.match(/P([0-6])/ )?.[1]):undefined)
   }
  }
  status.value='识别结束，请核对下方结果。没识别到姓名可手选。'
 }catch(e){if(seq===run)status.value='识别未完成 · '+String(e)}
 finally{if(seq===run)cancel()}
}
const files=(ev:Event)=>Array.from((ev.target as HTMLInputElement).files??[])
async function importFile(ev:Event){
 const a=files(ev)
 if(a.length===1&&a[0].name.endsWith('.json'))parse(await a[0].text())
 else await scan(a)
}
async function save(){
 const b=store.activeBox.value
 if(!items.value.length||new Set(items.value.map(m=>m.characterId)).size!==items.value.length||items.value.some(m=>!options.value.includes(m.characterId)||![m.level,m.constellation,m.skillLevel].every(Number.isInteger)||m.level<1||m.level>(b.maxCharacterLevel??80)||m.constellation<0||m.constellation>6||m.skillLevel<1||m.skillLevel>20)){status.value='请核对等级、潜能、技能和重复项';return}
 const next=new Map(b.characters.map(m=>[m.characterId,m]))
 for(const m of items.value)next.set(m.characterId,{...m})
 const old=b.characters;b.characters=[...next.values()]
 try{await store.persistActiveBox();items.value=[];status.value='已合并到当前仓库'}
 catch(e){b.characters=old;status.value=String(e)}
}
</script>
<template>
<details class="ingest" @dragover.prevent @drop.prevent="scan(Array.from($event.dataTransfer?.files??[]))" @paste="scan(Array.from($event.clipboardData?.files??[]))">
 <summary>从 V5 角色档案或截图导入</summary>
 <p>本地处理。选择 V5 JSON，或拖入、粘贴截图。仅合并持有、等级、潜能与统一技能等级，不覆盖装备。缺项沿用已有练度，新角色预填 80 级、P0、技能 10。</p>
 <div><input type="file" accept=".json,image/png,image/jpeg,image/webp" multiple @change="importFile">
 <button class="btn btn-sm" @click="local">读取本机 V5 档案</button>
 <select v-if="profiles.length" v-model="index" @change="stage"><option v-for="(p,i) in profiles" :value="i">{{p.title}}</option></select>
 <button v-if="busy" @click="cancel">停止识别</button></div>
 <p role="status">{{status}}</p>
 <details v-if="raw"><summary>识别原文</summary><pre>{{raw}}</pre></details>
 <div v-for="(m,i) in items" :key="m.characterId">
  <b>{{CHARACTER_MAP.get(m.characterId)?.name}}</b>
  <label>等级 <input type="number" v-model.number="m.level"></label>
  <label>潜能 <input type="number" v-model.number="m.constellation"></label>
  <label>技能 <input type="number" v-model.number="m.skillLevel"></label>
  <button class="btn btn-sm" @click="items.splice(i,1)">移除</button>
 </div>
 <div><select v-model="key"><option value="">补选角色</option><option v-for="id in options" :value="id">{{CHARACTER_MAP.get(id)?.name}}</option></select>
 <button class="btn btn-sm" :disabled="!key" @click="suggest(key)">添加</button>
 <button class="btn btn-primary" :disabled="busy||!items.length" @click="save">确认合并练度</button></div>
</details>
</template>
<style scoped>
.ingest{padding:10px 0;font-size:13px}.ingest div{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
input{max-width:100%}input[type=number]{width:54px}pre{white-space:pre-wrap;max-height:200px;overflow:auto}
</style>
