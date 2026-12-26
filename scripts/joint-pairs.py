"""Paired audit of the three published comparisons plus a separate legacy-loadout stratum.
No forward-filling, no zero for unavailable axes. All decisions use raw damage over the same 600 ticks.
python scripts/joint-pairs.py <work> <approved-preset-dir> [--interim] [--zero]
"""
from pathlib import Path
from collections import Counter,defaultdict
from statistics import median
from itertools import combinations
import sys,hashlib,csv,gzip,json
root,old=map(Path,sys.argv[1:3])
interim='--interim'in sys.argv
zero='--zero'in sys.argv
stages=('old','exact','repair','cold','warm','stock','fixed','stockOnly','jointOnly','stockRe','jointRe','higher')
label=dict(zip(stages,'原版 实际原时点 衔接修复 独立搜索 续排搜索 原装定轴 联换定轴 原装独搜 联换独搜 原装重排 联换重排 重排保优'.split()))
press={'r':'常规','a':'仅进阶','best':'两轴取高'}
titles={'1001':'侦探','1501':'灰姑娘'}
read=lambda p:json.loads(gzip.decompress(p.read_bytes())if p.suffix in ('.bin','.gz')else p.read_bytes())
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
m=read(Path((root/'gear.path').read_text().strip()))
base=read(old/'home.json')
assert m['oldRules']==base['rules'] and m['oldVersion']==base['version']
out=root/'reports'/m['version']/('interim'if interim else 'paired')/('zero' if zero else 'full')
out.mkdir(parents=True,exist_ok=True)
def write(file,rows):
    s=out/(file+'.csv');temp=s.with_suffix('.tmp')
    with temp.open('w',encoding='utf-8-sig',newline='')as f:
        w=csv.DictWriter(f,list(dict.fromkeys(k for r in rows for k in r)))
        w.writeheader();w.writerows(rows)
    temp.replace(s)
def score(v):
    if not v:return
    x=v.get('score')
    if x:return x['damage']
    return v.get('damage')
def highest(values):
    return max((v for v in values if v is not None),default=None)
def route_values(values):
    return {'r':values[0] if values else None,'a':values[1]if len(values)>1 else None,'best':highest(values)}
def dps(n):return None if n is None else round(n/60,6)
def changes(start,edits):
    log=[]
    for k,p in edits.items():
        b=start[int(k)]
        def fmt(v):
            if isinstance(v,list):return '/'.join(fmt(t)for t in v)
            if isinstance(v,dict)and'id'in v:return str(v['id'])+'@'+str(v.get('level'))
            return str(v)
        for kind,field in [('动机','motiveId'),('行装','gearIds'),('启示','revelationId'),('附记','revelationResearch')]:
            if field in p and b.get(field)!=p[field]:
                log.append(b['characterId']+kind+fmt(b.get(field))+'→'+fmt(p[field]))
    return '；'.join(log)
cache={}
groups=set()
def collect(group):
    if group in cache:return cache[group]
    gr=base['groups'][group]
    assert gr['opening']==(0 if zero else 100)
    teamRows={}; groups.add(group)
    for task in m['blocks']:
        if task['group']!=group:continue
        k=task['key'];original=old/'roster'/(k+'.bin')
        assert digest(original)==k
        oldset={r['id']:r for r in read(original)['rows']}
        parts=[]
        for kind,engine,v in [('axes',m['axisEngine'],m['axisVersion']),('gear',m['gearEngine'],m['version'])]:
            path=root/kind/engine/(k+'.gz')
            if not path.exists():
                assert interim,'Missing '+str(path)
                parts.append({});continue
            obj=read(path)
            assert obj['key']==k and obj['version']==v
            all_rows={r['id']:r for r in obj['rows']}
            assert oldset.keys()==all_rows.keys()
            parts.append(all_rows)
        axes,gears=parts
        for ident,source in oldset.items():
            oldPlans=source['plans']; f=oldPlans[0]['file'];driver=f['driver'];input=f['input'];actor=input['team'][driver]['characterId']
            assert actor in titles and input['totalSeconds']==60 and input['enemyId']=='standard_boss_80'
            key=tuple(sorted(b['characterId']for b in input['team']if b['slot']!=driver))
            if any(t in key for t in titles):continue
            assert len(key)==3 and key not in teamRows
            row={'id':ident,'who':actor,'key':key,'group':gr['slug'],'old':route_values([p['row']['damage']for p in oldPlans]),
                'oldCount':len(oldPlans),'oldIssues':[],'repairMethods':[],'methods':[],'diff':[],'pick':[],'inputs':input['team'],'originalKeys':[p['file']['key']for p in oldPlans]}
            teamRows[key]=row
            if ident not in axes:continue
            a=axes[ident]
            assert a['calls']==2*m['offline']
            exact=a['exact']
            assert all(x['old']==o['row']['damage']for x,o in zip(exact,oldPlans))
            row['exact']=route_values([x.get('damage') if x['eligible']else None for x in exact])
            row['oldIssues']=[x.get('issue') or ({} if x['eligible'] else {'message':'不满足站场或参与条件'})for x in exact]
            row['repair']=route_values([x.get('damage')for x in a['repairs'][:len(exact)]])
            row['repairMethods']=a['repairs']
            for x in ('cold','warm'):row[x]={'best':a[x].get('damage')}
            row['methods']=[p['row']['method']for p in a['plans']]
            row['keys']=[p['file']['key']for p in a['plans']]
            row['stock']=route_values([p['row']['damage']for p in a['plans']])
            row['extra']=a.get('fallback',{}).get('calls',0)
            row['tries']=sum(item['calls']for item in a['repairs'])
            if ident not in gears:continue
            values=defaultdict(list)
            assert len(a['plans'])==len(gears[ident]['plans'])
            for axis,j in zip(a['plans'],gears[ident]['plans']):
                assert axis['file']['key']==j['key'] and axis['row']['damage']==score(j['paired']['runs'][0]['grid'][0])
                same=j['team']['score']['damage']
                assert j['paired']['seed']==m['seed'] and j['paired']['budget']==m['replan']
                runs=j['paired']['runs']
                assert same==score(runs[1]['grid'][0]) and all(run['calls']==m['replan']for run in runs)
                both=[score(run['grid'][run['selected']])for run in runs]
                assert both[1]>=same>=axis['row']['damage'] and max(both)==both[j['pick']]
                values['fixed'].append(same)
                for i,t in enumerate(['stock','joint']):
                    values[t+'Only'].append(runs[i].get('independent'))
                    values[t+'Re'].append(both[i])
                values['higher'].append(max(both))
                row['pick'].append(('原装','联换')[j['pick']]+str(runs[j['pick']]['selected']))
                edits=j.get('finish',{}).get('byAxis',{}).get(str(runs[1]['selected']),j['team']['edits'])
                row['diff'].append(changes(input['team'],edits) if j['pick'] else '保留原装')
            row.update({t:route_values(v)for t,v in values.items()})
    assert len(teamRows)==680 and set(teamRows)==set(combinations(sorted(set(base['pool'])-titles.keys()),3))
    cache[group]=teamRows
    return teamRows
def val(row,stage,kind='best'):return row.get(stage,{}).get(kind)
def winner(c,d):
    if c is None or d is None:return '缺'
    return '灰' if c>d else '侦' if d>c else '平'
def details(row):
    def route(stage):return int(val(row,stage,'a')is not None and (val(row,stage,'r')is None or val(row,stage,'a')>val(row,stage,'r')))
    ind=route('higher')
    return {'条件':row['group'],'编号':row['id'],'原常规首断':str(row['oldIssues'][0]or'')if row['oldIssues']else'',
        '原进阶首断':str(row['oldIssues'][1]or'')if len(row['oldIssues'])>1 else'',
        '旧轴数量':row['oldCount'],'失效或不入围数':sum(bool(t)for t in row['oldIssues']),
        '新原装入选方式':'/'.join(row['methods']),'修复尝试数':row.get('tries'),'补救预算':row.get('extra'),
        '新原装取高入口':('常规','进阶')[route('stock')] if row['methods']else'',
        '重排保优入口':('常规','进阶')[ind] if row['pick']else'',
        '重排取装与轴号':row['pick'][ind]if row['pick']else'',
        '该入口试换项':row['diff'][ind]if row['diff']else'',
        '参与轴指纹':';'.join(row.get('keys',[])),'旧轴指纹':';'.join(row['originalKeys'])}
def change(c,d):
    valid=[]
    for stage in ['old','stock','fixed','higher']:
        x=val(c,stage);y=val(d,stage)
        if x is not None and y is not None:valid.append((stage,x-y))
    result=[]
    for (a,b),(name,now)in zip(valid,valid[1:]):
        if (b>0)-(b<0)==(now>0)-(now<0):continue
        cause={'stock':'新规则原时点'if val(c,'exact')==val(c,'stock')and val(d,'exact')==val(d,'stock')else'规则与衔接修复或重新搜索',
            'fixed':'同轴全队配装','higher':'双方同预算重排'}[name]
        cdelta=dps(val(c,name)-val(c,a));ddelta=dps(val(d,name)-val(d,a))
        result.append(f'{cause}（灰{cdelta:+.2f}，侦{ddelta:+.2f}）')
    return '；'.join(result)
def serialize(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
summary=[];breaks=[];inputs=[]
conditions=[('P0',16,40),('C01-D21',4,0),('C01-D01',4,2),('archive-C01-D21',15,14)]
lookup={(g['slug'],g['opening']):i for i,g in enumerate(base['groups'])}
if zero:conditions=[(n,lookup[base['groups'][c]['slug'],0],lookup[base['groups'][d]['slug'],0])for n,c,d in conditions]
for name,ci,di in conditions:
    C,D=collect(ci),collect(di)
    assert C.keys()==D.keys()
    pairs=[]
    for key in sorted(C):
        c,d=C[key],D[key]
        assert c['who']=='1501'and d['who']=='1001'
        r={'条件':name,'开局':0 if zero else 100,'队友':'/'.join(key),'法索':int('1003'in key)}
        for title,row in [('灰',c),('侦',d)]:r.update({title+k:v for k,v in details(row).items()})
        r['翻转阶段与边际']=change(c,d)
        for stage in stages:
            for kind,axis in press.items():
                if kind!='best'and stage in ('cold','warm'):continue
                x=val(c,stage,kind);y=val(d,stage,kind)
                prefix=label[stage]+axis
                r[prefix+'灰DPS']=dps(x);r[prefix+'侦DPS']=dps(y)
                r[prefix+'灰减侦']=None if None in (x,y)else dps(x-y)
                r[prefix+'胜方']=winner(x,y)
        pairs.append(r)
    write(name,pairs)
    write(name+'-翻转',[r for r in pairs if r['翻转阶段与边际']]or[{'翻转阶段与边际':'尚无翻转'}])
    for scope,keys in [('全体',list(C)),('含法索',[k for k in C if '1003'in k]),('无法索',[k for k in C if '1003'not in k])]:
        assert len(keys)=={'全体':680,'含法索':120,'无法索':560}[scope]
        for kind,axis in press.items():
            for stage in stages:
                if kind!='best'and stage in ('cold','warm'):continue
                values=[(val(C[k],stage,kind),val(D[k],stage,kind))for k in keys]
                ct=Counter(winner(x,y)for x,y in values)
                ds=[x-y for x,y in values if x!=None and y!=None]
                summary.append({'条件':name,'开局':0 if zero else 100,'分组':scope,'轴':axis,'指标':label[stage],
                    '灰胜':ct['灰'],'侦胜':ct['侦'],'平':ct['平'],'有效':len(ds),'缺失或失效':ct['缺'],
                    '灰缺':sum(x is None for x,y in values),'侦缺':sum(y is None for x,y in values),
                    '灰减侦中位DPS':round(median(ds)/60,4)if ds else None})
    print(name,[(r['指标'],r['灰胜'],r['侦胜'],r['有效'],r['灰减侦中位DPS'])for r in summary if r['条件']==name and r['分组']=='全体'and r['轴']=='两轴取高'and r['指标']in['原版','实际原时点','原装定轴','联换定轴','重排保优']])
for group,teams in cache.items():
    for k,row in teams.items():
        inputs.append({'条件':row['group'],'开局':0 if zero else 100,'队友':'/'.join(k),'编号':row['id'],
            '原装配置':serialize(row['inputs']),'修复':serialize(row['repairMethods']),'原版本':m['oldRules'],'新版本':m['rules']})
        for i,item in enumerate(row['oldIssues']):
            if item:breaks.append({'条件':row['group'],'编号':row['id'],'轴':('常规','进阶')[i],**item})
write('分组统计',summary);write('原装与修复',inputs);write('原轴异常',breaks)
if not interim:
    assert all(row['有效']==680 for row in summary if row['分组']=='全体'and row['轴']=='两轴取高' and row['指标']in ('原装定轴','联换定轴','原装重排','联换重排','重排保优'))
(out/'summary.json').write_text(serialize(summary),'utf8')
