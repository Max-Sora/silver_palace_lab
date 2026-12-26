"""Spot-check the served release against the extracted local package. GET only, bounded traffic."""
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
import argparse,json,hashlib,gzip,re,time
parser=argparse.ArgumentParser()
parser.add_argument('preview',type=Path)
parser.add_argument('url')
parser.add_argument('out',type=Path)
parser.add_argument('--release',default='')
parser.add_argument('--trial',action='store_true')
a=parser.parse_args()
audit=[]
base=a.url.rstrip('/')+'/'
read=lambda f:json.loads(f.read_bytes())
local=a.preview/'site'
index=read(local/'presets/index.json')
b=index['board']
assert b==read(local/'presets/home.json')
assert b['partial']==a.trial
if a.trial:assert urlsplit(base).hostname in ['127.0.0.1','localhost']
manifest=read(a.preview/'checksums.json')
entries={'','presets/index.json','presets/home.json','presets/quick/keys.json'}
mime={'.js':{'text/javascript','application/javascript'},'.css':{'text/css'},
    '.json':{'application/json'},'.webp':{'image/webp'},'.svg':{'image/svg+xml'}}
def get(path):
    dest=manifest[path or 'index.html']
    for trial in range(3):
        t=time.monotonic()
        try:
            req=Request(base+path,headers={'Accept-Encoding':'gzip','User-Agent':'SP-Lab/6 release-check'})
            with urlopen(req,timeout=45)as f:
                assert f.status==200 and urlsplit(f.geturl()).netloc==urlsplit(base).netloc
                buf=f.read()
                if f.headers.get('Content-Encoding')=='gzip':buf=gzip.decompress(buf)
                digest=hashlib.sha256(buf).hexdigest()
                version=f.headers.get('X-SP-Release')
                policy=f.headers.get('Cache-Control','')
                csp=f.headers.get('Content-Security-Policy','')
                # A CDN may keep an unchanged, hash-checked asset from the last edition.
                # The mutable entry points must always be from this edition.
                if path in entries:
                    if a.release:assert version==a.release,(path,version)
                    assert 'no-store'in policy,(path,policy)
                suffix=Path(path).suffix
                if suffix in mime:assert f.headers.get_content_type() in mime[suffix],(path,f.headers.get_content_type())
                if not path:assert f.headers.get_content_type()=='text/html'
                if not path:assert csp==(a.preview/'csp.txt').read_text('utf8').strip()
                if path.startswith(('presets/roster/','presets/original/','presets/recommend/','presets/clock/','presets/team/')):assert 'immutable'in policy
                assert digest==dest,(path,digest,dest)
                return dict(path=path or '/',status=f.status,ms=round((time.monotonic()-t)*1000),sha256=digest,
                    release=version,bytes=len(buf),type=f.headers.get_content_type(),cache=policy,tries=trial+1)
        except Exception as e:
            if trial==2:raise
            time.sleep(1+3*trial)
paths=['','presets/home.json','presets/index.json','presets/quick/keys.json']
entrypoints=re.findall(r'(?:src|href)="(?:\.?/)?(assets/[^"]+|sp-lab\.svg)"',(local/'index.html').read_text('utf8'))
assert 'sp-lab.svg' in entrypoints and any(p.endswith('.js') for p in entrypoints)
paths+=entrypoints
for prefix,ext in [('assets/engine.worker-','.js'),('assets/main-','.js'),('assets/main-','.css'),
                   ('assets/JointAdvice-','.css'),('game-icons/Icon/Gear/71705024','.webp')]:
    paths.append(next(p for p in manifest if p.startswith(prefix) and p.endswith(ext)))
paths+=['presets/recommend/'+h+'.bin' for h in [*b['recommend'].values(),*b.get('timing',{}).values()]]
for g in b['groups']:
    if g['slug']not in ['restored/latest/D21','restored/latest/C01','restored/gear/detective-P0','restored/gear/cinderella-P0','native']:continue
    part='presets/roster/'+g['index']+'.json'
    paths.append(part)
    if g['slug']in ['restored/latest/D21','restored/gear/cinderella-P0','native']:
        rows=read(local/part)['rows']
        row=max(rows,key=lambda r:max(v[9]for v in r[3:5]if v))
        paths.append('presets/roster/'+row[5]+'.bin')
for k in ['presets/clock/','presets/team/','presets/original/','presets/quick/']:
    paths.append(next(p for p in manifest if p.startswith(k)and 'keys.json'not in p))
seen=list(dict.fromkeys(paths))
with ThreadPoolExecutor(3)as pool:
    for r in pool.map(get,seen):
        print(r['path'][:44],r['status'],r['ms'],r['bytes'],flush=True)
        audit.append(r)
a.out.parent.mkdir(exist_ok=True,parents=True)
a.out.write_text(json.dumps(dict(utc=datetime.now(timezone.utc).isoformat(),base=base,version=b['version'],rules=b['rules'],checks=audit),indent=1),'utf8')
print('Verified',len(audit),'responses',sum(r['bytes']for r in audit),'bytes')
