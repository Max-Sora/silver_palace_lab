"""Small set of common, approved lineups. Never walk a user's storage."""
from pathlib import Path
import sys,json,gzip,hashlib
root=Path(sys.argv[1])
read=lambda p:json.loads(gzip.decompress(p.read_bytes()) if p.suffix in ('.gz','.bin') else p.read_bytes())
a=read(Path((root/'axes.path').read_text().strip()))
p=root/'axes'/a['axisEngine']
binding=root/'versioning/basis-change.json'
live=read(binding)['publish']if binding.exists()else a['rules']
out={}
def include(f):
    assert f['rules'] in (a['rules'],live) and f['input']['enemyId']=='standard_boss_80'
    out[f['key']]=f
for sample in read(root/'samples.json'):
    path=p/(sample['block']+'.gz')
    if not path.exists(): continue
    row=next(r for r in read(path)['rows']if r['id']==sample['id'])
    for plan in row['plans']: include(plan['file'])
if len(sys.argv)>2:
    board=Path(sys.argv[2])
    def block(k,suffix='.bin'):
        file=board/'roster'/(k+suffix)
        assert hashlib.sha256(file.read_bytes()).hexdigest()==k
        return read(file)
    home=read(board/'home.json')
    assert home['rules']in(a['rules'],live)
    for g in home['groups']:
        if not g['slug'].startswith('restored/'):continue
        rows=block(g['index'],'.json')['rows']
        tops=set()
        for col in [0,8,9]:
            for both in [False,True]:
                def advanced(row):return bool(both and row[4] and row[4][col]>row[3][col])
                def score(row):return row[4 if advanced(row)else 3][col]
                if not all(len(r[3])>col for r in rows):continue
                leaders=sorted(rows,key=score,reverse=True)
                for r in leaders[:2 if g['opening']==100 and g['slug'].startswith('restored/latest/') else 1]:
                    tops.add((r[0],r[5],int(advanced(r))))
        for uid,k,i in sorted(tops):include(next(row for row in block(k)['rows'] if row['id']==uid)['plans'][i]['file'])
(root/'highlights.json').write_text(json.dumps(list(out.values()),ensure_ascii=False),'utf8')
print(len(out),'highlights')
