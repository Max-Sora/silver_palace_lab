"""Trace the historical 680 comparisons by three allies. Sources are read-only, never used for scoring.
python scripts/joint-lineage.py work history-680.csv prior-680.csv
"""
from pathlib import Path
from statistics import median
from hashlib import sha256
from collections import Counter
from itertools import combinations
import csv,json,sys
root,v5,v6=map(Path,sys.argv[1:4])
manifest=json.loads(Path((root/'gear.path').read_text().strip()).read_bytes())
base=root/'reports'/manifest['version']/('interim' if '--interim'in sys.argv else 'paired')/'full'
out=base/'lineage'
out.mkdir(exist_ok=True)
# Same character aliases and ids as the public V5 -> V6 archive importer.
aliases='firtho alf grimm lorin argos bentham captain-kaboom skink cordelia susan feys gucia gratia rex cynthia-ii morgane tinsley'.split()
ids='1003 1004 1005 1006 1007 1008 1009 1010 1011 1013 1014 1016 1502 1503 1505 1507 1509'.split()
roster={r['id']:r['name'] for r in json.loads(Path('packages/engine/src/data/release-roster.json').read_bytes())}
names=[roster[k]for k in ids]
toId={**dict(zip(aliases,ids)),**dict(zip(names,ids))}
labels=dict(zip(ids,names))
trios=list(combinations(ids,3))
sources={}
def index(f,by):
    sources[f.name]=sha256(f.read_bytes()).hexdigest()
    with f.open(encoding='utf-8-sig',newline='') as fp:
        rows=list(csv.DictReader(fp))
    d={tuple(sorted(by(row))):row for row in rows}
    assert len(d)==len(rows)==680 and set(d)==set(trios),f
    return d
a=index(v5,lambda x:[toId[x['队友'+k]]for k in '一二三'])
b=index(v6,lambda x:[toId[k]for k in x['队友'].split(',')])
c=index(base/'archive-C01-D21.csv',lambda x:x['队友'].split('/'))
d=index(base/'C01-D21.csv',lambda x:x['队友'].split('/'))
def write(name,rows):
    f=out/(name+'.csv')
    with f.with_suffix('.tmp').open('w',encoding='utf-8-sig',newline='') as fp:
        w=csv.DictWriter(fp,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    f.with_suffix('.tmp').replace(f)
pairs=[
('视频旧档',a,'video_'),('V5原研读进阶',a,'before_'),('V5五星进阶',a,'after_'),('V5五星常规',a,'regular_'),
('先前交付V5常规',b,'v5'),('V6初期单槽',b,'pub'),('V6早期恢复实装',b,'v6'),('V6早期取高',b,'best')]
for name,p in [('历史档',c),('最新档',d)]:
    for mode in ['原版常规','原版两轴取高','原装定轴两轴取高','联换定轴两轴取高','重排保优两轴取高']:
        pairs.append((name+mode,p,mode))
rows=[]
def score(p,prefix,key):
    entry=p[key]
    old=p is a or p is b
    col=lambda s:prefix+(s if old else s[0]+'DPS')
    gray,detective=(float(entry[col(k)]) for k in ['灰姑娘','侦探'])
    winner=entry[prefix+('胜者'if old else '胜方')][0]
    assert winner==('灰'if gray>detective else '侦'if gray<detective else '平'),(key,prefix,winner)
    return gray,detective,winner
for key in trios:
    r={'队友ID':'/'.join(key),'队友':'、'.join(labels[k]for k in key),'含法索':int('1003'in key)}
    for name,p,prefix in pairs:
        gray,det,w=score(p,prefix,key)
        r[name+'灰DPS']=gray;r[name+'侦DPS']=det;r[name+'胜方']=w
    rows.append(r)
write('逐组追溯',rows)
def count(left,right):
    return Counter((r[left+'胜方'],r[right+'胜方'])for r in rows)
summary=[]
for i,(name,p,prefix) in enumerate(pairs):
    prev=pairs[i-1][0]if i else name
    wins=Counter(r[name+'胜方']for r in rows)
    comparison=count(prev,name)
    summary.append({'口径':name,'灰胜':wins['灰'],'侦胜':wins['侦'],'平局':wins['平'],
        '灰减侦中位数':round(median(r[name+'灰DPS']-r[name+'侦DPS']for r in rows),2),
        '与上行比较_侦转灰':comparison['侦','灰'],'与上行比较_灰转侦':comparison['灰','侦'],
        '胜者相同':sum(v for (i,j),v in comparison.items()if i==j),
        '可比性':'同三名队友。档位、引擎、手法或预算可能不同，非单机制消融'})
write('胜负口径',summary)
print([(q['口径'],q['灰胜'],q['侦胜'])for q in summary])
# For a duplicate of the very same archive expect exact equality. Report divergences for nonidentical inputs.
diffs=[];rounding=[]
for left,right in [('V5五星常规','先前交付V5常规'),('V6早期取高','历史档原版两轴取高'),('历史档原版两轴取高','最新档原版两轴取高'),('历史档重排保优两轴取高','最新档重排保优两轴取高')]:
    same=sum(abs(r[left+t]-r[right+t])<.01 for r in rows for t in ['灰DPS','侦DPS'])
    to_whole=sum(abs(r[left+t]-r[right+t])<=.500001 for r in rows for t in ['灰DPS','侦DPS'])
    if left=='V6早期取高':
        for r in rows:
            for t in ['灰DPS','侦DPS']:
                if abs(r[left+t]-r[right+t])>.500001:
                    rounding.append({'队友ID':r['队友ID'],'队友':r['队友'],'主控':t[0],'旧表整数DPS':r[left+t],'上线恢复档DPS':r[right+t],
                        '超整数舍入范围':abs(r[left+t]-r[right+t]),'胜负变化':r[left+'胜方']!=r[right+'胜方']})
    c=count(left,right)
    diffs.append({'左':left,'右':right,'差距小于0.01的单侧数':same,'差距不超过0.5的单侧数':to_whole,'单侧总数':1360,'侦转灰':c['侦','灰'],'灰转侦':c['灰','侦']})
write('版本交集',diffs)
if rounding:write('早期恢复档口径差异',rounding)
(out/'sources.json').write_text(json.dumps(dict(sources=sources,oldVersion=manifest['oldVersion'],rules=manifest['rules'],note='Historical aggregates only. Joined by sorted ally IDs, not identical inputs.'),indent=2),'utf8')
