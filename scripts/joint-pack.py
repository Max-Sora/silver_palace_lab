"""Create a versioned static site from committed inputs and completed joint blocks.

Usage: python scripts/joint-pack.py WORKSPACE APPROVED_PRESETS [--preview | --stage]
The preview is separate and never emitted under the public release path.
"""
from pathlib import Path
import os, sys, json, hashlib, gzip
from collections import Counter, defaultdict

root, base=map(Path, sys.argv[1:3])
preview='--preview' in sys.argv
stage='--stage' in sys.argv
ready_only='--ready-only' in sys.argv
assert not ready_only or preview
assert not (stage and preview)
binding_path=root/'versioning/basis-change.json'
bound=binding_path.exists()
if not preview or bound:
    verifier=hashlib.sha256((root/('audit-live.cjs'if bound else 'audit.cjs')).read_bytes()).hexdigest()
def read(p):
    data=p.read_bytes()
    return json.loads(gzip.decompress(data) if p.suffix in ['.gz','.bin'] else data)
def dump(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
def sha(data):return hashlib.sha256(data).hexdigest()
def manifest(job):
    mf=read(Path((root/(job+'.path')).read_text().strip()))
    engine=mf['axisEngine' if job=='axes' else job+'Engine']
    assert sha((root/(job+'.cjs')).read_bytes())==engine
    return mf,root/job/engine
def put(p,data):
    p.parent.mkdir(parents=True,exist_ok=True)
    t=p.with_name(p.name+'.'+str(os.getpid())+'.tmp')
    with t.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    t.replace(p)
def address(sub,obj,raw=False,compress=True):
    b=obj if raw else dump(obj)
    if compress:b=gzip.compress(b,compresslevel=4,mtime=0)
    key=sha(b);path=dest/sub/(key+('.bin' if compress else '.json'))
    if not path.exists() or path.stat().st_size!=len(b): put(path,b)
    return key
def public_source(sub,key,suffix='.bin'):
    f=base/sub/(key+suffix)
    raw=f.read_bytes()
    assert sha(raw)==key
    return json.loads(gzip.decompress(raw) if suffix=='.bin' else raw)
def copy_clock(key):
    if key in copied:return
    data=(base/'clock'/(key+'.bin')).read_bytes()
    assert sha(data)==key
    dst=dest/'clock'/(key+'.bin')
    if not dst.exists()or dst.stat().st_size!=len(data):put(dst,data)
    copied.add(key)
def metrics(p):
    r=p['row']
    values=[r[x] for x in ('damage','switches','steps')]+[p['overlap'],p['ultimates'],r['dps'],p['own'],p['field']]
    if p.get('joint'):
        t=p['joint'];runs=t['paired']['runs']
        fixed=t['team']['score']['damage']
        for x in runs: assert x['calls']==t['paired']['budget']
        assert r['damage']==runs[0]['grid'][0]['score']['damage']
        assert fixed==runs[1]['grid'][0]['score']['damage']
        replanned=max(x['grid'][x['selected']]['score']['damage'] for x in runs)
        assert replanned>=fixed>=r['damage']
        # The support matrix needs the actual carry impact under each
        # treatment. Home ranking uses totals only and omits these last two.
        winner=runs[t['pick']]
        top=winner['grid'][winner['selected']]['score']
        assert top['damage']==replanned and t['pick']==int(runs[1]['grid'][runs[1]['selected']]['score']['damage']>runs[0]['grid'][runs[0]['selected']]['score']['damage'])
        values.extend([fixed,replanned,t['team']['score']['own'][r['driver']],top['own'][r['driver']]])
    return values
def prepare(b,tier):
    k=b['key']
    ax=axesdir/(k+'.gz')
    if not ax.is_file():
        if preview or stage:return
        raise ValueError('missing axes '+k)
    f=geardir/(k+'.gz') if tier=='main' else refdir/(k+'.gz') if refdir else None
    if f and not f.is_file():
        if stage or ready_only or bound:return
        if not preview:raise ValueError('not computed '+str(f))
        f=None
    if not preview or bound:
        batch=m if tier=='main' else ref
        proof=root/'verified'/verifier/batch['version']/(k+'.json')
        if not proof.exists() and (stage or preview):return
        cert=read(proof)
        assert cert['ax']==sha(ax.read_bytes()) and cert['joint']==sha(f.read_bytes())
        assert cert['version']==batch['version'] and cert['rules']==batch['rules'] and cert['code']==verifier
        assert cert['live']==live
        assert cert['source']==k and cert['regular']==24 and cert['group']==b['group'] and cert['part']==b['part']
        assert cert['planned']==batch['replan']*2*(24+cert['advanced'])
    receipt=cache/(k+('.json' if f else '.axis.json'))
    if receipt.exists():
        d=read(receipt)
        if d['version']==version and (dest/'roster'/(d['block']+'.bin')).exists():
            for key in d['clock']:copy_clock(key)
            return d
    existing=public_source('roster',k)
    assert existing['rule']==m['oldVersion']
    orig={t['id']:t for t in existing['rows']}
    src=read(ax)
    assert src['version']==a['version'] and src['key']==k and len(src['rows'])==len(orig)==24
    choices={}
    if f:
        content=read(f)
        assert content['key']==k and content['version']==(m if tier=='main' else ref)['version']
        choices={r['id']:r['plans']for r in content['rows']}
        assert choices.keys()==orig.keys()
    stats=Counter()
    clocks=[];summaries=[];rows=[]
    for r in src['rows']:
        ident=r['id'];old=orig.pop(ident)
        assert r['budget']==(m['offline'] if tier=='main' else m['reference'])
        assert r['calls']==2*r['budget']
        checks=r['exact']
        assert len(checks)==len(old['plans'])
        for check,prev in zip(checks,old['plans']):
            assert check['old']==prev['row']['damage']and check['key']==prev['file']['key']
            stats['old']+=1
            stats['failedOld']+=int(bool(check.get('issue')))
            stats['oldIneligible']+=int(not check.get('eligible'))
        history=old.get('history')
        if history:
            if history.get('clock'):
                copy_clock(history['clock']);clocks.append(history['clock'])
            history['compare']={'old':old['plans'][-1]['row']['dps'],'cold':r['cold'],'warm':r['warm'],'seed':m['seed']}
        else: history={'axes':[],'previous':[]}
        history['migration']={'version':m['oldVersion'],'rules':m['oldRules'],'checks':checks,'repairs':r['repairs']}
        if f:assert len(choices[ident])==len(r['plans'])
        stats['rows']+=1
        stats['searchCalls']+=r['calls']
        stats['fallback']+=int('fallback'in r)
        stats['advanced']+=len(r['plans'])-1
        original=old['plans'][0]['file']['input']['team']
        values=[]
        for route,p in enumerate(r['plans']):
            row=p['row']
            assert row['key']==p['file']['key'] and p['file']['rules']==m['rules']
            assert p['file']['input']['team']==original
            assert row['seconds']==60 and row['opening']==b['opening']
            assert row['route']==('advanced'if route else 'regular')
            assert not route or p['overlap']>0 and row['damage']>values[0][0]
            if f:
                j=choices[ident][route]
                assert j['key']==row['key']and len(j['personal'])==4
                if bound:
                    assert p['file']['input']['enemyId']==binding['benchmark']['id']
                    key=cert['rebased'][row['key']]
                    assert key!=row['key'] and len(key)==64
                    row['key']=p['file']['key']=j['key']=key
                    p['file']['rules']=live
                p['joint']=j
                stats['joint']+=1
                stats['gain']+=int(j['team']['score']['damage']>row['damage'])
            values.append(metrics(p))
            stats['verified']+=1
        rows.append(dict(id=ident,plans=r['plans'],budget=r['budget'],calls=r['calls'],history=history))
        first=r['plans'][0]['row']
        members=first['members']
        summaries.append(dict(id=ident,values=values,adjustments=[[v['potential'],v['motive'],v['refinement']]for v in members],
            stamp=sha(json.dumps(original,sort_keys=True).encode())[:20],enemy=first['enemyId'],
            slots=''.join(v['id']for v in members),driver=first['driver']))
    assert not orig
    block=address('roster',dict(rule=version,rows=rows))
    receipt_data=dict(version=version,stats=stats,rows=summaries,block=block,clock=sorted(set(clocks)))
    put(receipt,dump(receipt_data))
    return receipt_data

a,axesdir=manifest('axes')
m,geardir=manifest('gear')
ref,refdir=manifest('extra') if (root/'extra.path').exists() else (None,None)
assert m['axisVersion']==a['version']and m['rules']==a['rules']
if ref:assert ref['axisVersion']==a['version']and ref['rules']==a['rules']
if not preview:assert ref and len(ref['blocks'])+len(m['blocks'])==len(a['blocks'])
old=read(base/'home.json')
assert old['rules']==m['oldRules']and old['version']==m['oldVersion']
auracode=sha((root/'joint-auras.cjs').read_bytes()) if (root/'joint-auras.cjs').exists() else None
if not preview:assert auracode, 'missing aura sensitivity program'
auradir=(root/'auras'/auracode/m['version']) if auracode else None
binding=read(binding_path) if bound else None
live=binding['publish'] if bound else m['rules']
if binding:
    assert binding['rules']==m['rules'] and live==(root/'live.txt').read_text().strip()
    assert binding['benchmark']['id']=='standard_boss_80' and binding['changedTarget']=='thought_exp_max'
version=sha(dump([m['version'],live,ref and ref['version'],sha(Path(__file__).read_bytes()),auracode,('preview-joint' if ready_only else 'preview')if preview else verifier]))
dest=root/('preview'if preview else 'release')/live/'presets'
rec=root/'receipts'/live
cache=rec/'packed'/version
copied=set()
groups=[]
stats=Counter()
rollup=defaultdict(list)
byGroup=defaultdict(list)
for block in a['blocks']:byGroup[block['group']].append(block)
for index,g in enumerate(old['groups']):
    is_main=g['slug'].startswith('restored/')
    assert is_main==(index<68)
    if preview and index>=68 and index not in (68,70):continue
    source=public_source('roster',g['index'],'.json')
    assert source['version']==old['version']and len(source['rows'])==g['count']
    packed={}
    caution={}
    for b in byGroup[index]:
        d=prepare(b,'main' if is_main else 'reference')
        if d is None:continue
        stats.update(d['stats'])
        if is_main and not stage and d['stats']['joint']:
            path=auradir/(b['key']+'.json') if auradir else None
            if path and path.is_file():
                check=read(path)
                assert check['engine']==auracode and check['version']==m['version']
                assert check['key']==b['key'] and check['source']==sha((geardir/(b['key']+'.gz')).read_bytes())
                assert {x['id']for x in check['rows']}=={x['id']for x in d['rows']}
                for row in check['rows']:
                    if row.get('sensitivity'):caution[row['id']]=row['sensitivity']
                stats['auraChecks']+=check['checks']
            elif not preview:raise ValueError('aura sensitivity not replayed: '+b['key'])
        for meta in d['rows']:
            assert meta['id'] not in packed
            packed[meta['id']]=d['block'],meta,b['key']
    if stage:
        print('sealed',index,len(packed),'/',g['count'],flush=True)
        continue
    if not preview:assert len(packed)==g['count']
    if not packed:continue
    rows=[];summary=[];teams=set()
    for oldrow in source['rows']:
        ident,slots,driver=oldrow[:3]
        if ident not in packed:continue
        block,meta,key=packed.pop(ident)
        assert key==oldrow[5]and slots==meta['slots']and driver==meta['driver']
        values=meta['values']
        row=[ident,slots,driver,values[0],values[1] if len(values)>1 else None,block]
        rows.append(row)
        teams.add(tuple(sorted(slots[i:i+4] for i in range(0,len(slots),4))))
        if is_main:
            compact=[*row[:3],row[3][:10],row[4][:10] if row[4] else None,row[5]]
            entry=[compact,meta['adjustments'],meta['stamp'],meta['enemy']]
            if ident in caution:entry.append(caution[ident])
            summary.append(entry)
    assert not packed
    if not preview:assert len(teams)==g['teams']
    idx=address('roster',dict(version=version,rules=live,rows=rows),compress=False)
    groups.append(dict(g,index=idx,count=len(rows),teams=len(teams)))
    if is_main:rollup[str(g['opening'])].extend([[idx]+s for s in summary])
    print('division',index,len(rows),len(teams),stats['joint'])
if stage:
    print('sealed total',stats)
    sys.exit()
if not preview:
    assert stats['rows']==157488 and stats['verified']==stats['joint']
    assert len(copied)==2312
    assert all(len(rollup[k])==27744 for k in ['100','0'])
recommend={k:address('recommend',dict(version=version,rows=v))for k,v in rollup.items()}
board=dict(rules=live,version=version,archiveVersion=version,pool=old['pool'],partial=preview,groups=groups,
    budget=m['offline']*2,summary=dict(stats,scenarios=stats['rows'],baseGroups=len(old['groups'])),recommend=recommend,
    joint={'rules':m['version'],'reference':ref and ref['version'],'seed':m['seed'],'budget':m['replan']})
# Isolated post-freeze timing experiment. The optional supporting block never
# contributes metrics to an actual rank or an editable timeline.
delta=root/'reports'/m['version']/'evidence'/'after-cutoff'
if (delta/'manifest.json').exists():
    import csv
    impact=read(delta/'manifest.json')
    assert impact['firstGear']==m['version'] and impact['first']==live and impact['second']!=live
    assert impact['experiment']=='a64e64f80d2109766b675eb409372718640b80d8'
    assert impact['blocks']==476 and impact['comparisons']==21760
    p=delta/'计时变化逐队.csv'
    assert sha(p.read_bytes())==impact['files'][p.name]
    bundles=defaultdict(lambda:defaultdict(dict))
    with p.open(encoding='utf-8-sig',newline='')as fp:
        for rec0 in csv.DictReader(fp):
            mode={'原装定轴':'stock','联换定轴':'fixed','重排保优':'paired'}.get(rec0['阶段'])
            if not mode:continue
            bucket=bundles[rec0['开局']][rec0['档位']+'-'+mode]
            assert rec0['队友'] not in bucket
            bucket[rec0['队友']]=[int(rec0[col]) for col in ('主榜灰总伤','主榜侦总伤','新计时灰总伤','新计时侦总伤')]
    assert set(bundles)=={'0','100'} and all(len(t)==12 and all(len(items)==680 for items in t.values())for t in bundles.values())
    board['timing']={k:address('recommend',dict(version=version,opening=int(k),source=live,other=impact['second'],
                         revision=impact['experiment'],rows=v))for k,v in bundles.items()}
if (rec/'directory.json').exists():
    idx=read(rec/'directory.json')
    assert idx['rules']==board['rules'] and len(idx['entries'])==3058
    if preview:
        for sub in ['team','original','quick']:
            src=root/'release'/live/'presets'/sub
            if not src.exists():continue
            (dest/sub).mkdir(exist_ok=True,parents=True)
            for f in src.iterdir():
                if f.suffix not in ['.json','.bin']:continue
                target=dest/sub/f.name
                if f.name=='keys.json' or not target.exists() or target.stat().st_size!=f.stat().st_size:put(target,f.read_bytes())
else:
    assert preview
    idx=dict(schema=1,rules=live,groups=[],entries=[])
idx['board']=board
if (rec/'findings.json').exists():idx['findings']=read(rec/'findings.json')
put(dest/'index.json',dump(idx))
put(dest/'home.json',dump(board))
put(cache/'summary.json',dump(board))
print('ready',dest,version,len(groups),dict(stats))
