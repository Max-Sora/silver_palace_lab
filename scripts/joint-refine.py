"""Finalize the immutable search into a second, release-only workspace.

The search and the recheck may run concurrently. Only complete, content-addressed
input pairs are consumed, and only independent, atomically written outputs are visible.
Uses hard links to immutable axis data on the same disk, or copies between volumes.
"""
import argparse,concurrent.futures as cf,hashlib,json,gzip,os,time,shutil,subprocess,sys
from collections import Counter
from pathlib import Path

def sha(value):
    return hashlib.sha256(value).hexdigest()

def read(path):
    return json.loads(gzip.decompress(path.read_bytes()) if path.suffix=='.gz' else path.read_bytes())

def atomic(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(path.suffix+'.tmp')
    tmp.write_bytes(data)
    # A live Windows reader can briefly block an otherwise atomic rename.
    for attempt in range(8):
        try:
            tmp.replace(path)
            break
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(.02 * (attempt + 1))

def retain(path,data):
    if not path.exists():atomic(path,data)
    elif path.read_bytes()!=data:raise ValueError('Use a fresh target. Different fixed input: '+str(path))

def keep(path,link):
    if link.is_file():return
    link.parent.mkdir(parents=True,exist_ok=True)
    try:os.link(path,link)
    except OSError:atomic(link,path.read_bytes())

def manifest(src,job):
    return read(Path((src/(job+'.path')).read_text().strip()))

def freeze(path,job,value):
    name=path/(job+'-'+value['version'][:12]+'.json')
    retain(name,json.dumps(value,sort_keys=True).encode())
    retain(path/(job+'.path'),str(name).encode())

def run():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('input',type=Path)
    ap.add_argument('output',type=Path)
    ap.add_argument('--workers',type=int,default=1,choices=range(1,9))
    ap.add_argument('--follow',action='store_true')
    ap.add_argument('--partial',action='store_true')
    ap.add_argument('--prepare',action='store_true')
    ap.add_argument('--widen',action='store_true',help='Screen archived lineups with the shared matrix candidates. Carry native results by content identity.')
    ap.add_argument('--probe',help='Comma-separated gear block positions for a separate pilot')
    ap.add_argument('--idle',type=int,default=5400)
    ap.add_argument('--first',type=int)
    opt=ap.parse_args()
    src,dest=opt.input.resolve(),opt.output.resolve()
    assert __debug__ and src!=dest and (src/'rules.txt').exists()
    assert not (dest/'bridge/plan.json').exists()
    raw=manifest(src,'axes')
    assert raw['axisEngine']==sha((src/'axes.cjs').read_bytes())
    freeze(dest,'axes',raw)
    for k in ['axes.cjs','rules.txt','loadout-live.txt','live.txt','versioning/basis-change.json',
              'versioning/manual-scope.json','versioning/baseline.zip']:
        if (src/k).is_file():retain(dest/k,(src/k).read_bytes())
    rootRules=raw['rules']
    assert rootRules==(src/'rules.txt').read_text().strip()
    live=(src/'live.txt').read_text().strip() if (src/'live.txt').exists() else rootRules
    content=(src/('joint-widen.cjs' if opt.widen else 'joint-refine.cjs')).read_bytes()
    engine=sha(content)
    plan={}
    for job in ['gear','extra']:
        previous=manifest(src,job)
        assert previous['rules']==rootRules and previous['axisVersion']==raw['version']
        assert previous[job+'Engine']==sha((src/(job+'.cjs')).read_bytes())
        reused=opt.widen and job=='extra'
        if opt.widen:
            assert previous['postRules']==live and previous['primary']!=previous['version']
        retain(dest/(job+'.cjs'),(src/(job+'.cjs')).read_bytes() if reused else content)
        if reused:
            final=previous
        else:
            final={**previous,('previous' if opt.widen else 'primary'):previous['version'],'postRules':live,job+'Engine':engine}
            final['version']=sha(json.dumps(final,sort_keys=True).encode())
        freeze(dest,job,final)
        for n,b in enumerate(final['blocks']):
            key=b['key']; assert key not in plan
            name=key+'.gz'
            plan[key]=(job,n,final,src/'axes'/raw['axisEngine']/name,src/job/previous[job+'Engine']/name,dest/job/final[job+'Engine']/name)
    assert len(plan)==6562
    if opt.widen:
        priority={0,1,2,3,4,5,14,15,16,40,41,42,43,67}
        plan=dict(sorted(plan.items(),key=lambda row:row[1][2]['blocks'][row[1][1]]['group'] not in priority))
    if opt.prepare:return
    if opt.first:plan=dict(list(plan.items())[:opt.first])
    if opt.probe:
        indexes={int(i)for i in opt.probe.split(',')}
        plan={key:v for key,v in plan.items() if v[0]=='gear' and v[1] in indexes}
        assert len(plan)==len(indexes)
    active={};todo=set(plan);retries=Counter()
    totals=Counter()
    import psutil
    lock=dest/'refine-worker.json'
    if lock.is_file():
        old=read(lock)
        if psutil.pid_exists(old['pid'])and abs(psutil.Process(old['pid']).create_time()-old['since'])<1:raise RuntimeError('already running')
    atomic(lock,json.dumps({'pid':os.getpid(),'since':psutil.Process().create_time()}).encode())
    def validate(key):
        job,i,m,ax,prior,out=plan[key]
        value=read(out)
        assert value['key']==key and len(value['rows'])==24 and value['version']==m['version']
        stats=value['finish']
        assert stats['originAxis']==sha(ax.read_bytes())
        if opt.widen and job=='extra':
            assert sha(out.read_bytes())==sha(prior.read_bytes())
        else:
            assert stats['origin']==sha(prior.read_bytes())
        if opt.widen and job=='gear':
            assert value['screen']['plans']==stats['plans']
            totals.update({'reserve_'+k:v for k,v in value['screen'].items() if isinstance(v,int)})
            totals.update({'initial_'+k:v for k,v in value['initial'].items() if isinstance(v,int)})
        assert stats['valid']<=stats['checks'] and stats['plans']==sum(len(r['plans'])for r in value['rows'])
        keep(ax,dest/'axes'/raw['axisEngine']/ax.name)
        totals.update({k:v for k,v in stats.items()if isinstance(v,int)})
    for k in list(todo):
        if plan[k][-1].is_file():
            validate(k);todo.remove(k)
    def work(keys):
        job=plan[keys[0]][0]
        ids=[str(plan[key][1])for key in keys]
        return subprocess.run(['node','--max-old-space-size=1550',dest/(job+'.cjs'),src,dest,job,*ids],
                               capture_output=True,timeout=1800,creationflags=getattr(subprocess,'BELOW_NORMAL_PRIORITY_CLASS',0))
    def checkpoint():
        value=dict(version=engine,total=len(plan),done=len(plan)-len(todo)-sum(len(x)for x in active.values()),queued=len(todo),
           workers=len(active),retries=dict(retries),utc=time.time(),metrics=dict(totals))
        atomic(dest/'refine-summary.json',json.dumps(value,sort_keys=True).encode())
        print(value['done'],'/',len(plan),'active',len(active),'checks',totals['checks'],'fixed',totals['fixed'],'paired',totals['paired'],flush=True)
    last=time.monotonic();prev=0
    limit=opt.workers
    with cf.ThreadPoolExecutor(max_workers=8)as pool:
        while todo or active:
            if (dest/'refine.limit').is_file():
                try:limit=max(0,min(8,int((dest/'refine.limit').read_text().strip())))
                except ValueError:pass
            if psutil.virtual_memory().available<6*2**30:limit=min(1,limit)
            if opt.widen:
                # The research layer uses native epiphanies only. Never supply
                # archival terms to it, and never recompute an unchanged branch.
                for k in list(todo):
                    job,_,_,axis,prior,out=plan[k]
                    if job=='extra' and prior.is_file() and axis.is_file():
                        keep(prior,out)
                        validate(k);todo.remove(k)
                        last=time.monotonic()
            while len(active)<limit and todo:
                batch=[]
                for k in plan:
                    if k not in todo:continue
                    job,n,m,ax,prior,out=plan[k]
                    if opt.widen and job=='extra':continue
                    if batch and job!=plan[batch[0]][0]:break
                    if prior.is_file() and ax.is_file():
                        keep(ax,dest/'axes'/raw['axisEngine']/ax.name)
                        batch.append(k)
                        if len(batch)>=4 or retries[k]:break
                if not batch:break
                todo.difference_update(batch)
                active[pool.submit(work,batch)]=batch
            if active:
                finished,_=cf.wait(active,timeout=10,return_when=cf.FIRST_COMPLETED)
                for ft in finished:
                    keys=active.pop(ft)
                    try:
                        r=ft.result()
                        if r.returncode:print(r.stderr.decode('utf8','replace')[-650:],file=sys.stderr,flush=True)
                    except subprocess.TimeoutExpired:print('Timeout',keys,file=sys.stderr,flush=True)
                    for k in keys:
                        if plan[k][-1].is_file():
                            validate(k);last=time.monotonic()
                        else:
                            retries[k]+=1
                            if retries[k]>2:raise RuntimeError('Repeated failure '+k)
                            todo.add(k)
            elif todo:
                if opt.partial:break
                if not opt.follow or time.monotonic()-last>opt.idle:raise RuntimeError('Waiting for input: '+str(len(todo)))
                time.sleep(12)
            if time.monotonic()-prev>45:
                checkpoint();prev=time.monotonic()
    checkpoint()
    if not opt.partial:assert not todo
if __name__=='__main__':run()
