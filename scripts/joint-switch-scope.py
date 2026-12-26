"""Prove the scope of the validated manual switch-only update against every archived input."""
import hashlib, sys, json, gzip
from pathlib import Path
z=Path(sys.argv[1])
old=Path(sys.argv[2])
m=json.loads(Path((z/'axes.path').read_text().strip()).read_text())
seen=set()
changed=[]
steps=0
cases=0
plans=0
for block in m['blocks']:
    key=block['key']
    assert key not in seen
    seen.add(key)
    data=(old/'roster'/(key+'.bin')).read_bytes()
    assert hashlib.sha256(data).hexdigest()==key
    raw=gzip.decompress(data)
    cases+=raw.count(b'"plans":[')
    plans+=raw.count(b'"steps":[')
    steps+=raw.count(b'"actionId":')
    if b'manual_switch' in raw:
        for row in json.loads(raw)['rows']:
            for p in row['plans']:
                switches=[i+1 for i,s in enumerate(p['file']['input']['steps']) if s['actionId']=='manual_switch']
                if switches:changed.append(dict(block=key,row=row['id'],plan=p['file']['key'],steps=switches))
    if len(seen)%1000==0: print(len(seen),cases,plans,steps,len(changed), flush=True)
report={'version':m['oldVersion'],'axisSource':m['version'],'blocks':len(seen),'cases':cases,'plans':plans,'steps':steps,'manualSwitch':changed}
(z/'versioning'/'manual-scope.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
print('input',len(seen),cases,plans,steps,'manual switch plans',len(changed))
