import {expect,it}from'vitest'
import type {Board} from '../src/storage/rosterBoard'
import type {Versus} from '../src/storage/pairedTeams'
import {compareTimes,type TimingTrial}from'../src/storage/timingTrial'

// Artificial values keep this a pure matching/validation test. No ranking is imported.
const id='P0-paired'
const sample=(n:number)=>({team:[String(n)],c:{damage:9},d:{damage:8},delta:1}) as Versus
const board={version:'v',rules:'a'.repeat(64)} as Board
const data=():TimingTrial=>({
 version:board.version,opening:100,source:board.rules,other:'b'.repeat(64),revision:'a64e64f80d2109766b675eb409372718640b80d8',
 rows:{[id]:Object.fromEntries(Array.from({length:680},(_,n)=>[String(n),[9,8,9,8+(n%3)]]))}
})
const evaluate=(d:TimingTrial,...r:Versus[])=>compareTimes(d,board,100,'P0','paired',r)
it('filters the independent timing study without changing a primary winner or dropping ties',()=>{
 const rows=[sample(2),sample(3),sample(7)]
 const prev=structuredClone(rows)
 const result=evaluate(data(),...rows)
 expect(result.totals).toEqual({wins:1,losses:1,ties:1,changed:2,n:3})
 expect(result.scores.get('7')).toEqual({c:9,d:9,changed:true})
 expect(rows).toEqual(prev)
})
it('rejects stale, partial, repeated, out-of-budget or substituted timing cohorts',()=>{
 const r=sample(53)
 for(const override of [{version:'other'},{opening:0},{source:'?'},{other:board.rules},{revision:'earlier'}])
   expect(()=>evaluate({...data(),...override},r)).toThrow()
 const a=data()
 delete a.rows[id]['27']
 expect(()=>evaluate(a,r)).toThrow()
 const b=data()
 b.rows[id]['53'][1]++
 expect(()=>evaluate(b,r)).toThrow()
 expect(()=>evaluate(data(),r,r)).toThrow()
 expect(()=>compareTimes(data(),board,100,'P0','fixed',[r])).toThrow()
})
