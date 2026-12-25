import '../apps/web/src/storage/legacyEquipment'
/** Verify the recommendation index against the actual release files, independently of the UI.
 * Bundle with esbuild --bundle --platform=node and run with site/presets as argv[2].
 * --complete enforces full V5 driver coverage. Outputs validated winners on stdout. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { CHARACTER_MAP, GEAR_MAP, MOTIVE_MAP, REVELATION_MAP } from '../packages/engine/src/index'

const dir = process.argv[2]
const board = JSON.parse(readFileSync(join(dir, 'home.json'), 'utf8'))
const pool = new Set<string>(board.pool)
assert(pool.size >= 4)
const sha = (x: Buffer|string) => createHash('sha256').update(x).digest('hex')
function read(folder: string, key: string, binary=true) {
  assert.match(key,/^[a-f0-9]{64}$/)
  const bytes = readFileSync(join(dir,folder,key+(binary?'.bin':'.json')))
  assert.equal(sha(bytes),key)
  return JSON.parse((binary?gunzipSync(bytes):bytes).toString('utf8'))
}
const opening = process.argv.includes('--zero') ? 0 : 100
const pack = read('recommend', board.recommend[opening])
assert.equal(pack.version,board.version)
const compact = new Map<string, any>()
const selected = board.groups.filter((g:any)=>g.opening===opening && /^restored\/gear\/.+-P0$/.test(g.slug))
const keys = new Set(selected.map((g:any)=>g.index))
for(const [key,row,build,stamp,enemy] of pack.rows) if(keys.has(key)) {
  assert(!compact.has(row[0]))
  compact.set(row[0],{key,row,build,stamp,enemy})
}
const seen = new Set<string>(), versions = new Map<string,any[]>()
let checks=0
for (const g of selected) {
  const index=read('roster',g.index,false)
  assert.equal(index.version,board.version)
  assert.equal(index.rules,board.rules)
  assert.equal(index.rows.length,g.count)
  const blocks = new Map<string,any>()
  for(const row of index.rows) {
    const [id,ids,driver,regular,advanced,block]=row
    const item=compact.get(id)
    assert(item && item.key===g.index && item.enemy==='standard_boss_80')
    assert.deepEqual(item.row,row)
    compact.delete(id)
    if(!blocks.has(block)) {
      const b=read('roster',block)
      assert.equal(b.rule,board.version)
      blocks.set(block,new Map(b.rows.map((x:any)=>[x.id,x])))
    }
    const job=blocks.get(block).get(id)
    assert(job.budget===64 && job.calls===128)
    const squad:string[]=ids.match(/.{4}/g)
    assert(new Set(squad).size===4 && squad.length===4 && squad.every(m=>pool.has(m)))
    const lead=squad[driver], team=[...squad].sort().join('-')
    assert(lead && !seen.has(team+'/'+lead))
    seen.add(team+'/'+lead)
    assert.equal(job.plans.length,advanced?2:1)
    const options=versions.get(team)??[]
    for(const [i,plan] of job.plans.entries()) {
      const stats=i?advanced:regular, r=plan.row, b=plan.file.input, cfg=b.rotationSettings
      assert.equal(r.route,i?'advanced':'regular')
      assert(r.driver===driver && r.opening===opening && r.seconds===60 && b.totalSeconds===60 && b.enemyId===item.enemy && r.enemyId===item.enemy)
      assert.deepEqual(stats.slice(0,6),[r.damage,r.switches,r.steps,plan.overlap,plan.ultimates,r.dps])
      assert(cfg.mode==='single' && cfg.executionClock && cfg.battleWindowTicks===600)
      assert.deepEqual(b.team,job.plans[0].file.input.team)
      assert.equal(b.team.length,4)
      const gear=b.team.map((m:any,j:number)=>{
        const ch=CHARACTER_MAP.get(m.characterId)!, start=cfg.startResources[m.characterId]
        assert(ch && ch.id===squad[j] && start.reactor===0 && start.ultimate===(opening?ch.ultMax:0))
        assert.equal(m.constellation,0)
        const motive=MOTIVE_MAP.get(m.motiveId)!,book=REVELATION_MAP.get(m.revelationId)!
        assert(motive && motive.rarity<=4 && m.motiveRefinement===1 && book && book.rarity===5)
        assert.deepEqual(item.build[j],[0,m.motiveId,1])
        assert(Array.isArray(m.catalystIds) && m.revelationStudyLevels.length===3 && m.revelationResearch.length===4)
        const pieces=m.gearIds.map((k:string)=>GEAR_MAP.get(k)!)
        assert(pieces.length===4 && new Set(pieces.map((p:any)=>p.slot)).size===4)
        return {character:ch.name,energy:start.ultimate,motive:motive.name,gear:pieces.map((p:any)=>p.name),book:book.name,
          study:m.revelationStudyLevels,notes:m.revelationResearch,catalysts:m.catalystIds}
      })
      options.push({team,id,lead,route:r.route,source:g.slug,damage:r.damage,dps:r.damage/60,swaps:r.switches,steps:r.steps,gear,stamp:item.stamp})
      checks++
    }
    versions.set(team,options)
  }
}
assert(!compact.size)
const compare=(a:any,b:any)=>b.damage-a.damage || a.swaps-b.swaps || a.steps-b.steps || a.id.localeCompare(b.id)
const winners=[...versions.values()].map(v=>v.sort(compare)[0]).sort(compare)
const n=pool.size, total=n*(n-1)*(n-2)*(n-3)/24
if(process.argv.includes('--complete')){
  assert.equal(winners.length,total)
  assert.equal(seen.size,4*total)
}
console.log(JSON.stringify({rules:board.rules,opening,pool:n,total,teams:winners.length,drivers:seen.size,checks,top:winners.slice(0,10).map(w=>({
  ...w,other:versions.get(w.team)!.slice(1).map(({id,route,lead,dps,swaps,steps})=>({id,route,lead,dps,swaps,steps}))
}))}))
