/** Recheck an already converted directory against the current publication rules, with live full replay per entry. */
import {readFileSync}from'node:fs'
import {join}from'node:path'
import assert from'node:assert/strict'
import {canonical,keyMaterial,inspectPlan,type TeamFile}from'../apps/web/src/storage/teamReview'
import {read,hash,atomic}from'./joint-io'
const [root,release]=process.argv.slice(2)
const binding=read(join(root,'versioning/basis-change.json'))
assert.equal(binding.publish,release)
const source=join(root,'receipts',binding.rules),target=join(root,'receipts',release)
const original=join(root,'release',binding.rules,'presets'),final=join(root,'release',release,'presets')
const catalog=read(join(source,'directory.json'))
assert.equal(catalog.rules,binding.rules)
const entries=[],seen=new Map<string,string>(),archives=new Set<string>()
for(const e of catalog.entries){
  const {driver,opening,plans,source,route,method,key}=e.row
  const f=read(join(original,'team',key+'.json'))as TeamFile
  assert.equal(f.rules,binding.rules)
  assert.equal(f.input.enemyId,binding.benchmark.id)
  assert.equal(f.key,key)
  assert.equal(f.driver,driver)
  assert.equal(hash(keyMaterial(binding.rules,driver,f.input)),key)
  const nextKey=hash(keyMaterial(release,driver,f.input))
  const check=inspectPlan(f.input,{driver,opening,plans,source,route,method},nextKey)
  assert.equal(canonical(check.row),canonical({...e.row,key:nextKey}))
  assert.equal(canonical(check.summary),canonical(f.summary))
  if(!seen.has(key)){
   const record={...f,rules:release,key:nextKey,summary:check.summary}
   atomic(join(final,'team',nextKey+'.json'),JSON.stringify(record))
   seen.set(key,nextKey)
  }
  entries.push({...e,row:check.row})
  if(e.archive&&!archives.has(e.archive)){
    const bytes=readFileSync(join(original,'original',e.archive+'.json'))
    assert.equal(hash(bytes),e.archive)
    atomic(join(final,'original',e.archive+'.json'),bytes)
    archives.add(e.archive)
  }
  if(entries.length%500===0)console.log('Replayed',entries.length,'/',catalog.entries.length)
}
assert.equal(entries.length,3058)
atomic(join(target,'reference-ids.json'),readFileSync(join(source,'reference-ids.json')))
atomic(join(target,'key-changes.json'),JSON.stringify(Object.fromEntries(seen)))
atomic(join(target,'directory.json'),JSON.stringify({...catalog,rules:release,entries,board:{...catalog.board,rules:release}}))
console.log('verified',entries.length,seen.size,archives.size,release)
