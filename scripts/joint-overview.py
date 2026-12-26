"""Turn audited outputs into a local Chinese report. Does not launch a solver.
python scripts/joint-overview.py WORK [--draft]
"""
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
import csv, html, gzip, hashlib, json, statistics, sys

root = Path(sys.argv[1])
draft = '--draft' in sys.argv
read = lambda f: json.loads(gzip.decompress(f.read_bytes()) if f.suffix == '.gz' else f.read_bytes())
manifest = lambda name: read(Path((root/(name+'.path')).read_text().strip()))
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
def rows(file):
    with file.open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))
def put(p, txt):
    temp = p.with_suffix('.tmp')
    temp.write_text(txt, encoding='utf8', newline='\n')
    temp.replace(p)
def table(head, values):
    def line(vs):
        return '|'+'|'.join(str(v).replace('|','｜').replace('\n',' ')for v in vs)+'|'
    return '\n'.join([line(head),line(['---']*len(head)),*(line(vs) for vs in values)])
def fmt(v):
    return f'{v:,}'
def dps(damage):
    return f'{int(damage)/60:,.2f}'
def total(data, k):
    return sum(int(r[k])for r in data)
def score(r):
    val=f"{r['灰胜']} / {r['侦胜']}"
    return val if not r['平']else val+f" / {r['平']}平"
def singles(r):
    val=f"{r['单份灰胜']} / {r['单份侦胜']}"
    return val if not r['单份平']else val+f" / {r['单份平']}平"

a, g, e = map(manifest, ['axes','gear','extra'])
repo = root/'reports'/g['version']
target = repo/('draft' if draft else 'overview')
target.mkdir(exist_ok=True, parents=True)
proof = repo/'evidence'
bound = (root/'versioning/basis-change.json').exists()
verifier = digest(root/('audit-live.cjs' if bound else 'audit.cjs'))
audit = read(root/'verified'/verifier/'summary.json')
live = audit['live']
assert audit['rules']==g['rules']==a['rules']==e['rules']
if bound:
    binding=read(root/'versioning/basis-change.json')
    assert live==binding['publish'] and binding['changedTarget']=='thought_exp_max'
    if 'switchScope' in binding and not draft:
        paired=read(root/'paired-scope.json')
        assert paired['primary']==a['rules'] and paired['confirmation']==live
        assert paired['blocks']==476 and paired['scenarios']==11424
        assert paired['routes']==sum(k['plans']for k in paired['details'])
folder=repo/('all-progress' if draft else 'all')
meta=read(folder/'manifest.json')
assert meta['gear']==g['version'] and meta['extra']==e['version'] and meta['axis']==a['version']
groups=rows(folder/'档位计算与排名变化.csv')
role=rows(folder/'全角色联合配装.csv')
actors=set(r['角色']for r in role)
scenarios=total(groups,'scenarios')
routes=total(groups,'routes')
notes=read(repo/'notes/manifest.json')
checks=read(root/'equivalence.json') if (root/'equivalence.json').exists() else []
hold_path=root/'holdout'/a['version']/'holdout.json'
hold=read(hold_path) if hold_path.exists()else []
shots=read(root/'throughput.json')
if not draft:
    assert notes['full'] and notes['attempted']==42 and len(hold)==41
    assert meta['complete'] and len(groups)==138 and len(actors)==21
    assert audit['verified']==audit['total']==len(a['blocks']) and audit['waiting']==0
    counts=[s['counts'] for s in audit['scopes'].values()]
    assert total(counts,'regular')==scenarios==157488 and total(counts,'advanced')==routes-scenarios
    assert total(role,'同轴样本')==4*routes
    assert all(not int(n['原装至同轴下降数'])and not int(n['同轴至重排下降数']) for n in groups)
    assert all(h['attempted']==5162 and h['loss']>=0 for h in hold)
    assert not set(r['id']for r in hold).intersection(r['id'] for r in read(root/'samples.json'))
    assert not bound or (sum(c['scenarios'] for c in checks)==48 and all(c['second']==live for c in checks))

profiles={'P0':'双方 P0 · ≤4★ R1','C01-D21':'灰 0+1 对侦 2+1','C01-D01':'双方 0+1','archive-C01-D21':'历史档 0+1 对 2+1'}
report=[]
partner=[]
comparisons=[]
counter=[]
gear_flips=[]
regular=[]
timeline=[]
for key, n, title in [('full',100,'满能'),('zero',0,'零能')]:
    p=repo/'paired'/key
    if draft and not (p/'aura-summary.json').exists():
        continue
    stats={(x['条件'],x['分组'],x['轴'],x['指标']):x for x in read(p/'summary.json')}
    risk={(x['对照'],x['方式'],x['队友']):x for x in read(p/'aura-summary.json')}
    for k,name in profiles.items():
        def find(metric='重排保优',section='全体',axis='两轴取高'):
            return stats[k,section,axis,metric]
        old,new,gear,rebase,final=map(find,['原版','原装定轴','联换定轴','原装重排','重排保优'])
        controls=risk[k,'higher','全部']
        assert all(x['有效']==680 and x['开局']==n and x['灰胜']+x['侦胜']+x['平']==680 for x in [old,new,gear,rebase,final])
        assert controls['原灰胜']==final['灰胜'] and controls['原侦胜']==final['侦胜'] and controls['原平']==final['平']
        assert controls['单份灰胜']+controls['单份侦胜']+controls['单份缺']+controls['单份平']==680
        detail=rows(p/(k+'.csv'))
        assert len(detail)==len(set(v['队友']for v in detail))==680
        flips=Counter((v['原版两轴取高胜方'],v['重排保优两轴取高胜方'])for v in detail)
        def changed(lhs,rhs,axis='两轴取高'):
            sides=Counter((v[lhs+axis+'胜方'],v[rhs+axis+'胜方']) for v in detail)
            assert sum(sides.values())==680 and all(x in ('侦','灰') and y in ('侦','灰') for x,y in sides)
            expected=find(rhs,axis=axis)['侦胜']-find(lhs,axis=axis)['侦胜']
            assert sides['灰','侦']-sides['侦','灰']==expected
            return sides['灰','侦'],sides['侦','灰']
        direct_only=changed('原装定轴','联换定轴','常规')
        mode_only=changed('原装定轴','联换定轴')
        budgeted=changed('原装重排','重排保优')
        gear_flips.append([title,name,*direct_only,*mode_only,*budgeted,sum(budgeted)])
        med=final['灰减侦中位DPS']
        comparisons.append([title,name,score(old),score(new),score(gear),score(rebase),score(final),f'{med:+,.2f}',singles(controls)])
        ca,cb=find(section='含法索'),find(section='无法索')
        assert ca['有效']==120 and cb['有效']==560
        counter.append([title,name,flips['灰','侦'],flips['侦','灰'],score(ca),score(cb),controls['侦重复'],controls['灰重复'],
                        controls['侦转灰']+controls['灰转侦'],controls['单份缺']])
        for method in ['常规','仅进阶']:
            row=find(axis=method)
            regular.append([title,name,method,score(row),row['有效'],row['缺失或失效']])
        x=find('实际原时点');y=find('衔接修复')
        timeline.append([title,name,score(x),x['有效'],score(y),y['有效'],680-y['有效']])
        partner.append(dict(key=k,opening=title,profile=name,old=score(old),stock=score(new),gear=score(gear),
            stockSearch=score(rebase),gearToD=budgeted[0],gearToC=budgeted[1],final=score(final),med=med,gray=final['灰胜'],single=singles(controls),loss=controls['单份缺'],
            shift=controls['侦转灰']+controls['灰转侦'],forward=flips['灰','侦'],back=flips['侦','灰']))
if not draft:assert len(partner)==8
samples=rows(proof/'samples-all.csv')
five=rows(proof/'five-teams.csv')
test=rows(proof/'detective-d21.csv')
assert len(five)==10 and len(test)==18
old,cur=test[:9],test[9:]
assert [int(r['总伤'])for r in old]==[1091938,1028970,1020396,1158300,1158300,1138854,1129418,1112568,980875]
s=read(root/'samples.json')[1]
def findrow(file):
    return next(r for r in read(file)['rows']if r['id']==s['id'])
x=findrow(root/'axes'/a['axisEngine']/(s['block']+'.gz'))
y=findrow(root/'gear'/g['gearEngine']/(s['block']+'.gz'))
z=findrow(Path((root/'auras.path').read_text().strip())/(s['block']+'.json'))
lane=x['plans'][0]; w=y['plans'][0]
assert lane['file']['key']==w['key'] and lane['row']['damage']==int(cur[0]['总伤'])
personal=w['personal'][lane['file']['driver']]
assert personal['cross']['score']['damage']==int(cur[3]['总伤'])
direct=int(cur[3]['直伤'])-int(cur[0]['直伤'])
res=int(cur[3]['谐振'])-int(cur[0]['谐振'])
team_result=w['team']['score']['damage']
solo=personal['winner']['score']['damage']
single=z['sensitivity'][0]['fixed'][1]
assert single is not None
title='V6 联合配装与灰姑娘、侦探同队友复算'
notice='内部抽检，尚未完成全量验收' if draft else '全量计算与逐事件回放'
sample='https://sp.soramax.xyz/?lineup='+s['id']+'&opening=100&axis=regular'
headline=next(row for row in partner if row['opening']=='满能' and row['key']=='C01-D21')
report.extend([
 '# '+title,
 f"**{notice}**　所有胜负均按灰姑娘在前、侦探在后。满能 60 秒普通单体，灰姑娘 0+1 对侦探 2+1 在 680 组相同队友中，旧版 {headline['old']}，新原装 {headline['stock']}，全队同轴联换 {headline['gear']}，双方各自等预算重排后 {headline['final']}。逐组差值中位数为 {headline['med']:+,.2f} DPS。",
 f"**足以影响结论的未决规则**　只保留同类团队光环中最强的一份，其他装备和输入完全固定，此档变为 {headline['single']}，{headline['shift']} 组改变胜者。未重选装备或补偿落差，不能将差额解释为实机削弱。默认榜保留原装分，联换为可切换的模型结果。",
 '## 1. 如何读这批数',
 '开局与档位各自独立。原装定轴先跑新规则，再在合法候选中选队伍自己的轴。同轴只变装备。原装重排与联换重排共享起点、种子、搜索次数和两侧搜索出的新轴，再各自保留能通过全量重放的最高分。最终取高可以回退到原装。每格均为灰胜 / 侦胜，有平局另列。中位差是逐组灰减侦的中位数。',
 table(['开局','组别','旧榜','新原装','同轴联换','仅重排原装','联换重排取高','中位差 DPS','只留一份光环'],comparisons),
 '### 同一套规则下，配装改变了多少结果',
 f"先把旧版和新版的差异放一边。满能灰 0+1 对侦 2+1，保留上榜装备并允许重排时是 {headline['stockSearch']}。同一规则、同一搜索预算下允许四人联换后是 {headline['final']}。{headline['gearToD']} 组由灰姑娘胜转成侦探胜，{headline['gearToC']} 组反向变化。净增胜场和翻转组数不同。",
 table(['开局','组别','固定常规 灰→侦','固定常规 侦→灰','两轴取高 灰→侦','两轴取高 侦→灰','等预算 灰→侦','等预算 侦→灰','等预算共翻转'],gear_flips),
 '固定常规指每队固定常规输入，只换装备。两轴取高指在每条固定起始轴上比较装备，再独立选择胜出的手法。等预算指原装与联换各自重排后再比较，包含装备和轴的配合收益。所有翻转均按队友组合逐一核对。',
 '同队友指另外三人身份相同。双方可有不同装备、出场顺序和轴。原样本时点非法时不会计为 0。每个档位有 680 组，四个档位之间存在相同队友，不把它们加总为独立样本。',
 table(['开局','组别','旧灰→侦','旧侦→灰','含法索 120','无法索 560','侦方重复光环','灰方重复光环','仅一份后翻转','仅一份未计分'],counter),
 '### 常规和进阶起点分开看',
 '仅进阶要求两边原装均有额外的合轴版本，缺一边就列为缺失。联换重排可能改变最终时长分布、出手口令和重叠情况。',
 table(['开局','组别','起始手法','保优胜负','有效','缺失'],regular),
 '### 先检查旧按键能不能在新时钟合法执行',
 table(['开局','组别','原时点胜负','原时点双方合法','修复后胜负','修复可比','需另找轴'],timeline),
 '逐组明细与翻转所在阶段见 paired/full 和 paired/zero。先看原时点和首个异常，再看修复、原装定轴、联换定轴、两侧相同次数重排及光环对照。多项规则同时改变时只定位差异出现在哪一步，不能把全部差值归因于某一个技能。'
])
if 'primary' in g and (repo/'controls/manifest.json').exists():
    meta_ctrl=read(repo/'controls/manifest.json')
    assert meta_ctrl['source']==g['version'] and meta_ctrl['live']==live
    by_control=rows(repo/'controls/动机附记变化汇总.csv')
    restore=rows(repo/'controls/双方同轴还原胜负.csv')
    swap=rows(repo/'controls/复查前后胜负.csv')
    assert len(by_control)==84 and len(restore)==48 and len(swap)==16
    assert total(by_control,'换回反胜')==0
    assert not any(total(groups,f'还原复核前{k}至{k}下降数') for k in ('同轴','重排'))
    report.extend([
      '### 换回动机、附记以后会怎样',
      f"四人联换之后，在每一列相同的按键和时点上，依次试回改动过的整组动机、整组附记以及两者。装备无效、资源不足或改变指定站场的结果不入选。按最终采用的那轮候选统计，共做 {fmt(total(groups,'同轴还原试验'))} 次对照，合规 {fmt(total(groups,'还原有效'))} 次。固定轴有 {fmt(total(groups,'修正同轴条数'))} 条提高，重排取优有 {fmt(total(groups,'修正重排条数'))} 条提高。按场景取高后，分别提高 {fmt(total(groups,'还原复核前同轴至同轴提升数'))} 和 {fmt(total(groups,'还原复核前重排至重排提升数'))} 个场景。此处包含不同列保留前轮更优配装的情况，不能把这些提高都归因于动机或附记。单独还原时保持输入不变。",
      '按同一组队友和原输入再次换回。只有双方都能复算的队伍进入换回后胜负。动机和附记会互相影响，以下差值不能相加。入选轮复查前后逐组胜负见 controls/复查前后胜负.csv。',
      table(['开局','组别','等预算取高','还原项目','灰胜 / 侦胜 / 平','双方有效','变化组数'],
        [['满能' if v['开局']=='100' else '零能',profiles[v['条件']],f"{v['入选灰胜']} / {v['入选侦胜']}",v['双方均换回'],f"{v['换回灰胜']} / {v['换回侦胜']} / {v['换回平']}",v['换回有效'],v['含平局变化']] for v in restore if v['口径']=='重排保优']),
      f"对 9,520 个同队友场景的固定与重排结论分别核验。最终换回后没有更高分。这里仅覆盖三类整体还原，不保证每个角色的每个词条都已穷举。"])
elif not draft:
    raise ValueError('Missing matched motive/note controls')
report.extend([
 '## 2. 侦探 2+1 的漏选',
 f'[常规 54 步样本]({sample})使用梭闪、侦探、库拉蒂和摩戈。旧样本在新时钟下先校验再重建衔接。新旧两列分别固定各自时点，不把修复动作时间的收益记给换装。',
 table(['行装','启示','旧规则 DPS','新规则 DPS','新规则增幅','直伤','谐振'],
       [[r['行装'],r['启示'],old[i]['团队DPS'],r['团队DPS'],f"{float(r['增幅百分比']):+.2f}%",fmt(int(r['直伤'])),fmt(int(r['谐振']))]for i,r in enumerate(cur)]),
 f"新版同轴一起换行装和书，直伤变化 {direct:+,}、谐振变化 {res:+,}。只穿三件天授君权不触发四件套。两件同分饰品各有独立来源和试穿入口。注意‘两项单换都跌’指这个胜出组合拆开的两个单换，不代表所有单换都跌。《魔犬的诅咒》单换也能提高这条轴的总伤。",
 f"仅调整侦探并允许同预算动机与附记后，团队每秒 {dps(solo)}。四人联换达到 {dps(team_result)}，其中 {z['sensitivity'][0]['fixed'][0]}。仅计最强一本的同轴对照为 {dps(single)}。参考旧规则时，《奉承与真心》的燃烧动态在本轴没有伤害贡献，主要看面板。仅关闭《最后一叶》动态会显著影响比较，详见逐击数据。后台刷新、跨目标和同名叠加需要客户端证据。",
 '### 五条校准样本',
 '每条样本分别在旧时钟和新修复时钟下交叉回放。下表只改主控行装、启示，保留原书各自等级、附记、潜能、动机和三名队友。全榜还会重搜站场与时机，因此不能把矩阵分直接当成最终榜首分。',
 table(['主控','来源档','旧原装','旧交叉','新原装','新交叉','新胜出行装','新胜出书'],
    [[v['主控'],v['来源档'],five[i]['原装DPS'],five[i]['两项齐换DPS'],v['原装DPS'],v['两项齐换DPS'],v['胜出行装'],v['胜出启示']]for i,v in enumerate(five[5:])]),
 '## 3. 搜索范围和排除条件',
 f"本次汇总 {len(groups)} / 138 档、{fmt(scenarios)} 个主控场景、{fmt(routes)} 条起始轴、{len(actors)} 个角色 ID。不同主控、开局、档位可共享四人阵容。公开转制榜与原生研究各自计分。默认全员 P0 榜由 19 人选 4 人，按队取高，理论阵容数 3,876。额外原生角色保持原研究入口。个人反应釜起始为 0。",
 table(['口径','场景','原轴不合法','新常规','额外进阶','初筛比较','初筛重排调用','同轴改善场景','重排再提高场景'],[
   [k,*[fmt(total(items,v))for v in ['scenarios','oldBlocked','scenarios','extraRoute','gear_tests','gear_replan','原装至同轴提升数','同轴至重排提升数']]]
   for k in ['实装转制','原生研究'] if (items:=[x for x in groups if x['口径']==k])]),
 f"原时点完整保留 {fmt(total(groups,'oldEligible'))} 条，另有 {fmt(total(groups,'oldUnqualified'))} 条动作合法但不满足出场或站场要求。每队都做独立搜索和带入合法起点搜索。原装、同轴和重排逐个复查。验证器已核对 {audit['verified']:,} / {audit['total']:,} 块，完整重放 {sum(v['counts'].get('replays',0)for v in audit['scopes'].values()):,} 次。",
 f"按角色和起始轴计，共 {fmt(total(role,'同轴样本'))} 条。入选组合里动机改变 {fmt(total(role,'动机变动'))} 次，附记改变 {fmt(total(role,'附记变动'))} 次。行装和启示分别单换均降、合换提高 {fmt(total(role,'单换均跌合换涨'))} 次。只优化一个人时，其自身伤害下降而全队提高 {fmt(total(role,'单人自身降团队涨'))} 次。不能按辅助个人面板淘汰。",
 '主控转制档从每本合规书的整套、混搭与门槛代表起步，反查启示后加入同职业动机、合法附记和队友组合。星级、精炼、研读、每槽等级和催化剂保持约束。原生研究用校准前三本和原书做有界比较。不得把已比较集合的最好结果宣传为所有物品和动作排列的全局最优。',
 f"原生档中，未投入的槽位保持为空。另做四槽同预算实验，等级结构为 [0,0,0,1]，条目逐书适配。截至本次汇总共 {notes['attempted']} / 42 个主控和开局组合，交叉 {fmt(notes['cross'])} 个动机与附记候选，合法 {fmt(notes['legal'])} 个。额外交叉找到 {notes['extraWins']} 项优于初筛的单人方案。该实验不回填原生空槽档。",
 '### 校准与独立检验',
 '矩阵使用 16 个整套和 162 类混搭代表，每条轴交叉 29 本五星启示。等价件另有抽检，不把 65,536 种排列当作全部独立模拟。有限搜索的筛选偏差单列。',
 table(['口径','轴数','组合','成功','拒绝/断轴','等价件复核','单项漏选'],
  [[k,len(data),*[fmt(total(data,q))for q in ['请求数','通过数','失败数','等价件加验']],sum(r['单项漏选']in ('1','True','是') for r in data)] for k in dict.fromkeys(r['口径']for r in samples) if (data:=[v for v in samples if v['口径']==k])])
])
if hold:
    exact=[x for x in hold if not x['loss']]
    worst=max(hold,key=lambda x:x['gap'])
    report.append(f"初筛时独立留出 {len(hold)} 轴，主控快搜命中行装与启示精确最高分 {len(exact)} 轴。最大差距 {worst['gap']:.4f}%，方向漏判 {sum(x['missedRise'] for x in hold)} 轴。只对比固定动机与附记的同一矩阵，动机与附记另列。详见留出集 CSV。")
    with (target/'留出集.csv').open('w',encoding='utf-8-sig',newline='')as out:
        wri=csv.writer(out)
        wri.writerow('角色ID,档位,开局,入口,阵容,原装DPS,单维DPS,快搜DPS,精确DPS,漏值%,漏涨,精确启示,精确行装,快搜启示,快搜行装,含动机与附记DPS,尝试,合法'.split(','))
        for v in hold:
            wri.writerow([v['actor'],v['slug'],v['opening'],v['route'],v['id'],*[dps(v[k])for k in ['baseline','single','fast','exact']],v['gap'],v['missedRise'],v['lead'],'/'.join(v['keys']),v['hit'],'/'.join(v['fastGear']),dps(v['motivesAndNotes']),v['attempted'],v['valid']])
if 'previous' in g:
    assert not any(total(groups,f'补选前{k}至{k}下降数') for k in ('同轴','重排'))
    assert total(groups,'补选轴数')==total([g for g in groups if g['口径']=='实装转制'],'routes')
    if (proof/'calibration.json').exists():
        validation=read(proof/'calibration.json')
        assert validation['source']==g['version'] and validation['complete']
        fit,blind=validation['fit'],validation['blind']
        report.append(f"把漏选项按行装等价类和启示去重，得到 {len(validation['candidates'])} 组补选。相同预算下重新检查，原来的 {fit['n']} 轴中有 {fit['exact']} 轴达到完整矩阵最高分。这里已经用过这些反例，只能算回归。")
        report.append(f"另按固定散列抽取 {blind['n']} 条未参与候选设计的轴，覆盖转制档全部 19 位主控。检查 {fmt(blind['attempts'])} 项，其中 {fmt(blind['legal'])} 项合法。初筛命中最高分 {blind['initial']} 条，补选后 {blind['exact']} 条，最大差距 {blind['maxGap']:.4f}%，漏判提升 {blind['missed']} 条。见 evidence/补选后独立复查.csv。")
    elif not draft:
        raise ValueError('Missing post-screen regression')
    report.extend([
      '### 全队补选带来的变化',
      f"转制档 {fmt(total(groups,'补选轴数'))} 条轴上的四人分别尝试补选，单独换和放回联换队伍合计比较 {fmt(total(groups,'补选比较'))} 次，通过 {fmt(total(groups,'补选有效'))} 次。重新展开主控 {fmt(total(groups,'主控重新配装'))} 人次、队友 {fmt(total(groups,'队友重新配装'))} 人次的动机和附记等候选，合计另试 {fmt(total(groups,'补选单人尝试'))} 次。原生启示池不变。",
      f"同轴提高的 {fmt(total(groups,'补选同轴提升'))} 条轴让原装、联换双方从相同输入再搜同等次数，合计 {fmt(total(groups,'补选重排调用'))} 次调用。保留前一轮的合法高分后，重排胜出总伤又提高 {fmt(total(groups,'补选重排提升'))} 条。首次还原对照 {fmt(total(groups,'首次还原试验'))} 次，补选追加还原 {fmt(total(groups,'补选新增还原'))} 次。重排取高的分档名次变化 {fmt(total(groups,'补选前重排至重排名次变化'))} 项，未按不同队伍去重。"])
    if (repo/'controls/补选前后胜负.csv').exists():
        change=rows(repo/'controls/补选前后胜负.csv')
        assert len(change)==16
        report.append(table(['开局','组别','补选前重排','补选后重排','灰→侦','侦→灰','含平局变化'],
          [['满能' if z['开局']=='100' else '零能',profiles[z['条件']],f"{z['补选前灰胜']} / {z['补选前侦胜']}",f"{z['补选后灰胜']} / {z['补选后侦胜']}",z['灰转侦'],z['侦转灰'],z['含平局变化']] for z in change if z['口径']=='重排保优']))
    elif not draft: raise ValueError('Missing paired screening counts')
timing_panel=''
if (proof/'after-cutoff/manifest.json').exists():
    extra=read(proof/'after-cutoff/manifest.json')
    assert extra['first']==live and extra['firstGear']==g['version'] and extra['second']!=live
    extra_rows=rows(proof/'after-cutoff/计时变化分组.csv')
    assert len(extra_rows)==32 and all(x['有效']=='680' for x in extra_rows)
    point=next(r for r in extra_rows if (r['阶段'],r['档位'],r['开局'])==('重排保优','C01-D21','100'))
    gray,detective,draw=map(int,point['新计时灰侦平'].split('/'))
    assert gray+detective+draw==680 and point['主榜灰侦平']=='/'.join([str(headline['gray']),str(680-headline['gray']), '0'])
    outcome=f'{gray} / {detective}'+(f' / {draw} 平' if draw else '')
    timing_panel=f"""<aside><p><b>侦探蓄力 E 的计时也会改变结果。</b> 上游把含停顿时长从 2.4 秒改为 2.0 秒。满能 0+1 对 2+1 按相同预算重新选装、排轴，有 {point['胜方变化']} 组胜方改变，灰姑娘与侦探胜场为 <b style="white-space:nowrap">{outcome}</b>。此项独立对照未计入主榜，仍待实机核对。</p></aside>"""
    before,newclock=extra['sample']['live'],extra['sample']['next']
    change=newclock['shifted'][0]
    report.extend([
      '### 独立计时对照，不计入主榜',
      '上游在本次规则冻结后追加了 [a64e64f](https://github.com/AmicBeam/silver_palace_lab/commit/a64e64f80d2109766b675eb409372718640b80d8)。侦探蓄力强化 E 的正常时长含停顿由 2.4 秒调整为 2.0 秒。额外对照只替换该次提交的引擎差分。所有旧输入、初筛、补选、重排预算和种子保持一致，双方各自重搜。没有加入新的手动打断指令，也没有打开随后新增的进攻辅助。数值反映计时差异和它引起的搜索选择变化，不等于实机增强。',
      f"侦探 2+1 示例的 54 个动作与出场人相同。固定原装和指令时刻，主榜计时为 {dps(before['original']['damage'])} DPS，新计时为 {dps(newclock['original']['damage'])} DPS。按新时钟重新衔接后有 {len(newclock['shifted'])} 步改变时点。第 {change['step']} 步由 {change['at']/10:.1f} 秒提前至 {change['revised']/10:.1f} 秒，整条轴原装变为 {dps(newclock['rebuilt']['damage'])} DPS。这部分变化未计为换装收益。",
      table(['开局','组别','主榜灰/侦/平','新计时灰/侦/平','胜方变化','灰方分数变化','侦方提高','侦方下降','侦方差值中位 DPS'],
          [['满能' if r['开局']=='100' else '零能',profiles[r['档位']],*[r[k]for k in ('主榜灰侦平','新计时灰侦平','胜方变化','灰方变化','侦方提高','侦方下降','侦方变化中位DPS')]]for r in extra_rows if r['阶段']=='重排保优']),
      '计时对照的 11,424 个主控场景使用独立规则和验证记录。剔除双方互带的队伍后，每个档位保留相同三名队友的 680 组。其余阶段和逐队伤害见 evidence/after-cutoff。'])
report.extend([
 '## 4. 战斗规则与证据',
 '本轮对照的是开源战斗模型和公开榜输入。没有把引擎差分算作官方平衡公告，也没有把浏览器回放当成实机录像。原始动作、资源、计时与逐击伤害列在 evidence 目录。',
 '法索点按、短蓄、满蓄分开处理。无额外加速时，点按 0.3 秒首击，单次反应釜从旧版 33.55 改为 13.50。短蓄按住 0.5 秒、0.7 秒命中、0.9 秒起检查可接后招，满蓄对应 1.6、1.8、2.2 秒。两种蓄力在起手和命中各结算 20.05。可切节点仍受下一个动作与费用约束。别把点按的变化套给所有技能。',
 '另外复核了侦探回切与连段超时、双棍和奇袭费用、处决普攻等级、摩戈逐击结算、灰姑娘模式限制、阿芙脱手霰弹与多目标、逐件精炼及附记池。普通榜维持 80 级、1000 防、1500 谐振阈值。满层假想实验是独立目标，110 级、1300 防、生命 2,929,877、2000 阈值。后续对照不把两个目标混在一起。',
 '旧视频与 V5 原研读进阶取样、V6 初期恢复和当前实装档的预设、开局、配装及计分流程有差异。原先的“675 比 5”按侦探在前，按本表顺序写作灰 5 / 侦 675。版本交集和逐队追溯见 paired/full/lineage。',
 '## 5. 计算记录',
 table(['本机进程','合法回放/分钟','进程峰值 MiB','合法','不合法','抽验'],
  [[v['workers'],fmt(v['perMinute']),round(v['peakWorkingMB']),v['valid'],v['invalid'],v['crosschecked']]for v in shots]),
 '本机处理器为 Ryzen 9 9950X3D，选用有余量的并行队列。测试中的不合法指候选不满足动作条件，不等于任务异常退出。远端只执行互斥分块，结果回本机验摘要和完整时间线。',
 table(['内容','SHA-256'],[
   ['上版索引',a['oldVersion']],['上版评分',a['oldRules']],['搜索评分',a['rules']],['发布评分',live],['转制联合搜索',g['version']],['原生联合搜索',e['version']],['完整验证器',verifier]]),
 ("上游回切修正后，从空缓存另起计算，对照 7 份主控档的满能、零能全队友池。"
   f"两次独立搜索的 {paired['scenarios']:,} 个场景、{paired['routes']:,} 条轴在去除版本标识后，入选动作、联合配装、得分和重排选择逐项一致。"
   f"旧榜 {binding['switchScope']['plans']:,} 条原始轴中未出现显式回切指令。自动动作池不生成此指令。"
   if bound and 'switchScope' in binding and not draft else ''),
 '### 可复核来源',
 '- [上版代码](https://github.com/Max-Sora/silver_palace_lab/tree/4263ac848477862a39f7c7ce11480343b35137ae)和同版本封存的公开 presets 文件。',
 '- [上游时钟与技能基准](https://github.com/AmicBeam/silver_palace_lab/tree/e040aa5753d0ffae660f714b21990d76af95ed1d)及[满层目标调整](https://github.com/AmicBeam/silver_palace_lab/commit/8941688001c26793c401cb329aa8d4fc153bbfed)。',
 '- [脱手期间切回修正](https://github.com/AmicBeam/silver_palace_lab/commit/550311644d03e91289c2c5dc5ed58e1248671151)。按模型，满釜切回仍在施法的队友保留反应釜，切换冷却生效，不能重复发动奇袭。实机边界仍待核对。',
 '- [少年的烦恼条目](https://sp.encore.moe/epiphany/72605115?lang=zh-Hans)与[装备资料](https://sp.csxylic.com/equipment/main/011/)可核对单件说明，多份叠加、覆盖或刷新仍需实机对照。',
 '- 运行步骤、预算和可恢复队列见仓库 docs/JOINT-GEAR.md。'
])
put(target/'联合配装复算报告.md','\n\n'.join(report)+'\n')
put(target/'summary.json',json.dumps(dict(draft=draft,rules=live,coverage=len(groups),scenarios=scenarios,routes=routes,actors=len(actors),comparison=partner,utc=datetime.now(timezone.utc).isoformat()),ensure_ascii=False,indent=1))
print(target, len(partner), 'summaries',scenarios,'scenarios',routes,'routes')

# A one-page local handout. Derived values only, no analytics or external assets.
def column(k, name):
    r=next(i for i in partner if i['key']==k and i['opening']=='满能')
    return f"""<div class="barrow"><div class="title">{html.escape(name)}</div>
      <div class="track"><div style="width:{r['gray']/680*100:.5f}%"></div></div>
      <strong>{r['final']}</strong><span>{r['single']}</span></div>"""
def detail_table():
    out=['<table><thead><tr><th>开局与档位</th><th>旧榜</th><th>新版原装</th><th>同轴联换</th><th>原装重排</th><th>联换重排</th><th>中位差</th></tr></thead><tbody>']
    for r in partner:
        out.append(f"""<tr><td>{r['opening']}　{html.escape(r['profile'])}</td><td>{r['old']}</td><td>{r['stock']}</td>
        <td>{r['gear']}</td><td>{r['stockSearch']}</td><td>{r['final']}</td><td>{r['med']:+,.2f}</td></tr>""")
    return ''.join(out)+'</tbody></table>'
subhead='全量复算' if not draft else '内部样本 · 禁止发布'
doc=f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>白银之城排轴实验室 · V6 复算摘要</title>
<style>
*{{box-sizing:border-box}}html{{font-family:'Microsoft YaHei','Noto Sans CJK SC',sans-serif;font-variant-numeric:tabular-nums;color:#172b49;background:#f0f3f7;line-height:1.56}}
body{{margin:0}}main{{max-width:880px;margin:24px auto;padding:36px 44px;background:#fff}}
header,footer,.legend{{display:flex;justify-content:space-between;gap:8px;align-items:center}}
header{{font-weight:700;color:#23538b;border-bottom:1px solid #b7c5d6;padding-bottom:10px}}header small{{color:#78604b}}
h1{{margin:14px 0 8px;font-size:29px;line-height:1.36;letter-spacing:.01em}}h2{{font-size:18px;margin:18px 0 8px}}
p{{font-size:14px;margin:6px 0}}.lede{{font-size:15px}}
.legend{{margin:12px 0 7px;font-size:12px;color:#626e80}}
.barrow{{display:grid;grid-template-columns:182px 1fr 94px 96px;gap:12px;align-items:center;font-size:14px;line-height:1.4;margin:7px 0}}
.track{{height:10px;background:#244c80;border-radius:6px;overflow:hidden}}.track>div{{height:100%;background:#c47546}}
.barrow>span,.barrow>strong{{text-align:right}}.barrow>span{{color:#6b7480}}
section{{padding:10px 16px;border-left:3px solid #be7943;background:#fcf5eb;margin:12px 0}}
aside{{padding:9px 14px;border-left:3px solid #23538b;background:#eef4fa;margin-top:12px}}aside p{{margin:0;font-size:13px}}
section p{{margin:0;color:#704421}}table{{width:100%;border-collapse:collapse;font-size:13px}}th,td{{text-align:right;white-space:nowrap;padding:4px 8px;border-bottom:1px solid #dfe6ef}}
td:first-child,th:first-child{{text-align:left}}th{{background:#ebf0f6}}td:nth-child(6){{font-weight:bold;color:#174b85}}
.grid{{display:grid;grid-template-columns:1fr 1fr;column-gap:22px}}
footer{{border-top:1px solid #b7c5d6;margin-top:15px;padding-top:9px;color:#435870;font-size:12px}}a{{color:#174b85;text-decoration:underline}}
small{{font-size:12px;color:#526781}}.scroll{{overflow-x:auto}}.cap{{font-size:12px;color:#526781}}
@media(max-width:620px){{main{{margin:0;padding:18px}}.grid{{display:block}}h1{{font-size:22px}}.barrow{{grid-template-columns:1fr 72px 72px;font-size:13px;gap:6px}}
.title{{grid-column:1/-1}}header,footer,.legend{{flex-wrap:wrap}}}}
@page{{size:A4;margin:12mm}}
@media print{{html{{background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}}main{{margin:0;padding:0}}.scroll{{overflow:visible}}
h1{{font-size:25px}}h2{{margin:12px 0 6px;font-size:17px}}.barrow{{margin:6px 0}}
p{{font-size:14px}}section{{margin:12px 0}}.lede{{font-size:15px}}td{{padding-block:5px}}}}
</style><main>
<header>白银之城排轴实验室　/　V6 联合配装<small>{subhead} · 模型对照</small></header>
<h1>同样三名队友，联换配装能改变多少胜负？</h1>
<p class="lede">灰姑娘 0+1 对侦探 2+1，满能 60 秒。新版同预算重排，保留原装时为 <b>{headline['stockSearch']}</b>，允许全队联换后为 <b>{headline['final']}</b>。其中 {headline['gearToD']} 组由灰姑娘胜转为侦探胜，另有 {headline['gearToC']} 组反向变化。</p>
<div class="legend"><span>满能 · 每档 680 组　<span style="color:#a95125">■ 灰姑娘</span>　<span style="color:#244c80">■ 侦探</span></span><span>重排胜负　　　仅一份光环</span></div>
{column('P0','双方 P0 · 四星及以下')}{column('C01-D21','灰 0+1 对侦 2+1')}{column('C01-D01','双方 0+1')}
<section><p><b>有 {headline['shift']} 组对同名光环叠加敏感。</b> 在 0+1 对 2+1 档保持胜出装备与按键不变，只留一份光环，胜负为 <b style="white-space:nowrap">{headline['single']}</b>。多本《少年的烦恼》能否按模型叠加仍缺实机证据。这个对照未重新选装。</p></section>
<h2>哪一步改变了排名</h2>
<div class="scroll">{detail_table()}</div>
<p class="cap">每格先列灰姑娘，后列侦探。双方各取自己的较高手法分。中位差为联换重排后逐组“灰姑娘减侦探”的团队 DPS 中位数。不同档位有重复队友，样本量不相加。</p>
<div class="grid">
<div><h2>哪些改动会影响 DPS</h2><p>新时钟和动作约束改变了可用输入。法索点按、短蓄、满蓄分开结算。侦探回切后需满足连段时间窗。四人配装按团队总伤评分，保留单换降分的分支。</p>
<p><a href="{sample}">侦探 54 步样本</a>的团队 DPS 从 {dps(cur[0]['总伤'])} 升至 <b>{dps(cur[3]['总伤'])}</b>。仅换行装为 {dps(cur[2]['总伤'])}，仅换启示为 {dps(cur[1]['总伤'])}。</p></div>
<div><h2>界面变化和实测范围</h2><p>首页保留原装。玩家可选同轴联换与联换重排，点击成员试穿和还原。预设栏、字号、单项列表排序和分步教学不改变伤害。</p><p>共 {fmt(scenarios)} 个主控场景、{fmt(routes)} 条起始轴。转制和原生分档。有限搜索只说明在本轮候选中找到的结果。时点、后台刷新和重复光环待实机复核。</p></div>
</div>
{timing_panel}
<footer><a href="https://sp.soramax.xyz/?compare=C01-D21">sp.soramax.xyz　查看同队友对照</a><small>玩家自制 · 非官方　/　规则 {live[:12]}</small></footer>
</main></html>"""
put(target/'合作方一页摘要.html',doc)
