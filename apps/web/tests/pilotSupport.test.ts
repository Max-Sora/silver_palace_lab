import {it,expect} from 'vitest'
import {supportObservation}from '../src/storage/supportGear'
import {comparison,type Observation} from '../src/storage/support'
function sample(key:string,team:number,leader='X'):Observation{
 return {team,own:0,r:{team:key,id:key,members:[...key],leader,regular:[team,0,0,0,0,team],advanced:null,block:''}}
}
it('selects the carry damage of the same equipment and rotation mode',()=>{
 const row=sample('XYZA',99).r
 expect(supportObservation(row,false,'paired')).toBeUndefined()
 row.regular=[6000,2,50,0,3,100,1200,450,9000,12000,2900,3100]
 expect(supportObservation(row,false,'paired')).toMatchObject({team:200,own:3100/60})
 expect(supportObservation(row,false,'stock')).toMatchObject({team:100,own:20})
 expect(supportObservation(row,false,'fixed')).toMatchObject({team:150,own:2900/60})
 expect(supportObservation(row,true,'paired')).toBeUndefined()
})
it('matches shared trios before comparing supports',()=>{
 const xs=[sample('XYZA',100),sample('XYZB',110),sample('XYZC',130),sample('XWVA',140),sample('XWVB',120),sample('XYZC',130),sample('XYZA',400,'Y')]
 const t=comparison(xs,'X','A','B')
 expect([t.diff,t.wins,t.losses,t.pairs.length]).toEqual([5,1,1,2])
 expect(t.list.find(x=>x.id==='C')?.n).toBe(1)
 expect(t.list.find(x=>x.id==='A')?.absolute).toBe(0)
 expect(t.list[0].own).toBe(null)
 expect(comparison(xs.slice(0,1),'X').list).toEqual([])
 expect(comparison(xs,'X','C','W').pairs).toEqual([])
 expect(comparison([sample('XYZB',0),sample('XYZC',0)],'X','B','C')).toMatchObject({ratio:null,ties:1})
})
