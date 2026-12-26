/** Compare a frozen, bounded candidate set with a fresh exact outfit×book matrix.
 * Never write to the optimiser or feed a holdout score back as a public rank.
 */
import {readFileSync,writeFileSync}from'node:fs'
import {join}from'node:path'
import assert from'node:assert/strict'
import profiles from'../apps/web/src/data/jointProfiles.json'
import {archiveBooks}from'../apps/web/src/storage/legacyEquipment'
import {createDefaultFormulaConfig,reviewRotation,gearIssue,withGear,getEquippedGear,studyMember,choiceFrom,type JointProfile}from'@sp-lab/engine'
const root=process.argv[2]
const read=(p:string)=>JSON.parse(readFileSync(join(root,p),'utf8'))
const basis=read('basis.json'),config=createDefaultFormulaConfig(),rows=[]
assert.equal(Object.keys(archiveBooks).length,29)
for(const [i,r]of basis.entries()){
 const data=read('basismatrix/'+i+'.json')
 const {driver:slot,input}=r.p.file,m=input.team[slot]
 const req={slot,driverSlot:slot,config,input,scope:'theory' as const,family:'archive' as const,profiles:profiles as JointProfile[],ceiling:4}
 const result=studyMember(req)
 const p=result.cross, c=JSON.parse(JSON.stringify(choiceFrom(p.patch)))
 assert.equal(gearIssue(req,c),undefined)
 const checked=reviewRotation({...input,team:withGear(input.team,slot,c)},config)
 assert.equal(checked.summary?.totalDamage,p.score?.damage)
 const valid=data.entries.filter((x:any)=>x.damage!=null)
 assert.equal(data.entries.length,5162)
 assert.equal(data.base,r.valid)
 const best=valid[0]
 const fixed=valid.find((x:any)=>x.patch.revelationId===m.revelationId)
 const dress=getEquippedGear(m).map(g=>g.id)
 const one=valid.find((x:any)=>x.patch.gearIds.join(',')===dress.join(','))
 const baseline=data.base,single=Math.max(baseline,fixed?.damage??0,one?.damage??0)
 const fast=p.score!.damage
 assert(best.damage>=fast&&fast>=baseline)
 rows.push({id:r.id,opening:r.opening,slug:r.slug,slot,actor:m.characterId,route:r.route,baseline,single,valid:valid.length,attempted:data.entries.length,
   verifiedAlternatives:data.checks,fast,exact:best.damage,loss:best.damage-fast,gap:100*(best.damage-fast)/best.damage,missedRise:best.damage>baseline&&fast<=baseline,
   lead:best.patch.revelationId,keys:best.patch.gearIds,hit:p.patch.revelationId,fastGear:p.patch.gearIds,calcs:result.tested,
   motivesAndNotes:result.winner.score!.damage,chosen:result.winner.patch})
}
writeFileSync(join(root,'holdout.json'),JSON.stringify(rows))
console.log(rows.length,'cases',rows.filter(r=>!r.loss).length,'same',rows.filter(r=>r.missedRise).length,'missed direction',Math.max(...rows.map(r=>r.gap)))
