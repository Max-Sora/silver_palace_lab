/** JSONL worker. Each input is an independent four-member search, with no implicit imported moves. */
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import {
  CHARACTER_MAP, ENEMY_MAP, createDefaultFormulaConfig, createDefaultMemberBuild,
  fixedWindow, searchBattleWindow, type TeamMemberBuild, type ReviewInput,
} from '../packages/engine/src'
import { canonical, inspectPlan, keyMaterial } from '../apps/web/src/storage/teamReview'
const config = createDefaultFormulaConfig()
const rules = process.argv[2]
if (!/^[a-f0-9]{64}$/.test(rules ?? '')) throw Error('Missing review version')
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
interface Job {
  id: string
  ids: string[]
  builds?: TeamMemberBuild[]
  driver: number
  opening: 0 | 100
  budget: number
  seed: number
}
function score(job: Job) {
  const { ids, driver, opening, budget, seed } = job
  const team = job.builds ?? ids.map((id, slot) => createDefaultMemberBuild(slot,id))
  if (team.length !== 4 || team.some((m,i) => m.characterId !== ids[i]) || !team[driver] || ![0,100].includes(opening)) throw Error('Invalid formation')
  const resources = Object.fromEntries(ids.map(id => [id, { ultimate: CHARACTER_MAP.get(id)!.ultMax * opening / 100, reactor: 0 }]))
  const enemy = ENEMY_MAP.get('standard_boss_80')!
  const rotationSettings = fixedWindow(600,resources)
  const result = searchBattleWindow({ team, enemy, config, battleTicks:600, startResources:resources, requireAll:true,
    driverSlot:driver, budget, seed, tolerance:0.01 })
  const stats = { calls: result.calls, eligible:result.eligible, legal:result.legal }
  if (!result.best || !result.regular) return { ...stats, issue:result.error || '未找到四人合法轴' }
  const plans = [], shared = canonical(result.best.steps) === canonical(result.regular.steps)
  for (const route of ['regular','advanced'] as const) {
    if (shared && route==='advanced') continue
    const { steps,score } = route === 'regular' ? result.regular : result.best
    const input: ReviewInput = { team, steps, enemyId:enemy.id, totalSeconds:60, rotationSettings }
    const key = hash(keyMaterial(rules,driver,input))
    const { summary,timeline,row } = inspectPlan(input,{ driver,opening,route,plans:result.eligible,
      source:job.builds ? '历史档案转制' : 'V6 原生全配队',method:route==='regular'?'常规优选':'进阶优选' },key)
    if (score.totalDamage !== summary.totalDamage || score.dps !== summary.dps) throw Error('Replay mismatch')
    const trace = hash(JSON.stringify([timeline.events,timeline.snapshots,timeline.resonances,timeline.buffSpans,timeline.timeStopIntervals,timeline.slotDamage]))
    plans.push({ row,trace,overlap:score.overlap,ultimates:score.ultimates, file:{key,rules,input,driver,summary} })
  }
  return { ...stats, shared,plans }
}
async function main() {
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    const job=JSON.parse(line) as Job
    try { process.stdout.write(JSON.stringify({id:job.id,result:score(job)})+'\n') }
    catch (e) { process.stdout.write(JSON.stringify({id:job.id,error:String(e)})+'\n') }
  }
}
void main()
