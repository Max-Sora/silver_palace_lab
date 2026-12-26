import {archiveBooks}from'../apps/web/src/storage/legacyEquipment'
import {ENEMY_MAP,computeTeamStats,getEquippedGear}from'@sp-lab/engine'
import type {JointProfile}from'../packages/engine/src/jointCandidates'
import {readFileSync,writeFileSync} from'node:fs'
import {join}from'node:path'
const [root,out,mode]=process.argv.slice(2)
const read=(p:string)=>JSON.parse(readFileSync(join(root,p),'utf8'))
const samples=read('basis.json'),profiles:JointProfile[]=[]
const ablation:any[]=[]
for(const [index,s]of samples.entries()){
  const {driver:slot,input}=s.p.file
  const m=input.team[slot]
  const data=read('basismatrix/'+index+'.json')
  if(data.entries.length!==5162||data.id!==s.id||data.base!==s.valid)throw Error('matrix source')
  const profile:JointProfile={actor:m.characterId,potential:m.constellation,motive:m.motiveId,byBook:{},leaders:[]}
  const legal=data.entries.filter((r:any)=>r.damage!=null)
  const top=[...new Set<string>(legal.map((t:any)=>t.patch.revelationId))]
  profile.leaders=top.slice(0,5)
  const books=mode==='native'?[...new Set<string>(data.entries.map((x:any)=>x.patch.revelationId))]:Object.keys(archiveBooks)
  for(const id of books){
    const all=data.entries.filter((r:any)=>r.patch.revelationId===id)
    const ranked=all.filter((r:any)=>r.damage!=null)
    const suits=ranked.filter((r:any)=>r.patch.suitId).map((r:any)=>r.key)
    const mixed=ranked.filter((r:any)=>!r.patch.suitId).map((r:any)=>r.key)
    let threshold:string|undefined,distance=Infinity
    for(const item of all){
      if(item.key===suits[0]||item.key===mixed[0])continue
      const team=input.team.map((b:any)=>b===m?{...m,...item.patch}:b)
      const stats=computeTeamStats(team,ENEMY_MAP.get(input.enemyId)!).members.get(slot)!.stats
      const diff=Math.min(Math.abs(stats.ampRate-.5),Math.abs(stats.critRate-.5),Math.abs(stats.ultChargeEff-1.25))
      if(diff<distance){threshold=item.key;distance=diff}
    }
    // A blocked seed is not a score. Keep representatives available for other teams.
    profile.byBook[id]={suits:suits.length?suits.slice(0,2):all.filter((x:any)=>x.patch.suitId).slice(0,1).map((x:any)=>x.key),
      mixed:mixed.length?mixed.slice(0,2):all.filter((x:any)=>!x.patch.suitId).slice(0,1).map((x:any)=>x.key),threshold}
  }
  const one=legal.find((x:any)=>x.patch.revelationId===m.revelationId)
  const book=legal.find((x:any)=>x.patch.gearIds.join(',')===(m.gearIds??getEquippedGear(m).map((p:any)=>p.id)).join(','))
  const naive=Math.max(data.base,one?.damage??0,book?.damage??0)
  const reuse=legal.find((x:any)=>x.key===one?.key||x.key===book?.key)
  ablation.push({id:s.id,slug:s.slug,index,actor:m.characterId,total:data.entries.length,valid:legal.length,verifiedTies:data.checks,
    base:data.base,single:naive,twoStep:reuse?.damage,best:legal[0].damage,book:legal[0].patch.revelationId,key:legal[0].key})
  if(!profiles.some(p=>p.actor===profile.actor&&p.potential===profile.potential&&p.motive===profile.motive))profiles.push(profile)
}
console.log('profiles',profiles.length,'characters',new Set(profiles.map(p=>p.actor)).size,'missed',ablation.filter(x=>x.single<x.best).length)
writeFileSync(out,JSON.stringify(profiles)+'\n')
writeFileSync(join(root,'ablation.json'),JSON.stringify(ablation))
