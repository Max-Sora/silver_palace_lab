import { afterEach, expect, test, vi } from 'vitest'
import { CHARACTER_MAP, ACTIONS_BY_CHAR, fixedWindow } from '@sp-lab/engine'
import { inspectPlan, keyMaterial } from '../src/storage/teamReview'
import {
  type Catalog, type Preset, clearQuery, initialQuery, matchesPreset, slicePage, shaText,
  validateCatalog, linkedHistory, getOriginal, verifyPreset, publicFactoryCatalog, readCatalogJson,
} from '../src/storage/presetCatalog'
import { decodeShareCode, encodeShareCode } from '../src/storage/shareCode'
import { example, config } from './pilot.fixture'

const rules = 'version-a'
async function sample() {
  const input = example()
  const driver = 3
  const resources = Object.fromEntries(input.team.map(m => [m.characterId!,
    { ultimate: CHARACTER_MAP.get(m.characterId!)!.ultMax, reactor: 0 }]))
  input.steps = input.team.map((m,slot) => ({ id: 's' + slot, startTick: 0, slot, timeBasis: 'display',
    actionId: ACTIONS_BY_CHAR.get(m.characterId!)!.find(a => a.skillType === 'Ultimate')!.id }))
  input.rotationSettings = fixedWindow(100,resources)
  const key = await shaText(new TextEncoder().encode(keyMaterial(rules,driver,input)))
  const {row,summary} = inspectPlan(input,{driver,source:'原生示例',method:'例',plans:1,opening:100,route:'regular'},key)
  const p: Preset = { id:'a',group:'a',ref:'r',form:'regular',kind:'fixed',title:'测试',note:'',row }
  const c: Catalog = { schema:1,rules,entries:[p],groups:[{ id:'a',label:'例',section:'原生示例',query:'' }] }
  return { c,p,file:{ key,input,rules,driver,summary } }
}
afterEach(() => vi.unstubAllGlobals())
test('unique entries may reference identical inputs, duplicate ids and stale rules cannot', async () => {
  const {c,p} = await sample()
  expect(validateCatalog({...c,entries:[p,{...p,id:'b'}]},rules)).toBeTruthy()
  expect(() => validateCatalog({...c,entries:[p,p]},rules)).toThrow()
  expect(() => validateCatalog(c,'changed')).toThrow(/失效/)
  expect(publicFactoryCatalog(c,rules)).toBe(c)
  expect(() => publicFactoryCatalog({...c,entries:[{...p,archive:'a'.repeat(64)}]},rules)).toThrow(/原生示例/)
  expect(() => publicFactoryCatalog({...c,entries:[{...p,row:{...p.row,source:'个人'}}]},rules)).toThrow()
})
test('history uses the published references in the selected group only and deduplicates original files', async () => {
  const {p} = await sample()
  const source = 'ab'.repeat(32)
  const published = {...p, archive:source}
  const entries = [p, {...p,archive:'../private'}, {...p,group:'b',archive:'f'.repeat(64)},
    published,{...published,id:'second',title:'alternate'}]
  const rows = linkedHistory(entries,'a')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({raw:source,linked:p.id,title:p.title,dps:[],steps:[],members:p.row.members})
  expect(linkedHistory(entries,'missing')).toEqual([])
})
test('filters apply before pagination, all durations includes fractional windows', async () => {
  const {p} = await sample()
  const short = {...p,row:{...p.row,seconds:27.5}}
  expect(matchesPreset(short,initialQuery())).toBe(false)
  expect(matchesPreset(short,{...clearQuery(),seconds:'27.5',driver:p.row.members[3].id})).toBe(true)
  expect(matchesPreset(short,{...clearQuery(),opening:'0'})).toBe(false)
  expect(slicePage([1,2,3,4,5],3,2)).toEqual({pages:3,current:3,rows:[5],count:5})
  expect(slicePage([],7).current).toBe(1)
})
test('key checked on actual input and SP1 carries the selected driver', async () => {
  const {p,file} = await sample()
  const checked = await verifyPreset(file,p,rules)
  const presetDriver = file.input.team[3].characterId!
  const code = await encodeShareCode({...checked.input,presetDriver,title:'例',description:''},'')
  const parsed = await decodeShareCode(code,config)
  expect(parsed).toMatchObject({...file.input,presetDriver})
  file.input.steps[0].startTick++
  await expect(verifyPreset(file,p,rules)).rejects.toThrow()
  await expect(verifyPreset(file,p,'wrong')).rejects.toThrow()
})
test('preserves millisecond ordering, rejects missing or HTML fallback responses', async () => {
  vi.stubGlobal('document',{baseURI:'https://localhost/preview/'})
  const old = {actions:[[131,'x',300],[131,'y',70],[799,'z',0]]}
  const body = JSON.stringify(old)
  const sha = await shaText(new TextEncoder().encode(body))
  vi.stubGlobal('fetch',vi.fn()
    .mockResolvedValueOnce(Response.json(old))
    .mockResolvedValueOnce(new Response('<html>',{headers:{'Content-Type':'text/html'}}))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response(null,{status:404})))
  const signal = new AbortController().signal
  expect(await getOriginal(sha,signal)).toEqual(old)
  await expect(readCatalogJson('index.json')).rejects.toThrow(/JSON/)
  await expect(getOriginal(sha,signal)).rejects.toThrow(/校验/)
  await expect(readCatalogJson('missing.json')).rejects.toThrow(/404/)
})
