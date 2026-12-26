"""Export the highest scoring configuration per driver, energy and public division.
The selected builds come from the four slots of one scored row, never from the
independent marginal frequencies. Run after joint-coverage and joint-pack.
"""
import csv, gzip, hashlib, json, sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode

root, presets = map(Path, sys.argv[1:3])
partial = '--preview' in sys.argv
read = lambda p: json.loads(p.read_bytes())
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
board = read(presets/'home.json')
assert board['partial']==partial
base = root/'reports'/board['joint']['rules']
out = base/('examples-preview' if partial else 'examples')
out.mkdir(exist_ok=True, parents=True)
source = base/('all-progress' if partial else 'all')
meta = read(source/'manifest.json')
assert meta['complete'] != partial and meta['gear']==board['joint']['rules']
details = root/'tabulated'/meta['script'] if partial else source/'分档明细'
names = {r['id']:r['name'] for r in read(Path('packages/engine/src/data/release-roster.json'))}
names.update({'1001':'侦探（雾宁）','1002':'侦探（海基）','1501':'灰姑娘（厄什栗）'})
kinds = [('上榜原装','stock',0),('同轴联换','fixed',8),('联换重排','paired',9)]
roster = {(s['slug'],s['opening']):s for s in board['groups']}
report = []
actors = set()
matched = []
for section in meta['files']:
    num,slug,opening = section['idx'],section['group'],section['opening']
    division = roster.get((slug,opening))
    if partial and (not division or division['count']<816):
        continue
    assert division and division['count'] in (816,23256)
    data = presets/'roster'/(division['index']+'.json')
    assert digest(data)==division['index']
    table = read(data)
    assert table['rules']==board['rules'] and table['version']==board['version']
    winners = {}
    pool = defaultdict(int)
    for key,slots,slot,regular,extra,_ in table['rows']:
        members = [slots[k:k+4] for k in range(0,16,4)]
        lead = members[slot]
        pool[lead]+=1
        for path,metrics in [('常规',regular),('进阶',extra)]:
            if not metrics:
                continue
            for label,kind,col in kinds:
                # The browser uses full total damage then swaps, steps and id.
                rank = (-metrics[col],metrics[1],metrics[2],key)
                value = (rank,path,slot,members,metrics)
                previous = winners.get((lead,kind))
                if previous is None or previous[0]>rank:
                    winners[lead,kind] = value
    assert sum(pool.values()) == division['count']
    assert len(pool) == (21 if slug=='native' else 1)
    assert len(winners)==3*len(pool)
    actors.update(pool)
    origin = details/(f'{num:03d}.csv.gz')
    assert digest(origin)==section['detail']
    needed={(rank[-1],route) for rank,route,*_ in winners.values()}
    selected=defaultdict(dict)
    with gzip.open(origin,'rt',encoding='utf-8-sig',newline='') as stream:
        body=csv.reader(stream)
        head=next(body)
        assert head[:2]==['阵容编号','轴']
        for cells in body:
            k=(cells[0],cells[1])
            if k in needed:
                row=dict(zip(head,cells,strict=True))
                pos=int(row['队员槽位'])-1
                assert pos not in selected[k]
                selected[k][pos]=row
    assert set(selected)==needed
    for lead in sorted(pool):
        for label,kind,col in kinds:
            rank,path,slot,members,m = winners[lead,kind]
            key = rank[-1]
            picks=selected[key,path]
            p=picks[slot]
            assert len(picks)==4 and p['身份']=='主控' and p['角色']==names[lead]
            use = kind=='fixed' or (kind=='paired' and p['重排取装']=='联换')
            rows = []
            for s,actor in enumerate(members):
                r=picks[s]
                assert r['角色']==names[actor] and r['重排取装']==p['重排取装']
                assert all(abs(float(r[k])-m[i]/60)<0.0051 for i,k in [(0,'原装DPS'),(8,'同轴团队DPS'),(9,'重排保优DPS')])
                rows.append(r['重排保优实际配装'] if col==9 else r['团队同轴所用配装'] if use else r['原装'])
            motive,gear,book,notes=rows[slot].split('｜')
            link='https://sp.soramax.xyz/?'+urlencode(dict(board=slug,opening=opening,driver=lead,axis='regular' if path=='常规' else 'advanced',pick=key,gear=kind))
            family='历史实装' if slug.startswith('restored/') else '原生全角色' if slug=='native' else '原生对照'
            item={'开局':opening,'基准池':family,'档位':division['label'],'口径':label,'主控':names[lead],'潜能':p['潜能'],
                  '可选队伍':pool[lead],'动机':motive,'行装':gear,'启示':book,'附记':notes,
                  '全队DPS':f'{m[col]/60:.2f}','主控DPS':p[{0:'原装本人DPS',8:'同轴本人DPS',9:'重排本人DPS'}[col]],
                  '起始手法':path,'同起点原装DPS':f'{m[0]/60:.2f}','同起点同轴联换DPS':f'{m[8]/60:.2f}',
                  '相对原装变化%':f'{(m[col]/m[0]-1)*100:.3f}','最终装备':'联换' if use else '原装',
                  '主控物品ID':p['重排保优实际ID'] if col==9 else p['联合ID'] if use else p['原装ID'],'整队详情':link,'分档':num,'阵容编号':key}
            for j,s in enumerate(v for v in range(4) if v!=slot):
                item[f'队友{j+1}']=names[members[s]]+' P'+picks[s]['潜能']
                item[f'队友{j+1}实际配装']=rows[s]
            report.append(item)
            if slug=='native':
                matched.append((opening,lead,kind))
    print(num,opening,slug,len(pool),len(winners),flush=True)
if not partial:
    assert len(meta['files'])==len(roster)==138
    assert len(report)==(136+2*21)*3
    assert len(set(matched))==126 and set(actors)==set(names)
assert report
def emit(file, entries):
    f=out/file
    temp=f.with_suffix('.tmp')
    with temp.open('w',encoding='utf-8-sig',newline='') as stream:
        writer=csv.DictWriter(stream,fieldnames=list(report[0]))
        writer.writeheader()
        writer.writerows(entries)
    temp.replace(f)
emit('分档主控与全队实际配装.csv',report)
if not partial:
    compact=[r for r in report if r['基准池']=='原生全角色' and r['口径']=='联换重排']
    assert len(compact)==42
    emit('全角色双开局配装示例.csv',compact)
(out/'summary.json').write_text(json.dumps(dict(rules=board['rules'],version=board['version'],partial=partial,
    drivers=sorted(actors),scored=len(report),native=len(matched)),ensure_ascii=False,indent=1),'utf8')
print(len(report),'examples',len(actors),'drivers')
