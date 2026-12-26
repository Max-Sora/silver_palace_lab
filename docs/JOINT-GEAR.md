# V6 联合配装与跨版验算

## 在站内复查

首页保留原装分。玩家可在配装口径里选“同轴联换”或“联换重排”。列表按完整总伤排序，最后才把总伤除以 60，保留两位小数。开局满能和零能分开。常规轴是易操作的基线，若有伤害更高、存在实际动作重叠的第二条轴才标记进阶。重排分的手法筛选指的是起始轴，重排后以详情里的真实动作和时间为准。

1. 在[侦探 2+1 常规 54 步](https://sp.soramax.xyz/?lineup=728f6e90102f695314df64d091b355458083b909d40bb44755941e322e380452&opening=100&axis=regular)切到“配装”。先看行装和启示，再看含动机和附记的本人方案，最后看全队。单件掉伤时仍可查看联合方案。
2. 进入“更多”里的灰姑娘与侦探同队友对照。面板分别比较 P0、灰姑娘 0+1 对侦探 2+1、灰姑娘 0+1 对侦探 0+1，还可筛选含法索的 120 组。两轴取高时每队独立取高。仅进阶时缺失的一方记缺失。
3. 在“更多” → “全配队榜”选择原生全角色 P0，可使用男侦探或红蔷薇。选主控后再选原装、同轴联换或联换重排。同一四人组在不同口径下可能改变主控和起始手法。打开链接会锁定该次入选主控，避免被同队另一条起点替换。
4. 试穿前确认角色、档位、启示版本和等级。试穿和应用都从真实条目重建四部位，校验后再逐事件回放。撤销会恢复原输入。个人仓库只用其现有实例。分享码承载方案，玩家不必开放仓库。此独立站沿用本地分享，保持在线投稿和短链服务关闭。

### 计算范围

|层级|覆盖|每个场景的排轴预算|换装与重排|
|---|---|---|---|
|实装转制|19 个角色，34 档 × 2 开局 × 816 个三队友组合|独立 72 次，带入合法起点再搜 72 次|遍历每本合法历史五星启示的候选，原装和联换各 28 次|
|原生研究|原生镜像 55,488 场，另有 21 个角色、每个开局 23,256 条合法主控场景|独立 56 次，带起点再搜 56 次|原书与校准靠前的原生书，各 10 次，分档展示|
|定轴精确矩阵|每轴 16 套完整行装与 162 类混搭 × 29 本书|输入时刻全部固定|每轴 5,162 个组合。动机和附记预算先锁定|
|候选修正|24 条转制校准轴之外另取 41 轴|按阵容 ID 的固定摘要抽样|记录漏选，把 6 例归并为 3 组行装与启示，整批重试|
|独立校验|再抽 41 条互不重复的新轴|相同分档与预算，不同抽样种子|对照真实入选组合与完整矩阵，独立计分，不把这组分数回填到推荐|
|原生附记对照|21 个主控 × 2 开局|所有人补齐相同的四槽预算，必要时先修复起始轴|用各书合法池、原有等级结构与入围行装交叉动机和附记，独立于原生空槽排名|

- 公开榜使用 60 秒普通单体、个人反应釜 0、绝技 0% 或 100%、四人实际参与、指定主控站场。男女侦探不能同时上场。默认全员 P0 取 19 人池，每队按主控和手法取高，3,876 个无序四人阵容。档位数、阵容数、主控场景数和排轴数需要分别统计。
- 历史三副属性启示按记录等级和研读计算，原生版本独立。换书保持每个附记槽是否投入和投入等级。等级 0 的基础词条有真实效果。禁止向空槽赠送附记、向队伍赠送催化剂或混用未解锁的词条。动机保持共感，转制档保留本人的已有专属，替换动机最多四星。原生全角色自由档允许五星。详见 `jointCandidates.ts`。
- 混搭按有效属性与机制归类，套装按四件 ID 和精炼重建。历史矩阵覆盖 65,536 种部件排列的等价类。独立核对同组替代件。精确仓库按实际实例处理。有限搜索用角色、潜能、动机和每书的整套、混搭、门槛代表缩减。主控再从高分完整套装和混搭反查所有合法启示。
- 单人和队友候选按团队总伤排序。动机、附记联合分支保留单换下降的路线。全队重组至少保留最高的合法单人方案。两侧用相同起点、条件、种子 103 和预算独立重排，再交换回放两侧候选轴。原装原轴保底。该策略不保证找到四人全装备笛卡尔积的全局最优。
- 原装与联换各自搜完后，保留同一组合法输入。每条时间线另试三种还原方式，分别将改过的动机、改过的附记或两者整体换回。只保留符合站场、装备、资源和出场要求且分数更高的搭配。没有额外生成新轴。同轴与重排可能使用不同动机或附记，详情、排行榜、分享和应用都按所选那列配装重放。这个步骤不等同于枚举全队每个角色的所有单件排列。
- 补选库只含行装等价类与书的组合，来自首轮留出集的差错。转制档所有主控、队友都分别在原装队和联换队上试穿。主控或队友刷新最佳行装与启示时，保留已有高分项，再展开动机、附记和队友组合。团队同轴总伤提高时，原装、联换双方共享此前的输入，各自追加同等预算的搜索。每列都保留历史合法高分，重排轴可能选回补选前的装备。补选不改变原生启示候选及个人仓库里实际拥有的装备。
- 点击联合配装里的“单换、联换与逐击依据”，可在当前选中方案上单独换回原动机、原附记或同时换回两者，保留所选的行装、启示和动作时点。数值是入选方案减换回结果，不能直接相加。个人仓库不满足实例、启示词条不兼容或换回后断轴时仅展示原因。离线 `controls/双方同轴还原胜负.csv` 对照双方各自还原的结果。`controls/复查前后胜负.csv` 单独记录这一轮复查带来的翻转。所选的最终联换方案再次换回能提高团队分时，发布验收会失败。
- 重复的同类团队光环按对应版本引擎结算，另算仅最强一份时的敏感性。固定原胜出装备、原输入和其他数值，关掉额外光环。不重新选队或换书。两条结果都属于模型估值。多份是否在客户端叠加仍待实测。

## 复现流程

需 Node 24、锁文件对应的 npm 依赖、Python 3.11+ 和 psutil。浏览器回归另需 Playwright 的 WebKit 和 Chromium，Windows 使用已安装的 Edge。工作目录必须独立且留有足够磁盘空间。输入只允许取上一版已审核站点包里的 `site/presets`，不要加入私人仓库或未授权投稿。来源摘要见 `scripts/joint-inputs.json`，源码基准为 [4263ac8](https://github.com/Max-Sora/silver_palace_lab/commit/4263ac848477862a39f7c7ce11480343b35137ae)。完整数据包与中间块在仓库外保存。

在仓库根目录执行。下列命令只在本地生成数据，最后一条会运行完整计算。

```powershell
npm ci
python -m pip install psutil playwright
python -m playwright install webkit
$job = "D:/sp-compute/run"
$source = "D:/sp-compute/previous/site/presets"
python -X utf8 scripts/joint-reproduce.py $job $source --through prepare
python -X utf8 scripts/joint-reproduce.py $job $source --through smoke --workers 1
python -X utf8 scripts/joint-reproduce.py $job $source --workers 8
```

- `prepare` 验证上一版索引、输入指纹、24 个基准样本和待运行引擎。`smoke` 只跑侦探样本所在分块与一块原生档。完整计算复用已完成块，直接重复同一命令可续算。另支持停在 `axes`、`solve` 或 `audit`。要求 Python 断言开启。
- 每块含 24 条主控场景。进度位于工作目录下 `axes`、`gear`、`extra` 对应版本子目录中的 `current.json` 和 `progress.ndjson`。在工作目录写入对应的 `axes.limit`、`gear.limit` 或 `extra.limit`，可动态调整 1 至 12 个进程。0 暂停取新块，-1 完成本批后退出。每块最多重试两次，失败保留诊断。若要多机分发，先按输入指纹划分互斥集合。只允许一个进程池写入本机的同一队列。
- 初筛留在原工作目录。动机和附记换回复查在 `checked`，全员补选在 `selected`。两个目录的 `refine-summary.json` 分别记录进度，可用 `refine.limit` 调节 0 至 8 个工作进程。原生档按内容指纹复用。中断后用原命令续算，不覆盖摘要不同的文件。以下审计、打包与举例中的 `WORK` 指 `selected`。只在后续检查时用 `$job = Join-Path $job 'selected'`。复现命令的第一个参数始终传最初的工作目录。
- 校验完整性时 `joint-audit.py --complete` 重新读入落盘方案，在完整时间线下回放两种装备的原轴和各自胜出轴，检查开局、角色、潜能、技能、逐件精炼、附记槽等级、催化剂和星级。校验记录同时绑定排轴文件、配装文件、验证器以及规则摘要。随后计算光环对照、680 分档配对、全角色明细、交叉验证与常用预计算。缺块、断轴、错版本无法封包。
- 本批量任务冻结后，上游 [8941688](https://github.com/AmicBeam/silver_palace_lab/commit/8941688001c26793c401cb329aa8d4fc153bbfed) 单独调整满层假想实验。[5503116](https://github.com/AmicBeam/silver_palace_lab/commit/550311644d03e91289c2c5dc5ed58e1248671151) 又修正了手动切回仍在执行脱手动作的队友。这是本次发布的上游截止点。按上游模型，此时保留切出者的反应釜，原命中与切人冷却保留，不能再借这次切换强制发动奇袭。动作结束后按普通满釜规则处理。实机边界待验证。
- 用 `python scripts/joint-switch-scope.py WORK OLD/presets` 按 SHA-256 读完旧榜原始输入。自动排轴调用的角色动作池不包含 `manual_switch`。无该输入时，动作未结束的提前奇袭本来就过不了同角色动作检查，新规则细化了拒绝原因。验证器额外逐条检查重排序列。逐文件比较、独立验算及全榜二次回放后重新生成发布指纹。旧搜索摘要只用于追溯。全新复现直接使用发布版源码，分块文件名与历史校验记录可以不同。比较两次运行可执行 `python scripts/joint-equivalence.py OLD_WORK NEW_WORK`，它核对两个抽测块的全部动作、参数、候选、分数和重排选择。
- 对 680 组做独立复算时，在干净的 NEW_WORK 里先跑 `joint-reproduce.py --through smoke`，再依次执行 `python scripts/joint-queue.py NEW_WORK OLD/presets axes 2 pairs`、`python scripts/joint-queue.py NEW_WORK OLD/presets gear 2 pairs` 和 `python scripts/joint-equivalence.py OLD_WORK NEW_WORK --paired`。该检查覆盖 7 份角色档、2 种开局、各自全部 816 套队友（取两个主控共同合法的 680 组时还会剔除互带）。相同输入只能比较不同规则定义的两次独立求解。随后执行下面的命令复查换回与补选两轮结果。`OLD_WORK` 与 `NEW_WORK` 分别是旧计算和新独立计算的根目录，需替换为实际路径。

```powershell
python scripts/joint-refine.py NEW_WORK NEW_WORK/checked --partial --workers 2
python scripts/joint-equivalence.py OLD_WORK/checked NEW_WORK/checked --paired --final
python scripts/joint-refine.py NEW_WORK/checked NEW_WORK/selected --widen --partial --workers 2
python scripts/joint-equivalence.py OLD_WORK/selected NEW_WORK/selected --paired --final
```

- `python scripts/joint-reserve.py WORK` 验证补选库只由第一次抽样的错项推导。`python scripts/joint-calibration.py WORK` 将实际入选的主控行装与启示跟两组精确矩阵逐轴对照。原动机、精炼、附记和队友保持不变。第一组 41 条已参与修正，第二组另取 41 条只做检验。两份 CSV 分别为 `evidence/留出集补选复查.csv` 与 `evidence/补选后独立复查.csv`。多次出现同一分档不代表不同的独立账号。
- 上游随后合入 [a64e64f](https://github.com/AmicBeam/silver_palace_lab/commit/a64e64f80d2109766b675eb409372718640b80d8)。侦探蓄力强化 E 含停顿从 2.4 秒减至 2.0 秒。另建独立计时对照，使用同一档位、队友、初始能量、候选生成、原装与换装搜索预算及补选规则。只替换这次提交的战斗引擎，保留原搜索动作池。既不新增任意打断按键，也不开启 [进攻辅助](https://github.com/AmicBeam/silver_palace_lab/commit/fc92946)。主榜不使用这批独立试算的分数。公布对照后，在“同队友对照 → 两轴取高 → 查看侦探蓄力 E 计时对照”可以查看两种计时在本组的差异。每个角色的手动输入方式、实际停顿和蓄力命中时点仍需实机测试。
- 附加计时实验可以独立复现。需本机有上述上游对象。用 `python scripts/joint-timing-study.py ALT_WORK OLD/presets --workers 3` 在空的 `ALT_WORK` 中生成隔离副本，完成全部 476 个批次，再运行 `python scripts/joint-timing-compare.py WORK ALT_WORK`。重新生成主榜静态包时，只有完整通过的独立计时记录可以作为附加数据载入。切换开局、队友、联换口径时必须与主榜总伤完全对应。额外时钟未覆盖只取常规或只取进阶的筛选。
- 结果在工作目录的 `reports/<gear-version>`。读 `paired/full` 和 `paired/zero`，再读 `all` 下的全角色配装、入选频率、档位变化和分档明细。`evidence` 保留旧基线、修复样本的矩阵和上游差分。`notes` 为额外控制实验。原版“675 比 5”与后续不同档位不能直接相减。
- `npm run typecheck`、`npm --workspace @sp-lab/engine run test -- --maxWorkers=1 --minWorkers=1 --testTimeout=300000 --pool=threads` 和 `npx --no-install vitest run apps/web/tests --maxWorkers=1 --minWorkers=1 --testTimeout=300000` 分别检查类型与机制。按当前分支的静态独立站配置运行 `npm run build`，构建时关闭在线广场与短链，打开公开预设。在 `apps/web/dist/build-fingerprint.txt` 按顺序写入 `reviewVersion()` 和 `loadoutVersion()` 两个摘要（空格分隔），再用 `python scripts/joint-release.py WORK CSP_FILE` 将能由正式索引到达的资源打包。保留旧包和其独立索引用于回滚。
- 预览时解压，执行 `python serve.py --verify --port 18973`。按以下命令验收。验收输出目录和统计报告同在工作目录时，680 对照会交叉校验离线分组表。

```powershell
$local = "http://127.0.0.1:18973/"
python -X utf8 scripts/joint-accept.py $local "$job/screens" --scheme both
python -X utf8 scripts/joint-accept.py $local "$job/scaled" --scale 125 --flows home,detail,large_rank
python -X utf8 scripts/joint-accept.py $local "$job/flow" --screens 390,1366 --flows ranking,cinderella,matched,link_pair,large_rank,support,shelf,share,growth,advanced,native,restored
python -X utf8 scripts/joint-performance.py $local "$job/performance" --rounds 10
python -X utf8 scripts/joint-verify-release.py "$job/extracted" $local "$job/local-http.json"
```

### 验收材料

所有表使用同一版已解压的 `site/presets`。在已有全量数据的工作目录内，`scripts/joint-p0.ts` 对旧榜和本期发布包分别使用相同的全员 P0 筛选与排序，再按四人阵容关联两张榜单，保留原装、同轴、重排的名次和详情链接。用 `scripts/joint-examples.py` 从每个主控档实算过的同一行结果提取全部四名角色的完整配装。不要把各列出现最多的单件装备拼装成“最优解”。

```powershell
$presets = "$job/tested-all/site/presets"
npx --no-install esbuild scripts/joint-p0.ts scripts/joint-site-check.ts --platform=node --bundle --alias:@sp-lab/engine=./packages/engine/src/index.ts --outdir=$job --out-extension:.js=.cjs
node "$job/joint-p0.cjs" $job $source $presets
python -X utf8 scripts/joint-examples.py $job $presets
python -X utf8 scripts/joint-rank-links.py $job http://127.0.0.1:18973/
node "$job/joint-site-check.cjs" $job $presets "$job/siteFinal.json" --all --workers=4
```

浏览器解码器回放每条原装轴，核对名次、主控、分块、总伤、个人伤害和重排摘要。单独的 `joint-audit.py` 负责联换轴逐事件验算。`joint-receipt.py` 汇总交付批次的压缩包、历史快照、规则差分、留出集、截图、操作记录、HTTP 检查及回归日志。需要对应批次的完整证据目录，不负责生成缺失的历史资料或执行部署。

## 证据边界

本批依据开源引擎、公开配置与自动回放。版本差分是代码行为对照。法索命中与资源结算、连段超时、最后一叶被动、同名光环覆盖等需要实机复核。测试包不带客户端文件，不含玩家私人方案。手机验收为浏览器触控与尺寸模拟，WebKit 测试不能替代 iPhone 实机验证。
