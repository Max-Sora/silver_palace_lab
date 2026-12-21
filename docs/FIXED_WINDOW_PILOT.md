# 固定战斗窗与试点队伍

现有编辑器和引擎仍是唯一计分路径。公共配队是独立的只读入口，默认关闭。仓库不附带个人存档、对照数据或历史模拟器。只需 Node 和本仓库即可跑通以下示例。

## 从公开默认队伍复验

在仓库根目录的 PowerShell 运行。示例没有网络写入，也不导入任何成绩。

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run test:pilot
npm.cmd run test:plaza
npm.cmd run build:rotation-batch
npm.cmd run build:review-feed
npm.cmd run build:pilot-example
node dist/pilot-example.cjs
```

最后一条命令从默认四人、原生目标、零催化剂、绝技全满及个人反应釜为零开始。先做 275 战斗刻的盲搜，再把结果交给严格重放，最后比较两种动机与原装。固定伪随机数种子为 103。测试中另含前后边界、失效热启动、库存互斥、分享恢复和延迟回放。上游全套回归另行执行 `npm.cmd test`，不把试点结果代替上游回归。

### 离线请求

```powershell
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
node dist/pilot-example.cjs request | node dist/rotation-batch.cjs
$rules = node --input-type=module -e "import {reviewVersion} from './scripts/review-version.mjs';console.log(reviewVersion())"
node dist/pilot-example.cjs feed | node dist/review-feed.cjs $rules
```

`rotation-batch` 是常驻的 UTF-8 JSONL 进程。每行一个任务和一个响应。单行上限为 1 MiB。每个请求提供 `id`、`op` 和 `scenario`。输入结构与 [ReviewInput](../packages/engine/src/rotationReview.ts) 一致，`steps` 单列。脚本在本机运行，不接收文件路径或外部公式。

| op | 用途 | 条件 |
| --- | --- | --- |
| replay | 严格回放与事件指纹 | `steps` 使用显示刻、唯一编号、原动作 ID、原始顺序。`details: true` 返回事件和资源。非法输入返回错误或首个断点，禁止取部分伤害 |
| search | 原有原生搜索基线 | 不接受原轴。按原生策略执行单轮、击杀或可重复轴 |
| window | 固定时间寻优 | `mode: "single"`、`executionClock: true`、`battleWindowTicks` 为 1–1800 的整数，`totalSeconds` 等于刻数除以十。不能启用击杀截止 |

`window` 必填回放次数上限 `budget`。`driverSlot` 从 0 开始，指定后要求该成员实际出手且站场最长。`requireAll` 要求四人出手。`locked` 是锁定前缀，`warmStarts` 是候选轴数组。盲搜应省略这两项并使用新进程。普通编排与固定窗的时钟不同，不能把短循环前三名直接当作定时榜。动作起手必须早于截止刻。合法动作的尾段允许越界，原生队列计入截止刻同刻命中。放弃继续输入时，资源和后台伤害仍结算到窗尾。滑铲切人与续接跃击若在窗内留有后续输入位置，就不能用待续前缀冒充完成的轴。

[搜索器](../packages/engine/src/windowSearch.ts) 对同一输入序列复用重放，按时间和动作类别保留有限分支。`diagnostics: true` 按角色、动作与 5 秒时间段回传生成、拒绝、缓存、剪枝和入榜计数。计数有交叠，不能把它们相加当成候选数。`calls` 是搜索期实际回放数，包含被拒绝与空前缀，不含最终验收。`legal` 是非空合法收尾次数，`eligible` 为满足队伍约束的不同收尾。`curve` 从首个合格解开始，后续点为整窗总伤的严格提升。未找到合格解时不返回分数。除显式小网格完整遍历外，结果均受预算影响。

进阶优先最高总伤。常规从相对差距 `tolerance` 内按切换数、按键数、临界动作数和总伤选择，默认 0.01。两者可能是同一条轴。站场按前台输入间隔计，等待归当前角色。+50 ms 采用累积延迟按 100 ms 刻向下与向上取整的两条路径，+100 ms 是整刻路径。它们只能说明离散模型中的延迟敏感度。

## 配装联动

原 `rankLoadoutForSlot` 的快速入口保留。[联动比较](../packages/engine/src/windowLoadouts.ts) 在同一套装、动机、启示、附记和催化剂规则下复用候选。`theory` 的新启示候选限定五星，`recorded` 保留原品质，`owned` 检查个人仓库。精确模式消耗不同的实例，快速仓库只表达可用套装和档位。换装不自动增加附记槽和研读。养成变更单列。所有结果都需原生引擎复验整队。

| 对照 | 同一条轴 | 各自重排 |
| --- | --- | --- |
| G0 原装 | 原轴 A0 的基准 | 原装获得同样的重排预算 |
| G1 换装 | A0 在新装备下的得分或首个断点 | 新配置重新寻优 |

第一轮的 `independent` 只用各自原始条件，`planned` 包含后续交叉复验。每轮把当前优胜轴在全部入围配置上重放，保留已知最好合法分数，无提升就停止，最长两轮。使用有限的机制候选与联合替换，无全局最优保证。处决直伤从其他直伤中拆出，处决触发的谐振只记一次。

## 只读试点接口

```powershell
$env:VITE_PUBLIC_TEAMS = '1'
$env:VITE_ONLINE_PLAZA = '0'
$env:VITE_SHORT_SHARES = '0'
npm.cmd run build
```

浏览器在安全上下文中使用 Web Crypto。请在 localhost、127.0.0.1 或 HTTPS 同源提供 `apps/web/dist` 和以下 GET 路由。`review-feed` 逐行验证 `{ input, label }`，输出一条 `row` 和一份 `detail`。只允许已获授权的输入。UI 不会自动上传本地内容。

- `./pilot/teams?rules=…&route=regular&opening=100&seconds=60&driver=&member=&page=1` 返回 [TeamPage](../apps/web/src/storage/teamReview.ts)。按战斗窗口、能量、路线、站场与成员 ID 过滤后排序分页，每页最多 24 项。`count` 为匹配行数，`scenarios` 为已覆盖配置数，`shared` 表示两路线相同的键。无匹配时返回空行列表。
- `./pilot/team/<key>.json` 只在点开时取回 `detail`。`rules` 来自实际计分代码与数据。`key` 来自版本、完整输入、站场及规则。重新核对内容键、资源、整队出手、时间轴和摘要，失配时阻止载入。页面请求不触发搜索。
- 试用保留编辑快照。换装和重排在编辑器中可一起应用、撤销或另存。SP1 只携带输入，导入后重新计分。默认站点无需这些 GET 路由。把 `VITE_PUBLIC_TEAMS` 设为 `0` 后重建即可关闭入口。
