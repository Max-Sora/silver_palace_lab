"""One-off disjoint offline partition. Inputs are released roster blocks and
frozen bundles only. All state is under workspace. No release or network logic.

python3 scripts/joint-partition.py WORKSPACE PRESETS PLAN [--workers N] [--node PATH]
manifest files {axes,gear,extra}.json, bundles {axes,gear,extra,audit}.cjs
PLAN contains the numeric indices into the axes manifest and that manifest's digest.
"""
import sys, os, json, gzip, subprocess, time, hashlib, shutil, argparse
from datetime import datetime, timezone
from pathlib import Path
import concurrent.futures as cf
from collections import deque, Counter


def put(p, obj):
    data = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode()
    tmp = p.with_suffix('.tmp.' + str(os.getpid()))
    tmp.parent.mkdir(exist_ok=True, parents=True)
    with tmp.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(p)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    data = path.read_bytes()
    return json.loads(gzip.decompress(data) if path.suffix == '.gz' else data)


def utc():
    return datetime.now(timezone.utc).isoformat()


def pool_limit(root, requested):
    limit = requested
    if (root/'partition.limit').exists():
        limit = max(0, min(limit, int((root/'partition.limit').read_text().strip())))
    if Path('/proc/meminfo').is_file():
        mem = int(Path('/proc/meminfo').read_text().split('MemAvailable:')[1].split()[0])
        if mem < 10*1024*1024:
            return 0
        if mem < 16*1024*1024:
            limit = min(2, limit)
        if os.getloadavg()[0] > (os.cpu_count() or 16)*0.72:
            limit = min(2, limit)
    return limit


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('base', type=Path)
    parser.add_argument('plan', type=Path)
    parser.add_argument('--workers', type=int, choices=range(1,13), default=5)
    parser.add_argument('--node', default='node')
    args = parser.parse_args()
    root, base = args.root.resolve(), args.base.resolve()
    bundles = {j: root/(j+'.cjs') for j in ('axes','gear','extra','audit')}
    files = {j: root/(j+'.json') for j in ('axes','gear','extra')}
    m = {j:read(p) for j,p in files.items()}
    plan = read(args.plan)
    digest = sha(args.plan)
    out = root/'partitions'/digest
    out.mkdir(exist_ok=True,parents=True)
    code = sha(bundles['audit'])
    rules = m['axes']['rules']
    assert sha(files['axes']) == plan['manifest'] and code == plan['verifier']
    assert read(base/'home.json')['rules'] == m['axes']['oldRules']
    assert shutil.disk_usage(root).free > 5*1024**3
    for j, v in m.items():
        assert v['rules'] == rules and sha(bundles[j]) == v[('axis' if j=='axes' else j)+'Engine']
    for j in ('gear','extra'):
        f=root/(j+'.path')
        assert Path(f.read_text().strip()).resolve()==files[j]
    nums = {b['key']:(kind,n) for kind in ['gear','extra'] for n,b in enumerate(m[kind]['blocks'])}
    assert len(nums) == len(m['axes']['blocks'])
    work = plan['axes']
    assert len(set(work)) == len(work)
    def job(i):
        b=m['axes']['blocks'][i]
        kind,n=nums[b['key']]
        assert m[kind]['blocks'][n]==b and (b['group']<68)==(kind=='gear')
        return kind,n,b['key']
    def cert(i):
        kind,n,k=job(i)
        meta=m[kind]
        a=root/'axes'/meta['axisEngine']/(k+'.gz')
        g=root/kind/meta[kind+'Engine']/(k+'.gz')
        c=root/'verified'/code/meta['version']/(k+'.json')
        if not c.exists():return None
        receipt=read(c)
        assert receipt['source']==k and receipt['rules']==rules and receipt['code']==code
        assert receipt['ax']==sha(a) and receipt['joint']==sha(g)
        assert receipt['regular']==24 and receipt['group']==meta['blocks'][n]['group']
        return dict(i=i,kind=kind,k=k,proof=sha(c),ax=receipt['ax'],joint=receipt['joint'])
    def execute(batch):
        start=time.monotonic()
        kind=job(batch[0])[0]
        assert all(job(i)[0]==kind for i in batch)
        choices=[job(i)[1] for i in batch]
        logs=[]
        for name,params in [('axes',[root,base,files['axes'],*batch]),
                            (kind,[root,base,files[kind],*choices]),('audit',[root,kind,rules,*choices])]:
            p=subprocess.run([args.node,'--max-old-space-size=1350',bundles[name],*map(str,params)],
                timeout=3600,capture_output=True,cwd=root,text=True,encoding='utf8',errors='replace')
            logs.append(dict(task=name,out=p.stdout[-1200:],err=p.stderr[-1200:],code=p.returncode))
            if p.returncode:
                break
        return dict(elapsed=round(time.monotonic()-start,3),logs=logs)
    done={}
    pending=deque()
    for i in work:
        value=cert(i)
        if value:done[i]=value
        else:pending.append(i)
    failures=[]
    retries=Counter()
    active={}
    started=time.monotonic()
    def snapshot():
        put(out/'current.json',dict(digest=digest,time=utc(),elapsed=int(time.monotonic()-started),
             target=len(work),complete=len(done),pending=len(pending),active=list(active.values()),failed=failures))
    put(out/'complete.json',list(done.values()))
    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        while pending or active:
            limit=pool_limit(root,args.workers)
            while pending and len(active)<limit:
                i=pending.popleft()
                batch=[i]
                kind=job(i)[0]
                size=1 if retries[i] else (2 if kind=='gear' else 4)
                while pending and len(batch)<size and job(pending[0])[0]==kind and not retries[pending[0]]:
                    batch.append(pending.popleft())
                active[pool.submit(execute,batch)]=batch
            snapshot()
            if not active:
                time.sleep(10)
                continue
            finished,_=cf.wait(active,timeout=20,return_when=cf.FIRST_COMPLETED)
            for ft in finished:
                batch=active.pop(ft)
                try: result=ft.result()
                except Exception as e:result=dict(exception=str(e)[:1200])
                with (out/'progress.ndjson').open('a',encoding='utf8') as f:
                    f.write(json.dumps(dict(utc=utc(),batch=batch,**result),ensure_ascii=False)+'\n')
                for i in batch:
                    value=cert(i)
                    if value:done[i]=value
                    else:
                        retries[i]+=1
                        if retries[i]<=2:pending.append(i)
                        else:failures.append(i)
                put(out/'complete.json',list(done.values()))
    snapshot()
    if failures or len(done)!=len(work):
        raise SystemExit('Missing verified results: '+str(failures))
    print('verified',len(done),digest,flush=True)


if __name__=='__main__':
    main()
