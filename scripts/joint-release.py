"""Build a self-contained official static release or an explicitly marked local-only trial.
Only traverse public index links: old cache siblings and unreferenced inputs never enter the zip.
Usage: python scripts/joint-release.py <work> <policy.txt> [--trial]
"""
from pathlib import Path
from collections import Counter
import base64,hashlib,sys,json,gzip,zipfile,re
root,policy=map(Path,sys.argv[1:3])
trial='--trial'in sys.argv
dist=Path('apps/web/dist')
rules,code=(dist/'build-fingerprint.txt').read_text('ascii').split()
assert rules==(root/('live.txt'if (root/'versioning/basis-change.json').exists()else'rules.txt')).read_text().strip()
assert (dist/'sp-lab.svg').exists()
src=root/('preview'if trial else 'release')/rules/'presets'
prefix='SP-V6-Joint-LOCAL-TEST'if trial else 'SP-V6-Joint'
read=lambda f:json.loads(f.read_bytes())
sha=lambda b:hashlib.sha256(b).hexdigest()
high=re.compile(r'^[0-9a-f]{64}$')
assert high.fullmatch(rules) and high.fullmatch(code)
index=read(src/'index.json')
board=index['board']
assert board==read(src/'home.json')
assert board['rules']==index['rules']==rules and board['partial']==trial
quick=read(src/'quick/keys.json')
assert quick['rules']==rules and quick['loadout']==code
if not trial:
    assert len(board['groups'])==138 and board['summary']['rows']==157488
    assert board['summary']['joint']==board['summary']['verified']
    assert board['summary']['scenarios']+board['summary']['advanced']==board['summary']['verified']
    assert len(index['entries'])==3058 and index['findings']
    expected=read(root/'receipts'/rules/'public-gear.json')
    assert len(quick['refs'])==expected['count']and expected['loadout']==code and expected['rules']==rules
    assert board['summary']['baseGroups']==138
    assert read(root/'reports'/board['joint']['rules']/'all'/'manifest.json')['complete']
csp=policy.read_text('utf8').strip()
assert '\n' not in csp and "default-src 'self'" in csp
html=(dist/'index.html').read_text(encoding='utf8')
for inline in re.findall(r'<script>(.*?)</script>',html,re.S)+re.findall('onclick="(.*?)"',html):
    h=base64.b64encode(hashlib.sha256(inline.encode()).digest()).decode()
    assert "'sha256-"+h+"'"in csp
assets={p.relative_to(dist).as_posix():p for p in dist.rglob('*')if p.is_file()and p.relative_to(dist).parts[0]!='presets' and p.suffix!='.map' and p.name!='build-fingerprint.txt'}
def item(sub,k,ext='bin'):
    assert high.fullmatch(k),k
    name=f'{sub}/{k}.{ext}'
    assets['presets/'+name]=src/name
    return src/name
for k in ['index.json','home.json','quick/keys.json']:
    assets['presets/'+k]=src/k
for start,key in board['recommend'].items():
    top=json.loads(gzip.decompress(item('recommend',key).read_bytes()))
    assert top['version']==board['version']
    if not trial:assert len(top['rows'])==27744
for opening,key in board.get('timing',{}).items():
    experiment=json.loads(gzip.decompress(item('recommend',key).read_bytes()))
    assert experiment['version']==board['version'] and experiment['opening']==int(opening)
    assert experiment['source']==rules!=experiment['other'] and len(experiment['rows'])==12
    assert all(len(rows)==680 for rows in experiment['rows'].values())
for key,ref in quick['refs'].items():
    o=json.loads(gzip.decompress(item('quick',ref).read_bytes()))
    assert o['key']==key and o['result']
for r in index['entries']:
    assert r['kind']=='fixed'
    item('team',r['row']['key'],'json')
    if r.get('archive'):item('original',r['archive'],'json')
blocks={}
for gr in board['groups']:
    i=read(item('roster',gr['index'],'json'))
    assert i['version']==board['version']and i['rules']==rules and len(i['rows'])==gr['count']
    for r in i['rows']:
        assert r[5]not in blocks or blocks[r[5]]==gr['index']
        blocks[r[5]]=gr['index']
        for v in r[3:5]:
            if v:assert len(v)>=12 and v[9]>=v[8]>=v[0]>0
if not trial:assert len(blocks)==6562
for j,k in enumerate(blocks):
    content=gzip.decompress(item('roster',k).read_bytes())
    assert board['version'].encode() in content and rules.encode() in content
    for part in re.findall(rb'"clock":"([a-f0-9]{64})"',content):item('clock',part.decode())
    if (j+1)%500==0:print('parsed',j+1,'/',len(blocks),flush=True)
if not trial:
    assert sum(f.startswith('presets/clock/')for f in assets)==2312
    assert sum(f.startswith('presets/original/')for f in assets)==len(set(q['archive']for q in index['entries']if q.get('archive')))
tmp=root/(prefix+'.tmp')
out=root/(prefix+'.zip')
stat=Counter()
manifest={}
keys=[root.parent.parent.name.encode(),b'file://',b'BEGIN OPENSSH PRIVATE KEY',b'localhost:18',b'127.0.0.1:5163',b'C:\\Users\\']
keys=[k for k in keys if k and (k!=root.parent.parent.name.encode() or k.startswith(b'.') and len(k)>4)]
if sys.platform=='win32' and len(Path.home().name)>=6:keys.append(Path.home().name.encode())
with zipfile.ZipFile(tmp,'w',zipfile.ZIP_STORED,allowZip64=True)as package:
    for rel,f in sorted(assets.items()):
        assert not f.is_symlink() and f.resolve().is_relative_to((src if rel.startswith('presets/') else dist).resolve())
        assert not rel.startswith('/') and '..'not in rel and not any(x in rel for x in ('\\','\n','\r',':'))
        data=f.read_bytes()
        h=sha(data)
        if rel.startswith('presets/'):
            body=gzip.decompress(data)if rel.endswith('.bin')else data
            assert all(k not in body for k in keys),rel
            if rel.startswith('presets/team/'):
                s=json.loads(data)
                assert s['rules']==rules and s['key']==f.stem
            elif high.fullmatch(f.stem):assert h==f.stem
        elif f.suffix in ('.html','.js','.json','.cjs','.css'):
            assert all(k not in data for k in keys if k!=b'file://'),rel
        manifest[rel]=h
        stat[rel.split('/')[1] if rel.startswith('presets/') else 'dist']+=1
        package.writestr('site/'+rel,data)
    package.writestr('checksums.json',json.dumps(manifest,sort_keys=True))
    package.write('scripts/serve-release.py','serve.py')
    package.writestr('csp.txt',csp)
    package.writestr('start.cmd','@echo off\r\ncd /d "%~dp0"\r\npython -X utf8 serve.py --port 18973 --open\r\npause\r\n')
    package.writestr('README.txt',('本机部分数据测试包，禁止部署。' if trial else 'V6 联合配装 · 正式版。')+
        '解压后使用 Python 3.11+ 启动 start.cmd，或执行 python serve.py --verify --port 18973 并打开 http://127.0.0.1:18973/ 。\n'
        '本机模式只监听回环地址。配装、开局、排序各自独立，原生研究档与转制榜分开。\n'
        '规则 '+rules+'\n索引 '+board['version']+'\n换装 '+code+'\n')
with zipfile.ZipFile(tmp)as package:
    assert not package.testzip()
    assert len(package.namelist())==len(assets)+5
tmp.replace(out)
with out.open('rb')as stream:
    check=hashlib.file_digest(stream,'sha256').hexdigest()
out.with_suffix('.sha256').write_text(check+'  '+out.name+'\n','ascii')
report=dict(sha256=check,board=board['version'],rules=rules,loadout=code,trial=trial,files=len(manifest),bytes=out.stat().st_size,items=stat)
print(json.dumps(report))
out.with_suffix('.json').write_text(json.dumps(report,indent=2),'utf8')
