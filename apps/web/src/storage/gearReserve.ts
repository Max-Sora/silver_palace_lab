import { candidateBooks, choiceFrom, gearIssue, obeysLocks, publicOutfits, type StudyRequest, type GearChoice } from '@sp-lab/engine'
import reserve from '../data/jointReserve.json'

/** Reusable outfit classes, with no scores, roster names or axis identifiers.
 * Keep the actor's actual book budget, slots and levels. Never synthesize an
 * owned instance or substitute a same-name native book for an archived one. */
export function reserveChoices(q:StudyRequest):GearChoice[] {
  if(q.scope==='owned'||q.family==='native'||q.depth==='exact')return []
  const member=q.input.team[q.slot]
  const books=candidateBooks(q,q)
  const sets=publicOutfits(member)
  const choices:GearChoice[]=[]
  for(const item of reserve){
    const outfit=sets.find(s=>s.key===item.outfit)
    const book=books.find(b=>b.revelationId===item.book)
    if(!outfit||!book)continue
    const patch={...outfit.patch,...book}
    if(!obeysLocks(member,{...member,...patch},q))continue
    const choice=choiceFrom(patch)
    if(!gearIssue(q,choice))choices.push(choice)
  }
  return choices
}
