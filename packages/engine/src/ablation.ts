/** Synchronous diagnostic replay only. This scope cannot be serialized with a saved build. */
interface Removal { slot:number; effect?:string }
let removal:Removal|undefined
export function withoutOutgoing<T>(slot:number,effect:string|undefined,replay:()=>T):T{
 const prior=removal
 removal={slot,effect}
 try{return replay()}finally{removal=prior}
}
export function excluded(source:number,id:string){
 return removal?.slot===source && (!removal.effect||removal.effect===id)
}
