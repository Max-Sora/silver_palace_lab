"""Scope a target correction and the upstream manual return exception. Fail closed on any other change.
Supply <work>/versioning/baseline.zip with packages/engine/src and the scoring version script at freeze time.
All persistent searches and archives are left intact. New runtime receipts authorize each individual replay.
"""
import sys,zipfile,json,hashlib
from pathlib import Path
z=Path(sys.argv[1])
destination=z/'versioning'
source=(z/'rules.txt').read_text().strip()
live=(z/'live.txt').read_text().strip()
assert live==sys.argv[2]and len(source)==len(live)==64
assert source!=live
engine=Path('packages/engine/src')
def sha(b):return hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(destination/'baseline.zip')as f:
    files={p.relative_to(Path.cwd()).as_posix() for p in engine.resolve().rglob('*')if p.is_file()}
    assert files==set(p for p in f.namelist()if p.startswith(engine.as_posix()+'/'))
    files.update(['scripts/review-version.mjs','apps/web/src/storage/legacyEquipment.ts','apps/web/src/data/archiveBooks.json'])
    normalize=lambda b:b.replace(b'\r\n',b'\n')
    different=[k for k in files if normalize(Path(k).read_bytes())!=normalize(f.read(k))]
    different.sort()
    assert different==['packages/engine/src/data/enemies.json','packages/engine/src/timeline.ts'],different
    # Audited port of 5503116. Only an explicit manual_switch can bypass the chain requirement.
    # An early chain input used to fail the slot-card check. It now has its own warning.
    before=sha(normalize(f.read(different[1])))
    after=sha(normalize(Path(different[1]).read_bytes()))
    assert before=='ea1109fc6e24ba85caab61730c644fb06753e465683cdb2b0d46cdac787c3b4a'
    assert after=='d83853171c841574a8193586373afba1455ea5a576c760efffd294de524bcf06'
    switch=json.loads((destination/'manual-scope.json').read_bytes())
    axes=json.loads(Path((z/'axes.path').read_text().strip()).read_bytes())
    assert switch['axisSource']==axes['version'] and switch['version']==axes['oldVersion']
    assert switch['blocks']==len(axes['blocks'])==6562 and switch['cases']==157488
    assert switch['plans']>=switch['cases'] and switch['steps']>=switch['plans'] and switch['manualSwitch']==[]
    old=f.read(different[0])
    new=Path(different[0]).read_bytes()
pre,post=[{e['id']:e for e in json.loads(b)}for b in (old,new)]
assert list(pre)==list(post) and [k for k in pre if pre[k]!=post[k]]==['thought_exp_max']
k='thought_exp_max'
delta={field:[pre[k][field],v]for field,v in post[k].items()if pre[k][field]!=v}
assert set(delta)=={'level','def','maxHp','note'}
assert pre['standard_boss_80']==post['standard_boss_80']
assert all(post[k][v]==post['boss_clam_treasury_74001'][v]for v in ['level','def','maxHp'])
out={'upstream':'550311644d03e91289c2c5dc5ed58e1248671151','timeline':[before,after],'switchScope':switch,'targetCommit':'8941688001c26793c401cb329aa8d4fc153bbfed','from':'e040aa5753d0ffae660f714b21990d76af95ed1d',
     'rules':source,'publish':live,'checked':len(files),'different':different,
     'enemies':[sha(b)for b in (old,new)],'changedTarget':k,'delta':delta,
     'benchmark':post['standard_boss_80'],'updatedTarget':post[k]}
(destination/'basis-change.json').write_text(json.dumps(out,ensure_ascii=False,indent=1),'utf8')
print('verified target and manual-switch scope',len(files),'files',source[:10],live[:10])
