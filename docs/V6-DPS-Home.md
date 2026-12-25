# 从实装榜到配装与排轴

V5 的全员 P0 实装档有独立的角色池。目录里的 native 和 P0R1 各有自己的配装条件。它们的成绩不能填进统一榜。默认首页读取 presets/home.json 和其中的 recommend[100] 压缩索引，点击某个版本时才取对应的 roster 详情。对外分发只包含白名单内的公开文件。

## 排序和准入

1. 在已有 V5 实装数据上使用 scripts/fair-search.ts。每个站场位置有 64 次盲搜和 64 次带历史输入的搜索。之前已经通过当前规则重放的合法成绩用作保底。首次进入工作台只重放已选方案。
2. scripts/final-catalog.ts 校验实际输入、轴、来源和预算。分片以 SHA-256 定址。规则更新后重新生成受影响的分片，在同一目录发布配套的索引和页面。
3. 首页只接受 restored/gear/*-P0、四人均 P0、动机至多四星 R1、标准 80 级单体、每名角色初始绝技等于本人上限、个人反应釜为零、60 秒。零能单列。满能默认。固定行装、历史满级启示、研读与附记和空催化剂按实装输入重放。可手选的联合寻优结果单列。
4. 成绩比较使用实际总伤，先按必带、排除、主控和手法过滤，再按无序成员聚合。每队取总伤最高的合法版本，平分依次取切人少、步数少和稳定 ID。升序只反转队伍分数顺序。常规版允许在最高伤害 1% 内择少切人，进阶仅展示有独立轴的队伍。模拟带有既有保底，不能宣称全局最优。
5. 预设的 ref 只标记同源关系。标题中“进阶”可能是参考轴类别，form 是生成方法，实际按 row.route 过滤。原装、重排与联合优化不能从同一 ref 隐式选第一项。显式链接保留指定版本。

## 工作台

入口在 RankHome.vue、PublicTeamsView.vue、RosterBoard.vue。teamDesk.ts 管理版本、返回、取消过期请求和会话内副本。TeamWorkspace.vue 同屏挂载时间轴与成员面板。用户临时试算与原存档隔离。退出试用、跨页或刷新前需要长期保留的改动请主动另存。浏览器分享码只承载当前方案，不能复制整个仓库。

## 复核本机候选包

在项目根目录运行。下列示例假定已将候选包解到 release，使用 Python 3.10+、项目既有的 Node.js 依赖、Python Playwright 和 Edge。启动预览后可在另一个终端执行浏览器检查。

```powershell
python release/serve.py --check-only
node_modules/.bin/esbuild.cmd scripts/verify-home.ts --platform=node --bundle --outfile=dist/verify-home.cjs
node dist/verify-home.cjs release/site/presets --complete
python release/serve.py --port 18971
python scripts/check-home.py http://127.0.0.1:18971/ dist/home-evidence
```

--complete 要求每个合法四人组合都验证四个不同的主控。加 --zero 验收零能档。移除 --complete 仅做分片诊断。校验器独立打开索引和实际配装，不依赖前端的排序函数。浏览器脚本覆盖 1440 与 390 像素，使用隔离会话。验收时另外检查 900 像素、第二页和两个指定深链。

## 回滚

本次只生成本地候选包。正式发布前保存旧版完整站点目录、预设及校验清单。先在独立目录检查校验和、首页与旧链接。获准上线后才允许整体切换静态站点。出现规则不匹配、详情校验失败或空榜时回到上一完整目录，清理 HTML 和索引缓存。保留不可变分片供旧页面读取。不要混用两个版本的索引，不清理用户浏览器存档。
