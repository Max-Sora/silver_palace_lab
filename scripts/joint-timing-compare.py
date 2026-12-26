"""Compare two fully re-solved paired cohorts, never merge their rankings.
python scripts/joint-timing-compare.py PRIMARY/selected FOLLOWUP
"""
from pathlib import Path
from collections import Counter
from statistics import median
import csv, hashlib, gzip, json, sys, os, subprocess as sp

main, experiment = map(Path, sys.argv[1:])
other = experiment / 'selected'
read = lambda p: json.loads(gzip.decompress(p.read_bytes()) if p.suffix == '.gz' else p.read_bytes())
manifest = lambda root: read(Path((root / 'gear.path').read_text().strip()))
a, b = map(manifest, (main, other))
assert __debug__ and main.resolve() != other.resolve() and a['postRules'] != b['postRules']
same = ('catalog','oldRules','oldVersion','blocks','offline','reference','seed','replan','repairBudget')
assert all(a[k] == b[k] for k in same)
metadata = read(experiment / 'study-src/snapshot.json')
assert metadata['experiment'].startswith('a64e64f')
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
receipt = read(other / 'verified' / sha(other / 'audit.cjs') / 'summary.json')
assert receipt['live']==b['postRules'] and receipt['verified']==476
src, trial = [root / 'reports' / m['version'] for root, m in [(main, a), (other, b)]]
dest = src / 'evidence' / 'after-cutoff'
dest.mkdir(parents=True, exist_ok=True)
def sample():
    exe=Path('node_modules/.bin/esbuild'+('.cmd' if os.name=='nt' else ''))
    refs={}
    for tag,path in [('live',Path.cwd()),('next',experiment/'study-src')]:
        dest_js=experiment/('example-'+tag+'.cjs')
        sp.run([exe,'scripts/joint-timing-example.ts','--bundle','--platform=node',
                '--alias:@sp-lab/engine='+(path/'packages/engine/src/index.ts').resolve().as_posix(),
                '--outfile='+str(dest_js)],check=True)
        refs[tag]=json.loads(sp.check_output(['node',dest_js,main,experiment,tag]))
    pinned,later=refs.values()
    assert pinned['shifted']==later['shifted'] and len(pinned['shifted'])>0
    assert pinned['original']['inputs']==later['original']['inputs']!=later['rebuilt']['inputs']
    assert [pinned['duration'],later['duration']]==[24,20]
    assert len(pinned['original']['events'])==len(later['original']['events'])==4
    return refs

modes = ['原装定轴','联换定轴','原装重排','重排保优']
scenes = ['P0','C01-D21','C01-D01','archive-C01-D21']


def read_cases(p):
    with p.open(encoding='utf-8-sig') as f:
        results = list(csv.DictReader(f))
    table = {r['队友']:r for r in results}
    assert len(results)==len(table)==680
    return table


def write(path, rows):
    tmp=path.with_suffix('.tmp')
    with tmp.open('w', encoding='utf-8-sig', newline='') as fp:
        w=csv.DictWriter(fp, list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    tmp.replace(path)


def score(row, prefix):
    # Recover the exact integer damages from six-decimal, 60 s columns.
    cd,dd=[round(float(row[prefix+key+'DPS'])*60) for key in '灰侦']
    who='灰' if cd>dd else '侦' if cd<dd else '平'
    assert who == row[prefix+'胜方']
    return cd,dd,who


def outcome(n):
    return '/'.join(str(n[k])for k in '灰侦平')


totals = []
items = []
for energy, folder in [(100,'full'), (0,'zero')]:
    for case in scenes:
        before, after = [read_cases(d / 'paired' / folder / (case+'.csv')) for d in [src, trial]]
        assert before.keys()==after.keys()
        for mode in modes:
            prefix = mode+'两轴取高'
            first, second = Counter(), Counter()
            delta = []
            flips=Counter()
            for k, left in before.items():
                right = after[k]
                for col in ('条件','开局','法索','灰编号','侦编号','灰旧轴指纹','侦旧轴指纹'):
                    assert left[col] == right[col], (case,energy,col,k)
                orig,prior,l = score(left,prefix)
                updated,now,r = score(right,prefix)
                # The trio excludes both leads. The control arm should be identical in
                # this cohort: the selected clock does not alter Susan's ordinary hits.
                first[l]+=1
                second[r]+=1
                if l!=r:flips[l+r]+=1
                delta.append((updated-orig, now-prior))
                items.append(dict(开局=energy,档位=case,阶段=mode,队友=k,含法索=left['法索'],
                    灰编号=left['灰编号'],侦编号=left['侦编号'],主榜灰总伤=orig,主榜侦总伤=prior,
                    新计时灰总伤=updated,新计时侦总伤=now,主榜胜方=l,新计时胜方=r,
                    灰变化DPS=f'{(updated-orig)/60:+.2f}',侦变化DPS=f'{(now-prior)/60:+.2f}'))
            assert sum(first.values()) == sum(second.values()) == 680
            changes=[d for c,d in delta]
            totals.append(dict(开局=energy,档位=case,阶段=mode,有效=len(changes),主榜灰侦平=outcome(first),
                新计时灰侦平=outcome(second),胜方变化=sum(flips.values()),灰转侦=flips['灰侦'],侦转灰=flips['侦灰'],
                灰方变化=sum(c!=0 for c,d in delta),侦方提高=sum(d>0 for d in changes),侦方下降=sum(d<0 for d in changes),
                侦方变化中位DPS=f'{median(changes)/60:+.2f}',侦方最大涨DPS=f'{max(changes)/60:+.2f}',
                侦方最大跌DPS=f'{min(changes)/60:+.2f}'))
assert len(items)==21760 and len(totals)==32
write(dest/'计时变化逐队.csv',items)
write(dest/'计时变化分组.csv',totals)
(dest/'counts.json').write_text(json.dumps(totals,ensure_ascii=False,indent=1),'utf8')
info = {**metadata, 'sample':sample(), 'first':a['postRules'], 'second':b['postRules'], 'firstGear':a['version'], 'secondGear':b['version'],
        'blocks':receipt['verified'], 'groups':len(totals), 'scenarios':24*receipt['verified'],
        'comparisons':len(items), 'seed':a['seed'], 'baseBudget':a['offline'], 'replan':a['replan'],
        'files':{p.name:sha(p) for p in dest.glob('*.csv')}}
(dest/'manifest.json').write_text(json.dumps(info,ensure_ascii=False,indent=2),'utf8')
for r in totals:
    if r['阶段']=='重排保优':print(r)
