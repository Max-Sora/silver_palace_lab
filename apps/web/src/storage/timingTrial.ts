import type {Versus} from './pairedTeams'
import type {RankMode} from './teamRank'
import type {Board} from './rosterBoard'

export type TimingTrial={
 version:string;opening:number;source:string;other:string;revision:string
 rows:Record<string,Record<string,[number,number,number,number]>>
}
export function compareTimes(source:TimingTrial,board:Board,opening:number,study:string,mode:RankMode,rows:Versus[]){
 if(source.version!==board.version||source.opening!==opening||source.source!==board.rules||
    source.source===source.other||!/^[a-f0-9]{64}$/.test(source.other)||
    source.revision!=='a64e64f80d2109766b675eb409372718640b80d8')throw Error('计时对照版本不匹配')
 const current=source.rows[study+'-'+mode]
 if(!current||Object.keys(current).length!==680)throw Error('计时对照分档不全')
 const totals={wins:0,losses:0,ties:0,changed:0,n:rows.length}
 const scores=new Map<string,{c:number;d:number;changed:boolean}>()
 for(const r of rows){
   const k=r.team.join('/')
   const v=current[k]
   if(!Array.isArray(v)||v.length!==4||v[0]!==r.c.damage||v[1]!==r.d.damage||scores.has(k)||
       v.some(d=>!Number.isSafeInteger(d)||d<=0))throw Error('对照与当前队伍的原始分数不符')
   const [, ,c,d]=v
   const changed=Math.sign(c-d)!==Math.sign(r.delta)
   scores.set(k,{c,d,changed})
   if(c>d)totals.wins++
   else if(c<d)totals.losses++
   else totals.ties++
   if(changed)totals.changed++
 }
 return {totals,scores}
}
