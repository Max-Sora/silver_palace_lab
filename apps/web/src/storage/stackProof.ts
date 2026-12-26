import {
  REVELATION_MAP, computeTeamStats, ENEMY_MAP, reviewRotation,
  type FormulaConfig, type ReviewInput
} from '@sp-lab/engine'

/** A sensitivity probe only. Keep the strongest duplicate aura while retaining
 * the exact stats and research of every other equipped copy. Never save aliases. */
export function singleAura(input:ReviewInput, config:FormulaConfig) {
  const groups = new Map<number, number[]>()
  for (const m of input.team) {
    const def = REVELATION_MAP.get(m.revelationId ?? '')
    if (!(def && (def.affixId === 9151 || def.affixId === 9112))) continue
    const slots = groups.get(def.affixId) ?? []
    slots.push(m.slot)
    groups.set(def.affixId,slots)
  }
  const duplicates = [...groups].filter(([,slots])=>slots.length>1)
  if (!duplicates.length) return
  const {members}=computeTeamStats(input.team,ENEMY_MAP.get(input.enemyId)!)
  const strength=(slot:number)=>members.get(slot)?.stats.atk ?? 0
  const muted = new Set<number>()
  const effects=duplicates.map(([id,slots])=>{
    if(id===9151)slots.sort((a,b)=>strength(b)-strength(a))
    slots.slice(1).forEach(s=>muted.add(s))
    const keep=slots[0]
    return {id,name:REVELATION_MAP.get(input.team[keep].revelationId!)!.name,slots,keep}
  })
  const aliases:string[]=[]
  try {
    const team=input.team.map(m=>{
      if(!muted.has(m.slot))return m
      const def=REVELATION_MAP.get(m.revelationId!)!
      const id='__team_probe_'+def.id+'_'+m.slot
      if(REVELATION_MAP.has(id))throw Error('启示对照正在进行')
      aliases.push(id)
      REVELATION_MAP.set(id,{...def,id,affixId:0,passiveBonuses:{}})
      return {...m,revelationId:id}
    })
    const r=reviewRotation({...input,team},config,{compactHud:true})
    return {effects,label:effects.map(e=>'《'+e.name+'》×'+e.slots.length).join('、'),
      damage:r.summary?.totalDamage,error:r.issue?.message}
  } finally {aliases.forEach(id=>REVELATION_MAP.delete(id))}
}
