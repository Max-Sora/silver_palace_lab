/** Synchronous diagnostic replay only. This scope cannot be serialized with a saved build. */
interface Removal { slot:number; effect?:string }
let removal:Removal|undefined
export function withoutOutgoing<T>(slot:number,effect:string|undefined,replay:()=>T):T{
 const prior=removal
 removal={slot,effect}
 try{return replay()}finally{removal=prior}
}
// Removing a personal resource or the shared resonance gauge is a separate
// dependency probe. It must never be added into outgoing buff contribution.
export function dependency(source:number,id:'personal-reactor'|'resonance-input'){
 return removal?.slot===source && removal.effect===id
}
export function excluded(source:number,id:string){
 return removal?.slot===source && (!removal.effect||removal.effect===id)
}
