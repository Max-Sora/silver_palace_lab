"""Freeze a new release or verify the immutable inputs of a resumable one.

Run from the repository root. The source should be a local copy of the previously
released V6 presets directory, never a private warehouse. Raw .cjs bundles and
SHA256SUMS are also retained in the private reproducibility archive.
"""
import json,hashlib,subprocess as sp,pathlib,sys,os
import argparse
parser=argparse.ArgumentParser()
parser.add_argument('root',type=pathlib.Path)
parser.add_argument('presets',type=pathlib.Path)
parser.add_argument('--existing',action='store_true',help='pin the already compiled release bundles')
args=parser.parse_args()
z=args.root.resolve()
O=args.presets.resolve()
z.mkdir(exist_ok=True,parents=True)
if not args.existing:
    exe=pathlib.Path('node_modules/.bin/esbuild'+('.cmd' if os.name=='nt' else ''))
    if any((z/(j+'.cjs')).exists()for j in ('axes','gear','extra','audit')):
        raise SystemExit('Use a fresh workspace to compile, or --existing to resume a pinned build')
    for job in ('axes','gear','extra','audit'):
        source='gear'if job=='extra'else job
        sp.run([exe,'scripts/joint-'+source+'.ts','--bundle','--platform=node',
                '--alias:@sp-lab/engine=./packages/engine/src/index.ts','--outfile='+str(z/(job+'.cjs'))],check=True)
read=lambda p:json.loads(p.read_bytes())
h=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
H=read(O/'home.json')
rules=sp.check_output(['node','--input-type=module','-e',"import {reviewVersion}from'./scripts/review-version.mjs';console.log(reviewVersion())"]).decode().strip()
if args.existing and (z/'versioning/basis-change.json').exists():
    # A scoped, non-benchmark enemy change does not alter search inputs. Validate
    # the isolated update again. The live verifier, never a relabel, replays all routes.
    sp.run([sys.executable,'scripts/joint-target-check.py',z,rules],check=True)
    binding=read(z/'versioning/basis-change.json')
    assert binding['publish']==rules and binding['benchmark']['id']=='standard_boss_80'
    rules=binding['rules']
cat=sp.check_output(['node','-e',"""let a=JSON.parse(require('fs').readFileSync('apps/web/src/data/archiveBooks.json'));function f(x){return Array.isArray(x)?x.map(f):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>[k,f(v)])):x}; console.log(require('crypto').createHash('sha256').update(JSON.stringify(f(a))).digest('hex'))"""]).decode().strip()
order=[0,4,40,16,2,14,15]+[g for g in range(68) if g not in (0,4,40,16,2,14,15)]+list(range(70,138))+[68,69]
blocks=[];done=set()
for i in order:
 g=H['groups'][i]
 file=O/'roster'/(g['index']+'.json')
 assert h(file)==g['index']
 r=read(file);assert r['version']==H['version'] and r['rules']==H['rules']
 assert len(r['rows'])==g['count']
 keys=list(dict.fromkeys(t[5]for t in r['rows']))
 for j,key in enumerate(keys):
  assert key not in done
  blocks.append(dict(group=i,part=j,opening=g['opening'],key=key));done.add(key)
m=dict(oldRules=H['rules'],oldVersion=H['version'],rules=rules,catalog=cat,offline=72,reference=56,seed=103,repairBudget=72,axisEngine=h(z/'axes.cjs'),blocks=blocks)
m['version']=hashlib.sha256(json.dumps(m,sort_keys=True).encode()).hexdigest()
assert len(blocks)==6562 and len(done)==6562
def seal(job,value):
    engine=value[('axis'if job=='axes'else job)+'Engine']
    f=z/(job+'-'+engine[:12]+'.json')
    if f.exists():
        if read(f)!=value:raise ValueError('immutable manifest changed: '+str(f))
    else:f.write_text(json.dumps(value),'utf8')
    ref=z/(job+'.path')
    if ref.exists() and pathlib.Path(ref.read_text()).is_file() and read(pathlib.Path(ref.read_text()))!=value:
        raise ValueError('use a new root for a new version')
    if not ref.exists() or ref.read_text().strip()!=str(f):
        tmp=ref.with_suffix('.path.tmp')
        tmp.write_text(str(f),'utf8')
        tmp.replace(ref)
    print(job,len(value['blocks']),value['version'],flush=True)
seal('axes',m)
for job,quota,expected in [('gear',28,2312),('extra',10,4250)]:
    obj=dict(m,axisVersion=m['version'],replan=quota,blocks=[b for b in blocks if (b['group']<68)==(job=='gear')])
    obj[job+'Engine']=h(z/(job+'.cjs'))
    obj['version']=hashlib.sha256(json.dumps(obj,sort_keys=True).encode()).hexdigest()
    assert len(obj['blocks'])==expected
    seal(job,obj)
if (z/'rules.txt').exists():assert (z/'rules.txt').read_text().strip()==rules
else:(z/'rules.txt').write_text(rules,'ascii')
print('rules',rules,'catalog',cat,'audit',h(z/'audit.cjs'))
