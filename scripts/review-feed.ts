/** Validate newline-delimited public inputs on the same code path used when opening a card. */
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { inspectPlan, keyMaterial, type TeamLabel } from '../apps/web/src/storage/teamReview'
import type { ReviewInput } from '../packages/engine/src'

async function run() {
  const rules = process.argv[2]
  if (!/^[0-9a-f]{64}$/.test(rules)) throw new Error('Pass reviewVersion() as the rules fingerprint')
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue
    const { input, label }: { input: ReviewInput; label: TeamLabel } = JSON.parse(line)
    const { driver, opening, plans, source, route, method } = label
    const key = createHash('sha256').update(keyMaterial(rules, driver, input)).digest('hex')
    const { row, summary } = inspectPlan(input, { driver, opening, plans, source, route, method }, key)
    console.log(JSON.stringify({ row, detail: { key, rules, input, summary, driver } }))
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1 })
