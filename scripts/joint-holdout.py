"""External validation, fixed sample selection and no calibration leakage.
python scripts/joint-holdout.py WORK PRESETS [--collect] [--sample-only] [--blind]
"""
from pathlib import Path
from collections import Counter
import json,gzip,hashlib,sys,subprocess as sp
root,old=map(Path,sys.argv[1:3])
m=json.loads(Path((root/'axes.path').read_text().strip()).read_bytes())
board=json.loads((old/'home.json').read_bytes())
cal=json.loads((root/'samples.json').read_bytes())
reserved={r['id'] for r in cal}
pool=sorted(board['pool'])
dest=root/'holdout'/m['version']
salt='V6-holdout-v1:'
if '--blind' in sys.argv:
    # Disjoint validation only. Never use its values as calibration input.
    original=json.loads((dest/'selection.json').read_bytes())
    assert len(original)==41
    reserved.update(r['id'] for r in original)
    dest=dest/'blind'
    salt='V6-check-after-reserve-v1:'
dest.mkdir(exist_ok=True,parents=True)
def parse(p):return json.loads(gzip.decompress(p.read_bytes()))
selection=[]
for i,g in enumerate(board['groups']):
    if i>=68:continue
    if i not in (0,2,4)and not g['slug'].endswith('-P0'):continue
    rows=json.loads((old/'roster'/(g['index']+'.json')).read_bytes())['rows']
    selected=min((r for r in rows if r[0]not in reserved),key=lambda r:hashlib.sha256((salt+r[0]).encode()).hexdigest())
    selection.append(dict(group=i,id=selected[0],slug=g['slug'],opening=g['opening'],block=selected[5]))
assert len(selection)==41 and len({r['id']for r in selection}-reserved)==41
(dest/'selection.json').write_text(json.dumps(selection,ensure_ascii=False,indent=1),'utf8')
if '--sample-only' in sys.argv:
    print(str(dest),len(selection));quit()
target=dest/'basismatrix';target.mkdir(exist_ok=True)
samples=[];missing=[];seen=set()
for i,j in enumerate(selection):
    p=root/'axes'/m['axisEngine']/(j['block']+'.gz')
    if not p.exists():
        missing.append(j['group']);continue
    a=parse(p)
    assert a['version']==m['version']
    r=next(item for item in a['rows']if item['id']==j['id'])
    plan=r['plans'][-1]
    assert plan['file']['rules']==m['rules']
    selection[i].update(p=plan,route=plan['row']['route'],valid=plan['row']['damage'])
    actor=plan['row']['members'][plan['file']['driver']]['id']
    seen.add(actor)
(dest/'basis.json').write_text(json.dumps(selection,ensure_ascii=False),'utf8')
for i,j in enumerate(selection):
    if 'p' not in j:continue
    f=target/(str(i)+'.json')
    if f.exists():
        saved=json.loads(f.read_bytes())
        assert saved['id']==j['id'] and saved['base']==j['valid']
        continue
    if '--collect' not in sys.argv:
        sp.run(['node',root/'hold-matrix.cjs',dest/'basis.json',target,str(i),'new'],check=True)
print('missing groups',missing,'roles',len(seen))
if not missing:
    assert len(seen)==len(pool)
    assert len(list(target.glob('*.json')))==len(selection)
    sp.run(['node',root/'hold-audit.cjs',dest],check=True)
