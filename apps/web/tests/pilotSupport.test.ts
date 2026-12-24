import {it,expect} from 'vitest'
import {comparison,type Observation} from '../src/storage/support'
function sample(key:string,team:number,leader='X'):Observation{
 return {team,own:0,r:{team:key,id:key,members:[...key],leader,regular:[team,0,0,0,0,team],advanced:null,block:''}}
}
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
