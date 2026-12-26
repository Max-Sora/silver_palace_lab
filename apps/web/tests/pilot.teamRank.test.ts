import {expect,it}from 'vitest'
import {ranked,rankedDamage,combinations,legalP0,displayPool,profileCards,type HomeRow}from '../src/storage/teamRank'
import {pairs,summarize,expected} from '../src/storage/pairedTeams'
it('joins only identical three-partner groups, preserves the winner for aura sensitivity and refuses missing advanced plans',()=>{
 const c=make('a','1501',6129),d=make('b','1001',6128)
 c.members=['1004','1501','1507','1003']
 c.g.slug='restored/latest/C01';d.g.slug='restored/latest/D21'
 c.regular=[6129,2,35,0,4,102,5100,200,6144,6160]
 d.regular=[6128,2,35,0,4,102,5100,200,6142,6160]
 d.advanced=[6100,4,38,1,4,102,5100,200,6180,6220]
 d.risk=[{},{paired:['same book',6110]}]
 const data=[d,c],r=pairs(data,'C01-D21','best','paired',100)
 expect(expected(Array.from({length:17},(_,i)=>String(i)))).toBe(680)
 expect(r).toHaveLength(1)
 expect(r[0]).toMatchObject({team:['1003','1004','1507'],delta:-60,solo:50,flipped:true,fragile:true})
 expect(summarize(r)).toEqual({n:1,wins:0,losses:1,ties:0,mid:-1})
 expect(summarize(r,true).wins).toBe(1)
 expect(summarize(pairs(data,'C01-D21','regular','paired',100)).ties).toBe(1)
 expect(pairs(data,'C01-D21','advanced','paired',100)).toEqual([])
 expect(pairs(data,'C01-D21','best','paired',0)).toEqual([])
 expect(()=>pairs([...data,d],'C01-D21','best','paired',100)).toThrow(/重复/)
 c.members[0]='1001';expect(pairs(data,'C01-D21','best','paired',100)).toEqual([])
})
const q={must:[],omit:[],driver:'',axis:'',slug:'',asc:false}
function make(id:string,leader:string,damage:number):HomeRow{
 return {id,leader,regular:[damage,2,35,0,4,100],advanced:null,block:'',team:'1001-1003-1004-1507',members:['1001','1003','1004','1507'],build:Array.from({length:4},()=>[0,'12042005',1]),stamp:'sample',enemy:'standard_boss_80',g:{slug:'restored/gear/alf-P0',label:'',opening:100,count:1,teams:1,index:''}}
}
it('filters before driver and rotation selection; uses unrounded scores',()=>{
 const a=make('a','1003',6000),b=make('b','1004',6001)
 expect(legalP0(a)).toBe(true)
 expect(ranked([a,b],q)[0][0].r.id).toBe('b')
 expect(ranked([a,b],{...q,asc:true})[0][0].r.id).toBe('b')
 expect(ranked([a,b],{...q,driver:'1003'})[0][0].r.id).toBe('a')
 expect(ranked([a,b],{...q,must:['1001','1004'],omit:['1507']})).toEqual([])
 a.advanced=[6050,5,40,0,5,101]
 expect(ranked([a,b],q)[0][0].alt).toBe(true)
 expect(ranked([a,b],{...q,axis:'regular'})[0][0].r.id).toBe('b')
 expect(ranked([a,b],{...q,axis:'advanced'})[0]).toHaveLength(1)
 expect(combinations(19,4)).toBe(3876)
})
it('excludes native defaults, signatures and changed teammates, even if stronger',()=>{
 const r=make('a','1003',6100)
 r.g.slug='native';expect(legalP0(r)).toBe(false)
 r.g.slug='restored/gear/alf-P0';r.build[1][0]=1;expect(legalP0(r)).toBe(false)
 r.build[1]=[0,'12051001',1];expect(legalP0(r)).toBe(false)
 r.build[1]=[0,'12042005',2];expect(legalP0(r)).toBe(false)
})

it('breaks true ties by swaps, steps, stable id and guards against mismatched scenarios',()=>{
 const a=make('a','1003',6000),b=make('b','1004',6000)
 a.regular[1]=3
 expect(ranked([a,b],q)[0][0].r.id).toBe('b')
 a.regular[1]=2;b.regular[2]=33
 expect(ranked([a,b],q)[0][0].r.id).toBe('b')
 b.regular[2]=35
 expect(ranked([b,a],q)[0][0].r.id).toBe('a')
 a.enemy='other'
 expect(ranked([b,a],q)[0][0].r.id).toBe('b')
 a.enemy=b.enemy;a.build.pop()
 expect(legalP0(a)).toBe(false)
})

it('reselects both driver and axis by the requested score without blending a missing value or mutating the loadout',()=>{
 const a=make('a','1003',6000),b=make('b','1004',6001)
 expect(()=>rankedDamage({r:a,alt:false},'fixed')).toThrow(/完整校验/)
 a.regular=[6000,2,35,0,4,100,1000,10,7199,7400]
 a.advanced=[6002,3,40,2,4,100,2000,10,6500,7000]
 b.regular=[6001,2,35,0,4,100,4000,10,7200,7300]
 const original=JSON.stringify([a,b])
 const pick=(mode:'stock'|'fixed'|'paired')=>ranked([a,b],{...q,mode})[0][0]
 expect(pick('stock')).toMatchObject({r:{id:'a'},alt:true})
 expect(pick('fixed')).toMatchObject({r:{id:'b'},alt:false})
 expect(pick('paired')).toMatchObject({r:{id:'a'},alt:false})
 expect(rankedDamage(pick('paired'),'paired')).toBe(7400)
 expect(ranked([a,b],{...q,mode:'paired',driver:'1004'})[0][0].r.id).toBe('b')
 expect(JSON.stringify([a,b])).toBe(original)
})

it('keeps public display order independent of engine slot order',()=>{
 const ids=['1001','1006','1009','1004','1501']
 expect(displayPool(ids)).toEqual(['1501','1001','1004','1009','1006'])
 expect(ids[0]).toBe('1001')
 const rows=['D21','K2','D01','C01'].map(t=>{const r=make(t,'1001',0);r.g.slug='restored/latest/'+t;return r})
 expect(profileCards(rows).map(t=>t.slug.split('/').at(-1))).toEqual(['','C01','D21','D01','K2'])
})
