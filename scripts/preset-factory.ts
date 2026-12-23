/** This build entry has no external input: all examples are derived from the public native catalog. */
import { createHash } from 'node:crypto'
import {
  createDefaultMemberBuild, CHARACTER_MAP, ENEMY_MAP, createDefaultFormulaConfig,
  fixedWindow, searchBattleWindow, type ReviewInput,
} from '../packages/engine/src'
import { inspectPlan, keyMaterial } from '../apps/web/src/storage/teamReview'
import { publicFactoryCatalog, type Catalog } from '../apps/web/src/storage/presetCatalog'

const rules = process.argv[2]
const examples: [string, string, string[], number, number, number][] = [
  ['det2', '侦探 2+1', ['1001', '1013', '1502', '1505'], 2, 100, 600],
  ['det0', '侦探 0+1', ['1001', '1005', '1014', '1507'], 0, 100, 600],
  ['ash', '灰姑娘 0+1', ['1501', '1505', '1502', '1009'], 0, 100, 600],
  ['kap0', '咯噔队长 P0', ['1009', '1003', '1010', '1007'], 0, 100, 600],
  ['kap6', '咯噔队长 P6', ['1009', '1003', '1010', '1007'], 6, 100, 600],
  ['gravity', '五星核心＋四星', ['1001', '1009', '1013', '1016'], 0, 100, 600],
  ['empty', '全四星 · 零能', ['1004', '1010', '1014', '1009'], 0, 0, 600],
  ['burst', '阿芙 · 短窗', ['1004', '1507', '1011', '1003'], 0, 100, 275],
]
const data: Catalog = { schema: 1, rules, entries: [], groups: [] }
const files: Record<string, unknown> = {}
const enemy = ENEMY_MAP.get('standard_boss_80')!
for (const [id, title, ids, p, pct, battleTicks] of examples) {
  const team = ids.map((m, i) => ({ ...createDefaultMemberBuild(i, m), constellation: i === 0 ? p : 0 }))
  const startResources = Object.fromEntries(ids.map(m => [m, { ultimate: CHARACTER_MAP.get(m)!.ultMax * pct / 100, reactor: 0 }]))
  const config = createDefaultFormulaConfig()
  const s = searchBattleWindow({ team, enemy, config, startResources, battleTicks, driverSlot: 0, requireAll: true, seed: 103, budget: 150 })
  if (!s.regular || !s.best) throw Error(id + ' 无候选')
  data.groups.push({ id, label: title, section: '原生示例', query: '原生默认装备 · 要求四人出手 · ' + battleTicks / 10 + ' 秒' })
  for (const route of ['regular', 'advanced'] as const) {
    const steps = (route === 'regular' ? s.regular : s.best).steps
    const input: ReviewInput = { team, rotationSettings: fixedWindow(battleTicks, startResources), enemyId: enemy.id, totalSeconds: battleTicks / 10, steps }
    const key = createHash('sha256').update(keyMaterial(rules, 0, input)).digest('hex')
    const checked = inspectPlan(input, { route, opening: pct as 100 | 0, driver: 0, plans: s.eligible, source: '原生示例', method: '公开默认装备 · 固定窗搜索' }, key)
    files['team/' + key + '.json'] = { rules, key, input, driver: 0, summary: checked.summary }
    data.entries.push({ id: id + '-' + route, title, ref: id, group: id, form: route, kind: 'fixed', row: checked.row,
      note: '用原生默认装备生成，不含历史存档。' + (battleTicks === 275 ? '短窗示例与玩家参考轴分开。' : '') })
  }
}
files['index.json'] = publicFactoryCatalog(data, rules)
process.stdout.write(JSON.stringify(files))
