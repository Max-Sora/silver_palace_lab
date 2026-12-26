"""Tabulate the separate native, equal-rank, four-note experiment. Never alter ranking inputs."""
from pathlib import Path
from collections import Counter
import sys,gzip,csv,json,hashlib
work=Path(sys.argv[1])
complete='--complete'in sys.argv
read=lambda q:json.loads(gzip.decompress(q.read_bytes())if q.suffix=='.gz'else q.read_bytes())
sig=hashlib.sha256((work/'joint-notes.cjs').read_bytes()).hexdigest()
g=read(Path((work/'gear.path').read_text().strip()))
source=work/'funded'/g['axisVersion']/sig
out=work/'reports'/g['version']/'notes'
out.mkdir(exist_ok=True,parents=True)
def dps(v):return f'{v/60:.2f}'
def roster(k,name):return {'1001':'侦探（雾宁）','1002':'侦探（海基）','1501':'灰姑娘（厄什栗）'}.get(k,name)
def kit(m):return m['motive']+' · '+m['book']+' · '+'、'.join(m['terms'])
def csvfile(name,rows):
    dest=out/(name+'.csv')
    with dest.with_suffix('.tmp').open('w',encoding='utf-8-sig',newline='')as f:
        if rows:
            w=csv.DictWriter(f,fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
    dest.with_suffix('.tmp').replace(dest)
table=[];detail=[];invalid=[];index=[];reasons=Counter()
for file in sorted(source.glob('*.gz'),key=lambda f:(-int(f.stem.split('-')[0]),f.stem)):
    q=read(file)
    assert q['code']==sig and q['rule']==g['rules']
    data={'开局':q['opening'],'主控ID':q['actor'],'阵容编号':q['id'],'空附记原轴指纹':q['key']}
    index.append((file.name,hashlib.sha256(file.read_bytes()).hexdigest()))
    if 'invalid'in q:
        invalid.append({**data,'原时点首个失败':str(q['invalid'])})
        continue
    base=q['original']['damage']
    higher=q['selected']['score']['damage']
    lead=q['driver']
    actor=q['funded'][lead]
    assert q['actor']==actor['id']
    origin,rerun=q['winning']
    common={**data,'主控':roster(q['actor'],actor['name']),'原时点需修复':bool(q.get('repairs'))}
    gain=rerun-origin
    table.append({**common,'无附记档DPS另列':dps(q['oldDamage']),'有附记参照DPS':dps(base),'同轴全队联换DPS':dps(higher),
        '同轴提升%':round(100*(higher/base-1),4),'原装重排DPS':dps(origin),'联换重排DPS':dps(rerun),
        '重排净差':dps(gain),'重排保优DPS':dps(max(origin,rerun)),'同轴参照主控':kit(actor),'同轴联换主控':kit(q['final'][lead]),
        '每侧重排预算':q['config']['budget'],'种子':q['config']['seed']})
    for j,c in enumerate(q['studies']):
        stats=c['check']
        before=q['funded'][j];after=q['final'][j]
        assert before['id']==after['id']
        patch=q['selected']['edits'].get(str(j),{})
        m={**q['input']['team'][j],**patch}
        assert [t['level']for t in m['revelationResearch']]==[0,0,0,1]
        assert len({t['id']for t in m['revelationResearch']})==4
        assert stats['legal']+sum(stats['failures'].values())==stats['distinct']
        reasons.update(stats['failures'])
        detail.append({**common,'槽位':j+1,'成员':roster(before['id'],before['name']),
            '入选动机编号':m['motiveId'],'入选行装':','.join(m['gearIds']),'入选书号':m['revelationId'],
            '参照':kit(before),'联合入选':kit(after),'动机数':stats['motives'],'不同附记方案':stats['notes'],
            '交叉候选数':stats['distinct'],'交叉合法数':stats['legal'],'交叉新增回放':stats['runs'],'交叉复用':stats['hits'],
            '单人初筛团队DPS':dps(stats['oldScore']),'显式交叉后团队DPS':dps(c['winner']['score']['damage']),
            '因补交叉提高DPS':dps(c['winner']['score']['damage']-stats['oldScore']),'四人整体采用后团队DPS':dps(higher)})
assert len(set((r['开局'],r['主控ID']) for r in table))==len(table)
if complete:
    assert len(table)+len(invalid)==42 and len(detail)==4*len(table)
    assert len(set((r['开局'],r['主控ID'])for r in table+invalid))==42
csvfile('原生档四槽同预算',table)
csvfile('全员动机附记交叉',detail)
csvfile('未完成对照',invalid)
csvfile('动机附记交叉失败',[{'原因':k,'次数':n}for k,n in reasons.most_common()])
info=dict(rules=g['rules'],executable=sig,full=complete,expected=42,attempted=len(index),invalid=invalid,files=index,
    arms=len(detail),cross=sum(c['交叉候选数']for c in detail),legal=sum(c['交叉合法数']for c in detail),
    extraWins=sum(float(c['因补交叉提高DPS'])>0 for c in detail))
(out/'manifest.json').write_text(json.dumps(info,ensure_ascii=False,indent=1),'utf8')
print({k:v for k,v in info.items()if k not in ['files','invalid']},'invalid',len(invalid))
