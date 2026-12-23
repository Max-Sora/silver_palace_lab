# 预设配队与轴

配装和排轴顶部都有目录入口。首次访问进入常用档，默认同级单体、60 秒、满能、常规。切档时清除冲突条件，直达链接使用条目的实际条件。指定分享码优先于预设。退出试用恢复原草稿。载入、设为默认都会创建本机方案副本，已有草稿优先于启动默认。

## 构建

在仓库根目录运行以下 PowerShell 命令。

```powershell
npm.cmd ci
$env:VITE_ONLINE_PLAZA='0'
$env:VITE_SHORT_SHARES='0'
npm.cmd run typecheck
npm.cmd run test:pilot
npm.cmd run test:plaza
npm.cmd run build
python -m http.server 8080 --bind 127.0.0.1 --directory apps/web/dist
```

本机打开 http://127.0.0.1:8080/ 。部署至子路径时须保留目录末尾斜线，并让缺失文件返回 404。`VITE_PUBLIC_TEAMS=0` 关闭预设目录，保留精简构建。`VITE_PILOT_FEED=1` 单独启用旧试点榜，仅在同源服务提供原分页协议时使用。默认构建不请求旧接口。

## 数据和准入

- `scripts/preset-factory.ts` 只从公开引擎生成示例；`scripts/preset-files.mjs` 在构建进程运行。原生示例和历史原档来源独立，即使名字相同也不能互认。常规和进阶搜到同一结果时，保留两种入口并标记相同。
- `presets/index.json` 的 `schema` 为 1，`rules` 来自 `reviewVersion()`。`group` 表示历史条件，`ref` 关联同一原档的版本，`id` 标识唯一入口，`row.key` 指向按内容去重的详情。浏览器载入前校验同源、JSON 类型、规则、摘要及实际重放。输入保留主控、四人槽位、完整装备、初始资源和步骤顺序。
- 固定窗使用 `verifyFile` 和 `inspectPlan`。原生可重复参考轴独立校验，保留原时钟。未支持的击杀目标、敌方事件、自定义资源及非法动作不能借参考轴通道计分。研究对照不参与排名。
- 可选本机叠加包加入 `list`、`raw`、`original` 分片。目录仅加载摘要，原毫秒记录只读，原分与现版分数分列。不要把含私有记录的目录放进 `public` 或 Git。
- 对外分发前，使用新的空目录构建和验证。按规则版本保留完整静态树，切换时一次替换整个发布目录。回滚时恢复上一完整版本，避免仅覆盖索引。变更浏览器端口不会自动读取其他来源的 IndexedDB，可使用 SP1 分享码预览并另存。

## 可选的全配队榜

`scripts/roster-worker.ts` 使用原生 60 秒固定窗，首槽起手，指定主控站场最长且四人均有动作。常规轴优先选择距离本次最高伤害 1% 以内、切换更少的候选，进阶轴取本次搜索最高伤害。两者动作一致时只存一份。结果受预算、种子和队伍顺序影响。

```powershell
& ./node_modules/.bin/esbuild.cmd scripts/roster-worker.ts --platform=node --target=node20 --format=cjs --bundle --outfile=roster-worker.cjs
& ./node_modules/.bin/esbuild.cmd scripts/roster-audit.ts --platform=node --target=node20 --format=cjs --bundle --outfile=roster-audit.cjs
$rules = node --input-type=module -e "import {reviewVersion} from './scripts/review-version.mjs'; console.log(reviewVersion())"
'{"id":"example","ids":["1001","1003","1004","1005"],"driver":0,"opening":100,"budget":112,"seed":103}' | node ./roster-worker.cjs $rules
```

- JSONL 每行一个独立输入。可选 `builds` 需与 `ids` 同槽。正式入库的 `id` 使用场景的 SHA-256，种子、预算和规则随批次记录。无解与异常单列，不用旧轴补位。
- 复核器接收 `{id,path,rules}`，路径指向 gzip 压缩的 JSON 分片。分片包含 `rows`，每行由输入的 `id` 和工作进程返回的 `result` 展开合成。重新计算每条轴并比较事件、资源快照、状态和伤害摘要。
- 只有附带 `board` 的目录显示“全配队榜”。按档位和充能分组，一次读取当前组的轻量排名索引。点击详情后才下载对应动作分片。索引和详情共用版本，内容摘要与重放任一不符均阻止载入。默认构建不携带本机批次和原始档案。
