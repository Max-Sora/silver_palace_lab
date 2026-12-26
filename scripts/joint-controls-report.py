"""Full two-opening, four-pair controlled tests. The controls are fixed-input sensitivities."""
from pathlib import Path
from statistics import median
from collections import Counter,defaultdict
import hashlib,json,csv,sys,gzip
z,old=map(Path,sys.argv[1:3])
read=lambda p:json.loads(p.read_bytes())
manifest=read(Path((z/'gear.path').read_text().strip()))
base=read(old/'home.json')
assert base['version']==manifest['oldVersion']
dest=z/'reports'/manifest['version']
out=dest/'controls'
out.mkdir(exist_ok=True,parents=True)
raw=Path((z/'control-scores.path').read_text().strip())
live=(z/('live.txt' if (z/'live.txt').is_file() else 'rules.txt')).read_text().strip()
sig=hashlib.sha256((z/'joint-controls.cjs').read_bytes()).hexdigest()
def write(file,rows):
    tmp=(out/file).with_suffix('.tmp')
    with tmp.open('w',encoding='utf-8-sig',newline='')as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    tmp.replace(out/file)
names={r['id']:r['name']for r in read(Path('packages/engine/src/data/release-roster.json'))}
names.update({'1001':'侦探','1501':'灰姑娘'})
mot={r['id']:r['name']for r in read(Path('packages/engine/src/data/release-motives.json'))['items']}
note=dict(zip('flatHp flatAtk flatDef hpPct atkPct defPct critRate critDmg basicDmg chargeDmg skillDmg ultDmg chainDmg stunDmgBonus ampRate ampMult basicLevel skillLevel ultimateLevel chainLevel allSkillLevels ultChargeEff'.split(),
  '生命 攻击 防御 生命% 攻击% 防御% 暴击 暴伤 普攻增伤 蓄力增伤 战技增伤 绝技增伤 奇袭增伤 破势增伤 谐振暴击 谐振暴伤 普攻等级 战技等级 绝技等级 奇袭等级 全技能等级 绝技准备效率'.split()))
def edits(case,part):
    def terms(a,b):
        return '；'.join(note[x['id']]+' → '+note[y['id']]for x,y in zip(a or [],b or [])if x and y and x!=y)
    texts=[]
    for item in case['edits']:
        first,second=item[part]
        if first==second:continue
        text=mot[first]+' → '+mot[second] if part=='motive' else terms(first,second)
        if text:texts.append(names[item['who']]+' '+text)
    return ' / '.join(texts)
def dps(n):return '' if n is None else f'{n/60:.2f}'
def mid(seq):return dps(median(seq)) if seq else ''
def ctrl(c,part):
    options={x['key']:x for x in c['controls']}
    x=options.get(part)
    if part=='both' and not x and options:
        assert len(options)==1
        x=next(iter(options.values()))
    if not x:return c['damage'],'未改变'
    if x.get('blocked'):
        assert 'damage' not in x
        return None,x['blocked']
    return x['damage'],'已复算'
groups=defaultdict(dict)
stages={'fixed':'联换定轴','paired':'重排保优'}
parts={'motive':'原动机','notes':'原附记','both':'动机和附记都恢复'}
samples=[]
stats=defaultdict(list)
blocks=0
for b in manifest['blocks']:
    f=raw/(b['key']+'.json')
    if not f.exists():continue
    h=read(f); group=b['group']
    assert h['live']==live and h['engine']==sig and h['group']==group
    blocks+=1
    initial={}
    if 'primary' in manifest:
        bundle=json.loads(gzip.decompress((z/'gear'/manifest['gearEngine']/(b['key']+'.gz')).read_bytes()))
        assert bundle['key']==b['key'] and bundle['version']==manifest['version']
        initial={v['id']:[p['finish']for p in v['plans']] for v in bundle['rows']}
        previous={v['id']:[p['reserve'] for p in v['plans']] for v in bundle['rows']} if 'previous' in manifest else {}
        assert len(initial)==24
    for row in h['rows']:
        trio=row['team'];assert trio not in groups[group]
        groups[group][trio]={}
        for case in row['cases']:
            stage=case['stage']
            before=max(v['fixedBefore'if stage=='fixed'else'bestBefore']for v in initial[row['id']]) if initial else case['damage']
            assert before<=case['damage']
            case['before']=before
            prior=max(v['before' if stage=='fixed' else 'top'] for v in previous[row['id']]) if 'previous' in manifest else case['damage']
            assert prior<=case['damage']
            case['originalCheck']=prior
            groups[group][trio][stage]=case
            entry={'档位':base['groups'][group]['slug'],'开局':h['opening'],'主控':names[row['driver']],
                '队友':'、'.join(names[t]for t in trio.split('/')),'队友编号':trio,'阵容':row['id'],'口径':stages[stage],
                '起点':['常规','进阶'][case['index']],'装备':['原装','联换'][case['side']],'重排轴序号':case['axis'],
                '复查前DPS':dps(before),'复查提升DPS':dps(case['damage']-before),'入选DPS':dps(case['damage']),'换动机':edits(case,'motive'),'换附记':edits(case,'notes')}
            entry.update({'补选前DPS':dps(prior),'补选提升DPS':dps(case['damage']-prior)})
            for k,title in parts.items():
                damage,status=ctrl(case,k)
                diff=case['damage']-damage if damage is not None else None
                entry[title+'DPS']=dps(damage)
                entry['入选减'+title]=dps(diff)
                entry[title+'状态']=status
                stats[(group,stage,k)].append((status,diff))
            samples.append(entry)
assert blocks==476 and len(groups)==14 and all(len(g)==680 for g in groups.values())
assert len(samples)==19040
write('同队友换回对照.csv',samples)
summary=[]
for (g,stage,part),series in sorted(stats.items()):
    changed=[v for s,v in series if s!='未改变']
    valid=[v for v in changed if v is not None]
    assert len(series)==680
    summary.append({'档位':base['groups'][g]['slug'],'开局':base['groups'][g]['opening'],'口径':stages[stage],
        '换回':parts[part],'同队友':680,'原样':680-len(changed),'发生变化':len(changed),'有效':len(valid),
        '换回失效':len(changed)-len(valid),'入选更高':sum(v>0 for v in valid),'无差':valid.count(0),
        '换回反胜':sum(v<0 for v in valid),'变化且有效样本收益中位DPS':mid(valid),
        '所有有效样本收益中位DPS':mid([v for s,v in series if v is not None])})
write('动机附记变化汇总.csv',summary)
matched=[]
changes=[]
rescreen=[]
lookup={(g['slug'],g['opening']):i for i,g in enumerate(base['groups'])}
def win(x,y):
    if None in (x,y):return '缺'
    return '灰' if x>y else '侦' if y>x else '平'
for name,ci,di in [('P0',16,40),('C01-D21',4,0),('C01-D01',4,2),('archive-C01-D21',15,14)]:
    for energy in [100,0]:
        c,d=[groups[lookup[base['groups'][idx]['slug'],energy]] for idx in (ci,di)]
        assert c.keys()==d.keys()
        folder=dest/'paired'/('full' if energy else 'zero')
        with (folder/(name+'.csv')).open(encoding='utf-8-sig') as file: ref={r['队友']:r for r in csv.DictReader(file)}
        assert ref.keys()==c.keys()
        for stage in stages:
            cross=Counter()
            for key in c:
                x,y=c[key][stage],d[key][stage]
                cross[win(x['before'],y['before']),win(x['damage'],y['damage'])]+=1
            before=Counter();after=Counter()
            for (l,r),amount in cross.items():
                before[l]+=amount;after[r]+=amount
            assert sum(cross.values())==680 and not (before['缺'] or after['缺'])
            changes.append({'条件':name,'开局':energy,'口径':stages[stage],
                '复查前灰胜':before['灰'],'复查前侦胜':before['侦'],'复查前平':before['平'],
                '复查后灰胜':after['灰'],'复查后侦胜':after['侦'],'复查后平':after['平'],
                '灰转侦':cross['灰','侦'],'侦转灰':cross['侦','灰'],
                '含平局变化':sum(v for (l,r),v in cross.items() if l!=r)})
            if 'previous' in manifest:
                paired=Counter()
                for key in c:
                    x,y=c[key][stage],d[key][stage]
                    paired[win(x['originalCheck'],y['originalCheck']),win(x['damage'],y['damage'])]+=1
                assert sum(paired.values())==680
                old=Counter()
                for (u,v),n in paired.items():old[u]+=n
                assert not old['缺']
                rescreen.append({'条件':name,'开局':energy,'口径':stages[stage],
                    '补选前灰胜':old['灰'],'补选前侦胜':old['侦'],'补选前平':old['平'],
                    '补选后灰胜':after['灰'],'补选后侦胜':after['侦'],'补选后平':after['平'],
                    '灰转侦':paired['灰','侦'],'侦转灰':paired['侦','灰'],
                    '含平局变化':sum(n for (u,v),n in paired.items() if u!=v)})
            for part in parts:
                actual=Counter();again=Counter();flips=Counter();valid=0
                for key in c:
                    x,y=c[key][stage],d[key][stage]
                    for label,row in zip('灰侦',(x,y)):
                        archived=ref[key][stages[stage]+'两轴取高'+label+'DPS']
                        assert abs(float(archived)-row['damage']/60)<.0051
                    X,Y=ctrl(x,part)[0],ctrl(y,part)[0]
                    before=win(x['damage'],y['damage']);after=win(X,Y)
                    actual[before]+=1;again[after]+=1
                    if after!='缺':
                        valid+=1
                        if before!=after:flips[before+after]+=1
                matched.append({'条件':name,'开局':energy,'口径':stages[stage],'双方均换回':parts[part],
                    '入选灰胜':actual['灰'],'入选侦胜':actual['侦'],'入选平':actual['平'],
                    '换回有效':valid,'换回失效':again['缺'],'换回灰胜':again['灰'],'换回侦胜':again['侦'],'换回平':again['平'],
                    '灰转侦':flips['灰侦'],'侦转灰':flips['侦灰'],'含平局变化':sum(flips.values())})
write('双方同轴还原胜负.csv',matched)
if 'primary' in manifest:
    assert len(changes)==16 and not any(r['换回反胜'] for r in summary)
    write('复查前后胜负.csv',changes)
    if 'previous' in manifest:
        assert len(rescreen)==16
        write('补选前后胜负.csv',rescreen)
meta={'live':live,'source':manifest['version'],'control':sig,'blocks':blocks,'scenarios':len(samples)//2,
      'stageRows':len(samples),'groupRows':len(summary),'cases':len(matched)}
(out/'manifest.json').write_text(json.dumps(meta,indent=2),'utf8')
print(meta)
