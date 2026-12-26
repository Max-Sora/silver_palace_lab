import { expect, test } from 'vitest'
import { emptyChoice, nextChoice, parseRow, rankTeams, divisionAdvanced, divisionScore, type CompactRow } from '../src/storage/rosterBoard'
const base: CompactRow = ['a'.repeat(64),'1001100310041005',0,[100,1,7,0,3,2],[110,2,9,1,3,2],'b'.repeat(64)]
test('per-team choice compares damage, even when DPS rounds to the same value', () => {
  const a=parseRow(base)
  const b=parseRow([...base.slice(0,2),1,[101,1,8,1,2,2],null,base[5]] as CompactRow)
  const q=emptyChoice()
  expect(rankTeams([a,b],q,false)).toEqual([b])
  expect(rankTeams([a,b],q,true)).toEqual([a])
  expect(rankTeams([a,b],{...q,driver:b.leader},true)).toEqual([b])
  expect(rankTeams([a,b],{...q,omit:['1003']},false)).toHaveLength(0)
  expect(rankTeams([a,b],{...q,must:['1006']},true)).toHaveLength(0)
})
test('required, excluded and unrestricted are reversible, locking a driver clears an exclusion',()=>{
  const q=emptyChoice()
  const must=nextChoice(q,'1004',false)
  const no=nextChoice(must,'1004',false)
  expect(must.must).toEqual(['1004'])
  expect(no.omit).toEqual(['1004'])
  expect(nextChoice(no,'1004',false)).toEqual(q)
  expect(nextChoice(no,'1004',true)).toEqual({...q,driver:'1004'})
})
test('a repeated detective, inverted damage, unknown hero or invalid block never enters the board',()=>{
  for(const slots of ['1001100210041005','1003100310041005','1001100300001005']){
    expect(()=>parseRow([base[0],slots,0,base[3],null,base[5]])).toThrow()
  }
  expect(()=>parseRow([base[0],base[1],0,base[4]!,base[3],base[5]])).toThrow()
  expect(()=>parseRow([...base.slice(0,-1),'not-a-hash'] as CompactRow)).toThrow()
})

test('the native division picks the best driver and route using the selected equipment score',()=>{
  const [id,slots,,,,block]=base
  const a=parseRow([id,slots,0,[100,2,9,0,2,2,55,10,135,150],[110,3,11,1,2,2,56,12,121,145],block])
  const b=parseRow(['e'.repeat(64),slots,1,[115,1,7,0,1,2,80,9,120,145],null,block])
  const q=emptyChoice()
  expect(divisionAdvanced(a,'all','stock')).toBe(true)
  expect(divisionAdvanced(a,'all','fixed')).toBe(false)
  expect(divisionAdvanced(a,'advanced','paired')).toBe(true)
  expect(rankTeams([a,b],q,true,false,'stock')).toEqual([b])
  for(const ascending of [true,false]){
    expect(rankTeams([a,b],q,true,ascending,'fixed')).toEqual([a])
    expect(rankTeams([a,b],q,true,ascending,'paired')).toEqual([a])
    expect(rankTeams([a,b],q,true,ascending,'paired',true)).toEqual([a])
    expect(rankTeams([a,b],{...q,driver:b.leader},true,ascending,'paired')).toEqual([b])
  }
  expect(divisionScore(a.regular,'paired')).toBe(150)
  expect(()=>divisionScore(base[3],'fixed')).toThrow(/完整联合/)
})
