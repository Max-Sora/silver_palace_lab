"""Generate paired sensitivities. Hold the winning path and gear fixed in each comparison.
The one-copy column is NOT an independently optimized leaderboard.
"""
from pathlib import Path
from collections import Counter,defaultdict
from statistics import median
from itertools import combinations
import json,hashlib,sys,csv

root,base=map(Path,sys.argv[1:3])
partial='--partial' in sys.argv
zero='--zero'in sys.argv
read=lambda f:json.loads(f.read_bytes())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
m=read(Path((root/'gear.path').read_text().strip()))
board=read(base/'home.json')
assert board['version']==m['oldVersion']
folder=Path((root/'auras.path').read_text().strip())
assert folder.name==m['version']and folder.parent.name==sha(root/'joint-auras.cjs')
scope='interim'if partial else 'paired'
target=root/'reports'/m['version']/scope/('zero' if zero else 'full')
target.mkdir(exist_ok=True,parents=True)
conditions=[('P0',16,40),('C01-D21',4,0),('C01-D01',4,2),('archive-C01-D21',15,14)]
lookup={(g['slug'],g['opening']):i for i,g in enumerate(board['groups'])}
if zero:conditions=[(title,lookup[board['groups'][a]['slug'],0],lookup[board['groups'][b]['slug'],0])for title,a,b in conditions]
ids={k for _,a,b in conditions for k in (a,b)}
groups=defaultdict(dict)
for b in m['blocks']:
    if b['group']not in ids:continue
    f=folder/(b['key']+'.json')
    if not f.exists() and partial:continue
    v=read(f)
    assert v['engine']==folder.parent.name and v['key']==b['key']
    assert v['source']==sha(root/'gear'/m['gearEngine']/(v['key']+'.gz'))
    for x in v['rows']:
        if not x['paired']:continue
        assert x['team']not in groups[b['group']]
        groups[b['group']][x['team']]=x

def compare(a,b):
    if a is None or b is None:return '缺'
    return '灰'if a>b else'侦'if b>a else '平'

def csvout(file,rows):
    p=target/file
    t=p.with_suffix('.tmp')
    with t.open('w',encoding='utf-8-sig',newline='')as f:
        w=csv.DictWriter(f,list(rows[0].keys()));w.writeheader();w.writerows(rows)
    t.replace(p)

keys={'/'.join(ids)for ids in combinations(sorted(set(board['pool'])-{'1501','1001'}),3)}
assert len(keys)==680
scores=[]
examples=[]
for label,g1,g2 in conditions:
    lhs=groups[g1];rhs=groups[g2]
    if set(lhs)!=keys or set(rhs)!=keys:
        if not partial:raise ValueError('Incomplete group '+label)
        continue
    for stage in ['stock','fixed','higher']:
        rows=[]
        for team in sorted(keys):
            c,d=[v[team]['stages'][stage] for v in [lhs,rhs]]
            item={'对照':label,'开局':0 if zero else 100,'方式':stage,'队友':team,'法索':'1003'in team.split('/'),
                '灰姑娘编号':lhs[team]['id'],'侦探编号':rhs[team]['id'],'灰姑娘重复启示':c['label'],'侦探重复启示':d['label'],
                '灰姑娘原总伤':c['score'],'侦探原总伤':d['score'],'灰姑娘单份总伤':c.get('single'),'侦探单份总伤':d.get('single'),
                '原胜负':compare(c['score'],d['score']),'单份胜负':compare(c.get('single'),d.get('single')),
                '说明':c.get('issue')or d.get('issue')or''}
            rows.append(item)
        examples.extend(rows)
        for label2,subset in [('全部',rows),('含法索',[r for r in rows if r['法索']]),('无法索',[r for r in rows if not r['法索']])]:
            x=Counter(v['原胜负']for v in subset);y=Counter(v['单份胜负']for v in subset)
            valid=[v for v in subset if v['单份胜负']!='缺']
            record={'对照':label,'开局':0 if zero else 100,'方式':stage,'队友':label2,'组数':len(subset),
                '原灰胜':x['灰'],'原侦胜':x['侦'],'原平':x['平'],'单份灰胜':y['灰'],'单份侦胜':y['侦'],'单份平':y['平'],'单份缺':y['缺'],
                '灰转侦':sum(r['原胜负']=='灰'and r['单份胜负']=='侦'for r in valid),
                '侦转灰':sum(r['原胜负']=='侦'and r['单份胜负']=='灰'for r in valid),
                '灰重复':sum(bool(r['灰姑娘重复启示'])for r in valid),'侦重复':sum(bool(r['侦探重复启示'])for r in valid),
                '灰减侦DPS中位数':round(median(r['灰姑娘原总伤']-r['侦探原总伤']for r in valid)/60,2)if valid else None,
                '单份差中位数':round(median(r['灰姑娘单份总伤']-r['侦探单份总伤']for r in valid)/60,2)if valid else None}
            scores.append(record)
            if label2=='全部'and stage=='higher':print(label,x,y,record['灰转侦'],record['侦转灰'])
if scores:
    csvout('aura-summary.csv',scores)
    csvout('aura-cases.csv',examples)
    (target/'aura-summary.json').write_text(json.dumps(scores,indent=1,ensure_ascii=False),'utf8')
if not partial:assert len(scores)==36
