/** Independent second pass over completed roster checkpoints. Never invokes the searcher. */
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { verifyFile, type PublicTeam, type TeamFile } from '../apps/web/src/storage/teamReview'
import { describeWindow } from '../packages/engine/src'
type Entry = { row: PublicTeam; file: TeamFile; trace: string; overlap: number; ultimates: number }
interface Bundle { rows: {id:string; shared:boolean; plans:Entry[];issue?:string}[] }
async function audit(path: string, rules: string) {
  const batch: Bundle = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'))
  const result = []
  for (const item of batch.rows) {
    if (!item.plans || item.issue) { result.push({ id:item.id,issue:item.issue });continue }
    if (item.plans.length !== (item.shared ? 1 : 2)) throw Error('Invalid variant count')
    const verified:string[] = []
    for (const [n,p] of item.plans.entries()) {
      if (p.row.route !== (n?'advanced':'regular') || p.row.seconds !== 60) throw Error('Wrong variant or duration')
      const { timeline } = await verifyFile(p.file,p.row,rules)
      const score = describeWindow(timeline)
      const trace = createHash('sha256').update(JSON.stringify([timeline.events,timeline.snapshots,timeline.resonances,
        timeline.buffSpans,timeline.timeStopIntervals,timeline.slotDamage])).digest('hex')
      if (trace !== p.trace || p.overlap!==score.overlap || p.ultimates!==score.ultimates) throw Error('Trace mismatch '+p.row.key)
      verified.push(p.row.key)
    }
    if (item.plans[0].row.damage > item.plans.at(-1)!.row.damage) throw Error('Reversed scores')
    result.push({id:item.id,verified})
  }
  return result
}
async function main() {
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    const {id,path,rules} = JSON.parse(line)
    try { console.log(JSON.stringify({id,result:await audit(path,rules)})) }
    catch (err) { console.log(JSON.stringify({id,error:String(err)})) }
  }
}
void main()
