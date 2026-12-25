import {expect,it}from 'vitest'
import {ranked,combinations,legalP0,type HomeRow}from '../src/storage/teamRank'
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
