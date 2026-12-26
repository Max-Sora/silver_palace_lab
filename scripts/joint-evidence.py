"""Reconstruct old vs new, exact vs fast and input controls from the actual run.
No scores inserted into the web build. Decimal formatting happens only at export.
"""
from pathlib import Path
from collections import Counter,defaultdict
from decimal import Decimal, ROUND_HALF_UP
import json,csv,hashlib,gzip,sys,math
from itertools import product

root=Path(sys.argv[1])
read=lambda p:json.loads(p.read_bytes())
serialize=lambda obj:json.dumps(obj,ensure_ascii=False,separators=(',',':'),sort_keys=True)
digest=lambda o:hashlib.sha256(serialize(o).encode()).hexdigest()
m=read(Path((root/'gear.path').read_text().strip()))
dest=root/'reports'/m['version']/'evidence'
dest.mkdir(exist_ok=True,parents=True)
data=Path('packages/engine/src/data')
web=Path('apps/web/src/data')
actors={r['id']:r['name']for r in read(data/'release-roster.json')}
actors.update({'1001':'侦探（雾宁）','1501':'灰姑娘（厄什栗）'})
equips=read(data/'release-equipment.json')
suits={v['id']:v['name']for v in read(data/'release-suits.json')}
pieces={v[0]:v for v in equips['gear']}
origins=read(web/'gearOrigins.json')
titles={v[0]:v[2]for v in equips['revelations']}
books=read(web/'archiveBooks.json')
for k,v in books.items():titles[k]=titles[v['base']]
motives={v['id']:v['name']for v in read(data/'release-motives.json')['items']}
def title(ids):
    counts=Counter(pieces[i][3]for i in ids)
    if len(counts)==1:return suits[pieces[ids[0]][3]]+'四件'
    big,count=counts.most_common()[0]
    if count==3:return suits[big]+'三件＋'+next(pieces[i][1]for i in ids if pieces[i][3]!=big)
    return '＋'.join(suits[k]+str(n)for k,n in counts.items())
def classes(ids):
    actual=[pieces[s]for s in ids]
    assert [v[2]for v in actual]==[1,2,3,4] and all(r[5]==5 and r[4]==70 for r in actual)
    label=actual[0][3] if len(set(r[3]for r in actual))==1 else '_'
    return (label,tuple(serialize(v[6:])for v in actual))
def to_dps(n):
    if n is None:return ''
    return str((Decimal(int(n))/60).quantize(Decimal('.01'),rounding=ROUND_HALF_UP))
def pct(a,b):
    return '' if not b or a is None else format((a/b-1)*100,'.4f')
def export(name,rows,compress=False):
    p=dest/(name+'.csv'+('.gz' if compress else ''))
    t=p.with_suffix('.part')
    opener=gzip.open if compress else open
    with opener(t,'wt',encoding='utf-8-sig',newline='') as f:
        it=iter(rows)
        a=next(it)
        w=csv.DictWriter(f,fieldnames=list(a))
        w.writeheader();w.writerow(a);w.writerows(it)
    t.replace(p)
def key(r):
    p=r['patch']
    return classes(p['gearIds']),p['revelationId']
def proof(row):
    if not row:return None
    return row.get('damage')
def why(row):
    reason=row.get('failure')or row.get('error')or''
    return serialize(reason) if isinstance(reason,dict) else reason
def exact():
    old=read(root/'samples.json')
    fresh=read(root/'basis.json')
    ref=read(root/'native-profile/basis.json')
    validate={item['i']:item for item in read(root/'validate-report.json')}
    assert len(old)==len(fresh)==len(validate)==24 and len(ref)==21
    groups=defaultdict(list)
    pool=[[origins['items'][str(i)][str(s)]for i in range(1,17)]for s in range(1,5)]
    for v in product(*pool):groups[classes(v)].append(v)
    assert len(groups)==178 and sum(len(g) for g in groups.values())==65536
    assert len([label for label,_ in groups if label!='_'])==16
    def combinations():
        for n,(c,vs)in enumerate(groups.items()):
            ids=vs[0]
            srcs=[{s[slot] for s in vs}for slot in range(4)]
            def names(items):return '、'.join(k+' '+pieces[k][1]for k in sorted(items))
            yield {'类':n,'套装':suits[c[0]] if c[0]!='_'else'混搭无四件','实际组合数':len(vs),'示例':title(ids),
                   '头部':names(srcs[0]),'项链':names(srcs[1]),'副武器':names(srcs[2]),'饰品':names(srcs[3]),'有效属性指纹':digest(c)}
    export('equivalence-classes',combinations())
    def drops():
        for row in pool:
            for k in row:
                x=pieces[k]
                yield {'编号':k,'名称':x[1],'品质':x[5],'装备等级':x[4],'精炼':0,'套装':suits[x[3]],'获取':serialize(origins['dungeons'].get(x[3],[])),'属性':serialize(x[6:])}
    export('outfit-origins',drops())
    overview=[];leaders=[];controls=[];inputs=[];all_rows=[];issues=[];failure=Counter()
    for mode,rows,src in [('旧榜原时点',old,root/'oldmatrix'),('新版修复样本',fresh,root/'basismatrix'),
                           ('原生研究样本',ref,root/'native-profile/basismatrix')]:
        for i,s in enumerate(rows):
            mtx=read(src/(str(i)+'.json'))
            entries=mtx['entries']
            plan=s['p']['file'];inp=plan['input']
            actor=inp['team'][plan['driver']]
            member=actor['characterId']
            family=actors[member]
            new=mode=='新版修复样本'
            legacy=mode=='旧榜原时点'
            control=mode=='原生研究样本'
            assert mtx['id']==s['id'] and len(entries)==5162
            assert inp['totalSeconds']==60
            if legacy:assert mtx['base']==s['p']['row']['damage']
            if new:assert mtx['base']==s['valid'] and mtx['id']==old[i]['id']
            common={'样本':i+1,'口径':mode,'主控':family,'角色ID':member,'潜能':actor['constellation'],'来源档':s['slug'],'样本编号':s['id']}
            book=actor['revelationId']
            actual=actor.get('gearIds')or[origins['items'][str(actor['suitId'])][str(n)]for n in range(1,5)]
            assert all(v==0 for v in (actor.get('gearRefinements')or{}).values())
            stock=classes(actual)
            grid={key(row):row for row in entries}
            assert len(grid)==5162
            by_book=defaultdict(list)
            for x in entries:
                by_book[x['patch']['revelationId']].append(x)
            assert len(by_book)==29 and all(len(v)==178 for v in by_book.values())
            allowed=[r for r in entries if 'damage'in r]
            assert allowed
            winner=allowed[0]
            base=mtx['base']
            assert winner['damage']==max(x['damage']for x in allowed)
            assert grid.get((stock,book),{'damage':base})['damage']==base
            cls,bid=key(winner)
            a,b=grid.get((cls,book),{}),grid.get((stock,bid),{})
            validA=[e for e in allowed if e['patch']['revelationId']==book]
            validB=[e for e in allowed if classes(e['patch']['gearIds'])==stock]
            amax=max([r['damage'] for r in validA]+[base])
            bmax=max([r['damage'] for r in validB]+[base])
            lead=winner['damage']
            fast=validate[i]['driver'] if new else None
            raw_fast=fast['cross']['score']['damage'] if fast else None
            if new:assert lead==validate[i]['exact']and raw_fast<=lead
            fail=Counter(why(r)for r in entries if 'damage'not in r)
            for message,count in fail.items():
                assert message
                issues.append({**common,'原因':message,'个数':count})
                failure[mode]+=count
            orig=old[i]['p']['file']['input']if not control else inp
            assert control or inp['team']==orig['team']
            leader_ids=winner['patch']['gearIds']
            overview.append({**common,'请求数':len(entries),'通过数':len(allowed),'失败数':len(entries)-len(allowed),
                '等价件加验':mtx['checks'],'矩阵耗时毫秒':round(mtx['elapsed'],2),
                '原装总伤':base,'原装DPS':to_dps(base),'原启示':titles.get(book,book),'原搭配':title(actual),
                '只换行装最高DPS':to_dps(amax),'只换书最高DPS':to_dps(bmax),
                '胜出行装单换DPS':to_dps(proof(a)),'胜出启示单换DPS':to_dps(proof(b)),
                '行装单换异常':why(a),'书单换异常':why(b),
                '两项齐换总伤':lead,'两项齐换DPS':to_dps(lead),'联换增幅百分比':pct(lead,base),
                '胜出启示':titles[bid],'启示ID':bid,'记录等级':books.get(bid,{}).get('level',1),
                '胜出行装':title(leader_ids),'四件ID':'/'.join(leader_ids),
                '行装等价组计数':len(groups[cls]),'最佳团队直伤':winner['direct'],'最佳团队谐振':lead-winner['direct'],
                '本人DPS':to_dps(winner.get('own')),'单项漏选':lead>max(amax,bmax),
                '两项单换都跌但合换提高':a.get('damage')is not None and b.get('damage')is not None and max(a['damage'],b['damage'])<base<lead,
                '快速两项总伤':raw_fast,'快速漏值':lead-raw_fast if fast else None,
                '快速含动机附记团队DPS':to_dps(fast['winner']['score']['damage'])if fast else '',
                '实际按键数':len(inp['steps']),'原时点与动作完整保留':inp['steps']==orig['steps'] if new else '',
                '改动记录':serialize(s.get('edits',[]))})
            inputs.append({**common,'规则':m['oldRules' if legacy else 'rules'],'目标':inp['enemyId'],'时长':inp['totalSeconds'],
                '操作数量':len(inp['steps']),'主控槽':plan['driver'],'动机':motives.get(actor.get('motiveId'),actor.get('motiveId')),
                '共感':actor.get('motiveRefinement'),'时钟与开局':serialize(inp['rotationSettings']),'配装':serialize(inp['team']),
                '动作':serialize(inp['steps']),'输入指纹':digest(inp),'块':s.get('block'),'源档案键':s.get('id')})
            for ident,rs in by_book.items():
                legal=[e for e in rs if 'damage'in e]
                best=legal[0] if legal else None
                full=next((r for r in legal if r['patch']['suitId']),None)
                mix=next((r for r in legal if not r['patch']['suitId']),None)
                leaders.append({**common,'启示':titles[ident],'编号':ident,'允许的行装':len(legal),'无效行装':178-len(legal),
                        '最高DPS':to_dps(proof(best)),'最高整套DPS':to_dps(proof(full)),'最高混搭DPS':to_dps(proof(mix)),
                        '首选行装':title(best['patch']['gearIds']) if best else '','首选四件':serialize(best['patch']['gearIds']) if best else '',
                        '同分替换槽位':serialize(best.get('alternatives',[]))if best else '',
                        '获取条件':books.get(ident,{}).get('source','原生掉落待核')})
            if i<5 and not control:
                for r in entries:
                    patch=r['patch'];dmg=r.get('damage')
                    all_rows.append({**common,'启示':titles[patch['revelationId']],'启示ID':patch['revelationId'],'行装分组':r['key'],
                        '四件':title(patch['gearIds']),'四件ID':'/'.join(patch['gearIds']),'总伤':dmg,'DPS':to_dps(dmg),
                        '直伤':r.get('direct'),'谐振':(dmg-r['direct'])if dmg is not None else None,
                        '本人总伤':r.get('own'),'原装增幅百分比':pct(dmg,base),'未计分原因':why(r)})
            if i==1 and not control:
                for bid,ids in [(book,actual),('72605095',actual),(book,['71705011','71705012','71705013','71705064']),
                     *[('72605095',['71705011','71705012','71705013',a])for a in ['71705064','71705134','71705104','71705014']],
                     ('72805215',actual),('72805195',actual)]:
                    r=grid[classes(ids),bid];d=proof(r)
                    controls.append({'口径':mode,'启示':titles[bid],'ID':bid,'行装':title(ids),'实际四件':'/'.join(ids),
                            '等价组':r['key'],'团队DPS':to_dps(d),'增幅百分比':pct(d,base),'总伤':d,
                            '直伤':r.get('direct'),'谐振':(d-r['direct'])if d is not None else None,'异常':why(r)})
    assert len(all_rows)==51620 and len(overview)==69
    export('samples-all',overview);export('five-teams',[x for x in overview if x['样本']<=5 and x['口径']!='原生研究样本'])
    export('detective-d21',controls);export('by-book',leaders);export('excluded',issues)
    export('matrix-five',all_rows,True);export('inputs',inputs)
    print('exact controls',len(controls),'teams',len(overview),'by-book',len(leaders),'excluded',dict(failure))
    print('calibration missing',sum(r['快速漏值']!=0 for r in overview if r['口径']=='新版修复样本'))
    print('missed by single',Counter(r['口径']for r in overview if r['单项漏选']))
    (dest/'samples-all.json').write_text(json.dumps(overview,ensure_ascii=False,indent=1),'utf8')

def firtho():
    f=read(root/'firtho-results.json')
    assert f['rules']==m['rules'] and f['previous']==m['oldRules']
    rows=[];event_rows=[]
    for r in f['out']:
        summary=r.get('summary')or {}
        issue=r.get('issue')or {}
        steps=r.get('steps')or []
        step=issue.get('step')if isinstance(issue,dict)else None
        where=steps[step-1]if step and 0<step<=len(steps)else {}
        base={'样本':r['label'],'档案键':r['id'],'口径':r['kind'],'操作':r['action']}
        d=summary.get('totalDamage')
        if d is not None:
            assert summary['totalTicks']==600 and not issue
        used=[e['id']for e in r.get('events')or [] if e['id'].startswith('1003_10032')]
        rows.append({**base,'规则':f['previous']if r['kind']=='旧版原时点'else f['rules'],
            '通过合法重放':d is not None,'四人参与和站场满足新版门槛':r.get('eligible') if d is not None else None,
            '首处异常':issue.get('message')if isinstance(issue,dict)else issue,'第几步':step,'异常动作':where.get('actionId'),
            '输入时点tick':where.get('startTick'),'总伤':d,'DPS':to_dps(d),'直伤':summary.get('directDamage'),
            '谐振':summary.get('resonanceDamage'),'谐振次数':summary.get('resonanceCount'),'轴实际执行的法索E':serialize(used),
            '修复或搜索修改':serialize(r.get('edits',[])),'调用次数':serialize(r.get('calls'))})
        for e in r.get('events')or[]:
            event_rows.append({**base,'轴合法':d is not None,'事件序号':e['i'],'角色':actors[r['team'][e['slot']]],
                '动作':e['id'],'起始tick':e['tick'],'结束tick':e.get('end'),'入手反应釜':e.get('pre'),
                '反应釜':e.get('reactor'),'反应釜扣费':serialize(e.get('pay')),'起手绝技':e.get('ult0'),'绝技':e.get('ult'),
                '增益':serialize(e.get('buffs')),'直伤包':serialize(e.get('hits')),'事件伤害':e.get('dmg'),
                '告警':serialize(e.get('warnings'))})
    export('firtho-controls',rows)
    export('firtho-events',event_rows)
    assert read(root/'compare-e040aa5.json')==read(root/'compare-new.json')
    isolated=[]
    for tag in ['4263ac8','e040aa5','new']:
        for r in read(root/('compare-'+tag+'.json')):
            assert not r['warnings']
            a,b,c,d=r['reactor']
            isolated.append({'来源':tag,'动作':r['id'],'重叠队友':r['overlap'],'潜能':r['potential'],'时长tick':r['duration'],
                '首击tick':r['hit'],'可衔接tick':r.get('detach'),'反应釜起手':a,'首击前':b,'首击':c,'首击后':d,
                '扣血时刻':serialize(r.get('cost',[])),'治疗时刻':serialize(r.get('heal',[])),
                '针剂叠层与效果':serialize(r['buffs']),'伤害包':serialize(r['direct'])})
    assert len(isolated)==72
    export('firtho-timing',isolated)
    print('isolated',len(isolated),'controls',len(rows),'events',len(event_rows))
    for name in ['rules.csv','summary.json']:
        (dest/('upstream-'+name)).write_bytes((root/'diff'/name).read_bytes())
    for name in ['firtho-results.json','throughput.json','validate-report.json']:
        (dest/(name+'.gz')).write_bytes(gzip.compress((root/name).read_bytes(),mtime=0))

if __name__=='__main__':
    firtho()
    exact()
