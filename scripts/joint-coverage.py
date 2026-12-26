"""Aggregate archived and native layers independently. Restore from complete profile checkpoints.
python scripts/joint-coverage.py <work> <frozen presets> [--partial]
The detailed file has one row per member of each eligible route, not unique teams.
"""
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from functools import lru_cache
import sys,json,gzip,csv,hashlib,io
z,presets=map(Path,sys.argv[1:3])
partial='--partial'in sys.argv
def read(f):
    return json.loads(gzip.decompress(f.read_bytes()) if f.suffix=='.gz' else f.read_bytes())
def write(f,b):
    tmp=f.with_suffix(f.suffix+'.tmp')
    tmp.write_bytes(b)
    tmp.replace(f)
def writecsv(f,rows):
    s=io.StringIO(newline='')
    if rows:
        w=csv.DictWriter(s,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    write(f,s.getvalue().encode('utf-8-sig'))
def record(f,o):
    write(f,json.dumps(o,ensure_ascii=False).encode())
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def manifest(job):return read(Path((z/(job+'.path')).read_text().strip()))
a,g,e=map(manifest,('axes','gear','extra'))
assert g['axisVersion']==e['axisVersion']==a['version']
old=read(presets/'home.json')
assert old['version']==a['oldVersion'] and old['rules']==a['oldRules']
rev=hashlib.sha256((sha(Path(__file__))+g['version']+e['version']).encode()).hexdigest()
root=z/'reports'/g['version']/('all-progress' if partial else 'all')
cache=z/'tabulated'/rev
for path in [root,cache]:path.mkdir(exist_ok=True,parents=True)
data=Path('packages/engine/src/data')
names={r['id']:r['name']for r in read(data/'release-roster.json')}
names.update({'1001':'侦探（雾宁）','1002':'侦探（海基）','1501':'灰姑娘（厄什栗）'})
equipment=read(data/'release-equipment.json')
suits={r['id']:r['name']for r in read(data/'release-suits.json')}
pieces={r[0]:r for r in equipment['gear']}
motives={r['id']:r['name']for r in read(data/'release-motives.json')['items']}
books={r[0]:r[2]for r in equipment['revelations']}
for k,r in read(Path('apps/web/src/data/archiveBooks.json')).items():books[k]=books[r['base']]
noteTitles=dict(zip('flatHp flatAtk flatDef hpPct atkPct defPct critRate critDmg basicDmg chargeDmg skillDmg ultDmg chainDmg stunDmgBonus ampRate ampMult basicLevel skillLevel ultimateLevel chainLevel allSkillLevels ultChargeEff'.split(),
    '生命 攻击 防御 生命% 攻击% 防御% 暴击 暴伤 普攻增伤 蓄力增伤 战技增伤 绝技增伤 奇袭增伤 破势增伤 谐振暴击 谐振暴伤 普攻等级 战技等级 绝技等级 奇袭等级 全技能等级 绝技准备效率'.split()))
assert set(noteTitles)==set(equipment['enchantments'])
def note(m):
    return '/'.join(noteTitles[f['id']]+('+'+str(f['level'])if f['level']else'·基础') for f in (m.get('revelationResearch')or[])if f)or '无'
@lru_cache(None)
def title(items):
    if not items:return '无'
    c=Counter(pieces[i][3]for i in items)
    if len(c)==1:return suits[pieces[items[0]][3]]+'四件'
    big,count=c.most_common()[0]
    if count==3:return suits[big]+'三件＋'+next(pieces[i][1]for i in items if pieces[i][3]!=big)
    return '＋'.join(suits[k]+str(n)for k,n in c.items())
def suit(m):return title(tuple(m.get('gearIds')or []))
def motive(m):
    k=m.get('motiveId')
    return (motives[k]+' R'+str(m['motiveRefinement']))if k else '无'
def book(m):return books.get(m.get('revelationId'),'无')
def dps(v):return '' if v is None else f'{v/60:.2f}'
def describe(m):
    return '｜'.join([motive(m),suit(m),book(m),note(m)])
def ids(m):
    return ';'.join([str(m.get('motiveId')or''),','.join(m.get('gearIds')or[]),str(m.get('revelationId')or''),','.join(f['id']+'+'+str(f['level'])for f in (m.get('revelationResearch')or[]) if f)])
def dmg(info,field):
    return (info.get(field)or{}).get('score',{}).get('damage')
def score(results):
    i=results['pick']
    ran=results['paired']['runs'][i]
    return ran['grid'][ran['selected']]['score']
def one(i,batches,axdir,jdir,m):
    key=cache/('%03d.json'%i)
    detail=key.with_suffix('.csv.gz')
    if key.exists()and detail.exists():
        item=read(key)
        if item['sha']==sha(detail):return item
    gr=old['groups'][i]
    scope='实装转制'if i<68 else '原生研究'
    tally=Counter()
    actors=defaultdict(Counter)
    top=defaultdict(lambda:defaultdict(Counter))
    problems=Counter()
    table=[]
    tmp=detail.with_suffix('.tmp')
    with gzip.open(tmp,'wt',encoding='utf-8-sig',newline='',compresslevel=3)as fo:
        w=csv.writer(fo)
        w.writerow('阵容编号,轴,输入指纹,队员槽位,角色,潜能,身份,原装,原装ID,原装DPS,单人联合最高,只换行装,只换书或合法附记,行装加启示,入围换动机项,入围换附记项,团队同轴所用配装,联合ID,同轴团队DPS,重排保优DPS,重排取装,原装本人DPS,同轴本人DPS,重排本人DPS,重排保优实际配装,重排保优实际ID,单人尝试项,通过,断轴,资格拒绝,等价命中,复核'.split(','))
        for b in batches:
            f=b['key']+'.gz'
            x,y=read(axdir/f),read(jdir/f)
            assert x['key']==y['key']==b['key'] and x['version']==a['version'] and y['version']==m['version']
            assert len(x['rows'])==len(y['rows'])
            tally['axis_ms']+=x['ms']
            for field in ['tests','legal','validated','ms','unique','replan']:
                tally['gear_'+field]+=y['stats'][field]
            screen=y.get('screen',{})
            assert bool(screen)==bool(m.get('previous'))
            if screen:
                assert screen['plans']==y['initial']['plans']==y['finish']['plans']
                assert screen['scans']>=screen['valid'] and screen['extraTests']>=screen['extraLegal']
                assert screen['reruns']==2*m['replan']*screen['fixed']
            for field,label in [('plans','补选轴数'),('scans','补选比较'),('valid','补选有效'),('leaders','主控重新配装'),
                                ('allies','队友重新配装'),('extraTests','补选单人尝试'),('extraLegal','补选单人合法'),
                                ('reruns','补选重排调用'),('checks','补选新增还原'),('validChecks','补选新增还原有效'),
                                ('retained','保留前轮配装列'),('fixed','补选同轴提升'),('paired','补选重排提升')]:
                tally[label]+=screen.get(field,0)
            for field,label in [('checks','首次还原试验'),('valid','首次还原有效'),('fixed','首次还原同轴提升'),('paired','首次还原重排提升')]:
                tally[label]+=y.get('initial',y.get('finish',{})).get(field,0)
            for p,q in zip(x['rows'],y['rows']):
                assert p['id']==q['id']and len(p['plans'])==len(q['plans'])>0
                orig=p['exact']
                tally.update({'scenarios':1,'old':len(orig),'oldBlocked':sum(bool(o.get('issue'))for o in orig),
                    'oldUnqualified':sum(not o['eligible'] and not o.get('issue')for o in orig),
                    'oldEligible':sum(o['eligible']for o in orig),'routes':len(p['plans']),'extraRoute':int(len(p['plans'])==2),
                    'cold':p['cold']['calls'],'warm':p['warm']['calls'],'firstAid':p.get('fallback',{}).get('calls',0),
                    'repair':sum(v['calls']for v in p['repairs'])})
                for o in orig:
                    if o.get('issue'):problems['原时点失效',o['issue']['message']]+=1
                for j,(axis,r)in enumerate(zip(p['plans'],q['plans'])):
                    assert axis['file']['key']==r['key']
                    stock=r['paired']['runs'][0]['grid'][0]['score']
                    fixed=r['team']['score']
                    if 'primary' in m:
                        checked=r['finish']
                        tally['同轴还原试验']+=checked['checks']
                        tally['还原有效']+=checked['valid']
                        tally['修正同轴条数']+=int(fixed['damage']>checked['fixedBefore'])
                        tally['修正重排条数']+=int(score(r)['damage']>checked['bestBefore'])
                        assert fixed['damage']>=checked['fixedBefore'] and score(r)['damage']>=checked['bestBefore']
                    if 'reserve' in r:
                        assert fixed['damage']>=r['reserve']['before'] and score(r)['damage']>=r['reserve']['top']
                    win=score(r)
                    assert win['damage']>=fixed['damage']>=stock['damage']==axis['row']['damage']
                    team=axis['file']['input']['team']
                    best_grid=r['paired']['runs'][1]['selected']
                    final_edits=r.get('finish',{}).get('byAxis',{}).get(str(best_grid),r['team']['edits']) if r['pick'] else {}
                    lead=axis['file']['driver']
                    tally['jointRefused']+=r['team']['rejected']
                    tally['jointInterrupted']+=r['team']['tests']-r['team']['legal']
                    for pos,member in enumerate(team):
                        person=r['personal'][pos]
                        assert person['slot']==pos
                        alt={**member,**r['team']['edits'].get(str(pos),{})}
                        final={**member,**final_edits.get(str(pos),{})}
                        actor=member['characterId']
                        place='主控' if pos==lead else '队友'
                        role=(actor,place)
                        cnt=actors[role]
                        for field in ['tested','legal','blocked','cached','verified']:cnt[field]+=person[field]
                        cnt['invalid']+=person['tested']-person['legal']
                        assert sum(person['reasons'].values())==person['tested']-person['legal']+person['blocked']
                        for reason,n in person['reasons'].items():problems['单人组合',reason]+=n
                        cnt['samples']+=1
                        if motive(member)!=motive(alt):cnt['changeMotive']+=1
                        if book(member)!=book(alt):cnt['changeBook']+=1
                        if note(member)!='无':cnt['noteBudget']+=1
                        if note(member)!=note(alt):cnt['changeNotes']+=1
                        if member.get('gearIds')!=alt.get('gearIds'):cnt['changeGear']+=1
                        if dmg(person,'motivation')is not None:cnt['motiveCompare']+=1
                        if dmg(person,'note')is not None:cnt['noteCompare']+=1
                        if dmg(person,'a')is not None and dmg(person,'b')is not None and max(dmg(person,'a'),dmg(person,'b'))<stock['damage']<dmg(person,'cross'):
                            cnt['hidden']+=1
                        if dmg(person,'winner')>stock['damage']:cnt['soloImprove']+=1
                        if person['winner']['score']['own'][pos]<stock['own'][pos]and dmg(person,'winner')>stock['damage']:
                            cnt['trade']+=1
                        for t,v in zip(['动机','行装','启示','附记'],[motive(alt),suit(alt),book(alt),note(alt)]):top[role][t][v]+=1
                        w.writerow([p['id'],('常规','进阶')[j],r['key'],pos+1,names[actor],member['constellation'],place,describe(member),ids(member),dps(stock['damage']),
                            *(dps(dmg(person,h))for h in ['winner','a','b','cross','motivation','note']),describe(alt),ids(alt),dps(fixed['damage']),dps(win['damage']),
                            ('原装','联换')[r['pick']],dps(stock['own'][pos]),dps(fixed['own'][pos]),dps(win['own'][pos]),describe(final),ids(final),person['tested'],person['legal'],person['tested']-person['legal'],person['blocked'],person['cached'],person['verified']])
                stock_index=max(range(len(p['plans'])),key=lambda j:p['plans'][j]['row']['damage'])
                fixed_index=max(range(len(q['plans'])),key=lambda j:q['plans'][j]['team']['score']['damage'])
                best_index=max(range(len(q['plans'])),key=lambda j:score(q['plans'][j])['damage'])
                axis=p['plans'][stock_index]
                ro=axis['row']
                row={'分档':i,'序号':p['id'],'开局':gr['opening'],'队员':'、'.join(names[a['id']]for a in ro['members']),'主控':names[ro['members'][ro['driver']]['id']],
                    '旧榜':max(o['old']for o in orig),'原装':ro['damage'],'同轴':q['plans'][fixed_index]['team']['score']['damage'],'重排':score(q['plans'][best_index])['damage'],
                    '原装取高':stock_index,'同轴取高':fixed_index,'重排取高':best_index,'重排选用':('原装','联换')[q['plans'][best_index]['pick']]}
                if 'primary'in m:
                    row['还原复核前同轴']=max(t['finish']['fixedBefore']for t in q['plans'])
                    row['还原复核前重排']=max(t['finish']['bestBefore']for t in q['plans'])
                    row['补选前同轴']=max(t['reserve']['before']for t in q['plans']) if screen else row['同轴']
                    row['补选前重排']=max(t['reserve']['top']for t in q['plans']) if screen else row['重排']
                table.append(row)
    assert len(table)==gr['count']and len(set(q['序号']for q in table))==len(table)
    assert sum(v['samples'] for v in actors.values())==4*tally['routes']
    tmp.replace(detail)
    summary={'编号':i,'口径':scope,'档位':gr['slug'],'开局':gr['opening'],**tally}
    for mode in ['旧榜','原装','同轴','重排']+(['还原复核前同轴','还原复核前重排','补选前同轴','补选前重排'] if 'primary'in m else []):
        ranked=sorted(table,key=lambda t:(-t[mode],t['序号']))
        current=0
        for r,t in enumerate(ranked):
            if not r or t[mode]!=ranked[r-1][mode]:current=r+1
            t[mode+'排名']=current
            t[mode+'DPS']=dps(t[mode])
        summary[mode+'首位']=ranked[0]['队员']+' · '+ranked[0]['主控']
        summary[mode+'最高DPS']=ranked[0][mode+'DPS']
    for left,right in [('旧榜','原装'),('原装','同轴'),('同轴','重排')]+([(prefix+mode,mode)for prefix in ('还原复核前','补选前')for mode in ('同轴','重排')] if 'primary'in m else []):
        delta=[r[right]-r[left]for r in table]
        summary[left+'至'+right+'提升数']=sum(v>0 for v in delta)
        summary[left+'至'+right+'下降数']=sum(v<0 for v in delta)
        summary[left+'至'+right+'名次变化']=sum(v[left+'排名']!=v[right+'排名']for v in table)
        summary[left+'至'+right+'秒伤中位差']=dps(median(delta))
    writecsv(key.with_suffix('.csv'),table)
    result={'summary':summary,'actors':[[*k,dict(v),dict(top[k])]for k,v in actors.items()],
        'errors':[[*k,v]for k,v in problems.items()],'sha':sha(detail)}
    record(key,result)
    return result

batches=defaultdict(list)
for b in a['blocks']:batches[b['group']].append(b)
summaries=[]
roles=defaultdict(Counter)
choices=defaultdict(Counter)
issues=Counter()
inputs=[]
for idx,gr in enumerate(old['groups']):
    kind,m=('gear',g) if idx<68 else ('extra',e)
    directory=z/kind/m[kind+'Engine']
    blocks=batches[idx]
    if not all((directory/(b['key']+'.gz')).is_file()for b in blocks):
        if partial:continue
        raise ValueError('not yet ready '+str(idx))
    r=one(idx,blocks,z/'axes'/a['axisEngine'],directory,m)
    s=r['summary']
    summaries.append(s)
    inputs.append(dict(idx=idx,group=gr['slug'],opening=gr['opening'],detail=r['sha']))
    for actor,place,counts,gear in r['actors']:
        k=(s['口径'],s['开局'],actor,place)
        roles[k].update(counts)
        for t,cnt in gear.items():choices[(k,t)].update(cnt)
    for phase,reason,n in r['errors']:issues[s['口径'],phase,reason]+=n
    print(idx,gr['slug'],s['scenarios'],s['routes'],s['gear_tests'],flush=True)
if not partial:
    assert len(summaries)==len(old['groups'])and sum(t['scenarios']for t in summaries)==sum(t['count']for t in old['groups'])
    assert set(k[2]for k in roles)==set(names)
def brief(k):
    return dict(zip(['口径','开局','角色','身份'],[k[0],k[1],names[k[2]],k[3]]))
def mode(k,t):
    c=choices[k,t]
    v,n=c.most_common(1)[0]
    return v+' ('+str(n)+'/'+str(sum(c.values()))+')'
fields={'samples':'同轴样本','tested':'比较项','legal':'通过','invalid':'断轴','blocked':'资格拒绝','cached':'等价复用','verified':'复核',
        'changeMotive':'动机变动','motiveCompare':'有换动机项','changeGear':'行装变动','changeBook':'换书','noteBudget':'已有附记','noteCompare':'有换附记项',
        'changeNotes':'附记变动','hidden':'单换均跌合换涨','soloImprove':'单人可提团队','trade':'单人自身降团队涨'}
writecsv(root/'全角色联合配装.csv',[{**brief(k),**{t:v[q]for q,t in fields.items()},**{'常用'+x:mode(k,x)for x in ['动机','行装','启示','附记']}}for k,v in sorted(roles.items())])
writecsv(root/'入选频率.csv',[{**brief(k),'类别':t,'选项':b,'同轴次数':n,'样本数':sum(c.values())}for(k,t),c in sorted(choices.items())for b,n in c.most_common()])
writecsv(root/'排除原因.csv',[{'口径':layer,'阶段':phase,'首个原因':reason,'次数':n} for (layer,phase,reason),n in issues.most_common()])
writecsv(root/'档位计算与排名变化.csv',summaries)
if not partial:
    import shutil
    archive=root/'分档明细'
    archive.mkdir(exist_ok=True)
    for i in inputs:
        for suffix in ['.csv','.csv.gz']:
            f=cache/('%03d'%i['idx']+suffix)
            target=archive/f.name
            if not target.exists() or sha(target)!=sha(f):shutil.copyfile(f,target)
record(root/'manifest.json',dict(rules=a['rules'],axis=a['version'],gear=g['version'],extra=e['version'],script=rev,complete=not partial,files=inputs))
print('covered',len(summaries),'of',len(old['groups']),'actor IDs',len(set(k[2]for k in roles)))
