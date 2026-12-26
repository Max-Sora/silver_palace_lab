"""Derive reusable candidate keys from the post-split matrix errors. No lineup ids or scores in the shipped index.
Do not count these cases as an independent test after adding them to the search."""
from pathlib import Path
import json,sys
z=Path(sys.argv[1])
m=json.loads(Path((z/'axes.path').read_text().strip()).read_bytes())
base=z/'holdout'/m['version']
old=json.loads((base/'holdout.json').read_bytes())
assert len(old)==41 and len({r['id']for r in old})==41
pairs=set()
for i,r in enumerate(old):
    if r['loss']<=0:continue
    record=json.loads((base/'basismatrix'/f'{i}.json').read_bytes())
    best=record['entries'][0]
    assert best['damage']==r['exact'] and record['id']==r['id']
    assert best['patch']['gearIds']==r['keys'] and best['patch']['revelationId']==r['lead']
    pairs.add((r['lead'],best['key']))
file=Path('apps/web/src/data/jointReserve.json')
items=[dict(book=b,outfit=k)for b,k in sorted(pairs)]
if '--write' in sys.argv:
    file.write_text(json.dumps(items,ensure_ascii=False,indent=2)+'\n','utf8',newline='\n')
assert items==json.loads(file.read_bytes())
print('Calibrated on',len(old),'matrices.',len(items),'additional pairs from',sum(1 for r in old if r['loss']>0),'gaps:',items)
