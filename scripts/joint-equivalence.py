"""Compare a clean --through smoke result to the pinned build using all routes and edits.
The input keys are namespaced by rule hash. Only that key and the rule tag change.
"""
import json, gzip, hashlib, sys, argparse
from pathlib import Path
ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument('primary',type=Path)
ap.add_argument('confirmation',type=Path)
ap.add_argument('--paired',action='store_true',help='verify full independently computed matched cohorts')
ap.add_argument('--group',type=int,action='append',help='partial paired verification only')
ap.add_argument('--final',action='store_true',help='compare post-checked outputs and preserve the primary comparison')
opt=ap.parse_args()
a,b=opt.primary,opt.confirmation
assert a.resolve()!=b.resolve() and __debug__
ids = json.loads(Path('scripts/joint-inputs.json').read_bytes())
def get(work, job, key):
    m = json.loads(Path((work / (job + '.path')).read_text().strip()).read_bytes())
    folder = work / job / m[('axis' if job == 'axes' else job) + 'Engine']
    block = json.loads(gzip.decompress((folder / (key + '.gz')).read_bytes()))
    assert block['key'] == key and block['version'] == m['version']
    return block['rows'], m['rules']
def body(work, job, key):
    base, rules = get(work, 'axes', key)
    joint, other = get(work, job, key)
    assert rules == other and len(base) == len(joint) == 24
    answer = []
    for x, y in zip(base, joint):
        assert x['id'] == y['id'] and len(x['plans']) == len(y['plans'])
        for plan, study in zip(x['plans'], y['plans']):
            f = plan['file']
            assert f.pop('rules') == rules
            assert f['input']['enemyId'] == 'standard_boss_80'
            assert f.pop('key') == plan['row'].pop('key') == study.pop('key')
            answer.append([x['id'], plan, study])
    return answer, rules
def pairs():
    m,n=[json.loads(Path((z/'gear.path').read_text().strip()).read_bytes()) for z in (a,b)]
    assert all(m[k]==n[k] for k in ('blocks','catalog','replan','oldRules','oldVersion','seed'))
    assert m['rules']!=n['rules']
    eligible={0,1,2,3,4,5,14,15,16,40,41,42,43,67}
    chosen=set(opt.group or eligible)
    assert chosen<=eligible
    keys=[r['key']for r in m['blocks']if r['group'] in chosen]
    assert len(set(keys))==34*len(chosen)
    return [('gear',k)for k in keys]
results = []
for job, key in (pairs() if opt.paired else [('gear', ids['sample'][1]['block']), ('extra', next(iter(ids['native'].values()))[0])]):
    x, left = body(a, job, key)
    y, right = body(b, job, key)
    assert len(x) == len(y)
    for idx, pair in enumerate(zip(x, y)):
        if pair[0] != pair[1]:
            raise ValueError(f'Mismatch {key} route {idx}, entry {pair[0][0]}')
    digest = hashlib.sha256(json.dumps(x, sort_keys=True).encode()).hexdigest()
    results.append(dict(layer=job, block=key, first=left, second=right, scenarios=24, plans=len(x), digest=digest))
    print(job, key, len(x), 'identical')
if opt.paired:
    file='paired-scope.partial.json' if opt.group else 'paired-scope.json'
    out=dict(primary=left,confirmation=right,scenarios=sum(i['scenarios']for i in results),routes=sum(i['plans']for i in results),blocks=len(results),details=results)
    if not opt.group: assert len(results)==476 and out['scenarios']==11424
    print(out['blocks'],'blocks',out['scenarios'],'scenarios',out['routes'],'routes validated')
else:
    file='equivalence.json'
    out=results
if opt.final:
    for workspace, rule in ((a,left),(b,right)):
        m=json.loads(Path((workspace/'gear.path').read_text().strip()).read_bytes())
        assert m['primary']!=m['version'] and m['postRules']==right
    file=file.replace('.json','-checked.json')
tmp=a/(file+'.part')
tmp.write_text(json.dumps(out,indent=2), encoding='utf8')
tmp.replace(a/file)
