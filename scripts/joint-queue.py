import psutil,subprocess as sp,json,pathlib,os,time,sys,datetime,concurrent.futures as cf,hashlib,collections,threading,gzip,traceback
"""Bounded and resumable pool. python scripts/joint-queue.py ROOT PRESETS JOB LIMIT SCOPE [--except-plan ...]
          SCOPE: all | restored | ref | pairs | test | comma-delimited indices
          Adjust ROOT/JOB.limit between 1..12, 0 to pause, -1 to finish active blocks and checkpoint.
"""
import argparse
parser=argparse.ArgumentParser()
parser.add_argument('root',type=pathlib.Path)
parser.add_argument('source',type=pathlib.Path)
parser.add_argument('job',choices=['axes','gear','extra'])
parser.add_argument('limit',type=int,choices=range(1,13))
parser.add_argument('scope')
parser.add_argument('--priority')
parser.add_argument('--except-plan',type=pathlib.Path)
args=parser.parse_args()
z=args.root.resolve();old=args.source.resolve()
job,concurrency,scope=args.job,args.limit,args.scope
control=z/(job+'.limit');engine=z/(job+'.cjs')
mf=pathlib.Path((z/(job+'.path')).read_text().strip())
m=json.loads(mf.read_bytes());finger=m[('axis' if job=='axes' else job)+'Engine']
assert hashlib.sha256(engine.read_bytes()).hexdigest()==finger
status=z/job/finger;status.mkdir(exist_ok=True,parents=True)
started=time.monotonic()
lockfile=status/'worker.json'
if lockfile.exists():
 prev=json.loads(lockfile.read_text());pid=prev['pid']
 if psutil.pid_exists(pid) and abs(psutil.Process(pid).create_time()-prev['since'])<1:raise RuntimeError('already running')
lockfile.write_text(json.dumps(dict(pid=os.getpid(),since=psutil.Process().create_time(),scope=scope)))
def utc():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def emit(s):
 with open(status/'progress.ndjson','a',encoding='utf8')as f:f.write(json.dumps(s,ensure_ascii=False)+'\n')
def complete(i):
 f=status/(m['blocks'][i]['key']+'.gz')
 if not f.exists():return False
 try:
  k=json.loads(gzip.decompress(f.read_bytes()))
  return k['version']==m['version']and k['key']==m['blocks'][i]['key'] and len(k['rows'])==24
 except Exception:return False
def input_ready(i):
 return job not in ('gear','extra') or (z/'axes'/m['axisEngine']/(m['blocks'][i]['key']+'.gz')).is_file()
def run(indices):
 start=time.monotonic()
 f=sp.run(['node','--max-old-space-size=1450',engine,z,old,mf,*map(str,indices)],stdout=sp.PIPE,stderr=sp.PIPE,creationflags=getattr(sp,'BELOW_NORMAL_PRIORITY_CLASS',0)|getattr(sp,'CREATE_NO_WINDOW',0),timeout=3600)
 return f.returncode,f.stdout.decode('utf8','replace')[-800:],f.stderr.decode('utf8','replace')[-1100:],time.monotonic()-start
work=list(range(len(m['blocks'])))
if scope=='test':work=[i for i in work if m['blocks'][i]['part']==0 and m['blocks'][i]['group']in[0,4,40,16,2,14,15,68,69,70,71,35,37,66,87,132]]
elif scope=='pairs':
 # Four matched profiles over seven pools in both opening states. Keep the two historical pools separate.
 assert job in ('axes','gear')
 work=[i for i in work if m['blocks'][i]['group']in(0,1,2,3,4,5,14,15,16,40,41,42,43,67)]
 assert len(work)==476
elif scope=='restored':work=[i for i in work if m['blocks'][i]['group']<68]
elif scope=='ref':work=[i for i in work if m['blocks'][i]['group']>=68]
elif scope!='all':work=[int(x)for x in scope.split(',')]
if args.except_plan:
 plan=json.loads(args.except_plan.read_bytes())
 ax=pathlib.Path((z/'axes.path').read_text().strip())
 assert hashlib.sha256(ax.read_bytes()).hexdigest()==plan['manifest']
 axes=json.loads(ax.read_bytes())['blocks']
 remote={axes[i]['key']for i in plan['axes']}
 work=[i for i in work if m['blocks'][i]['key']not in remote]
if args.priority:
 priorities={int(x):i for i,x in enumerate(args.priority.split(','))}
 work.sort(key=lambda i:priorities.get(i,len(priorities)))
target=len(work);pending=collections.deque(i for i in work if not complete(i));failed=[];retries=collections.Counter()
print(utc(),job,scope,finger,'missing',len(pending),'of',target,flush=True)
limit=int(concurrency);active={};last=0;peak=0;drain=False
with cf.ThreadPoolExecutor(max_workers=12)as pool:
 while pending or active:
  try:
   if control.exists():
    val=int(control.read_text().strip())
    if val<0:drain=True
    limit=max(0,min(12,val))
   if drain and not active:break
   mem=psutil.virtual_memory()
   if mem.available<6*2**30:limit=min(limit,2)
   elif mem.available<9*2**30:limit=min(limit,6)
   proc=[p for p in psutil.Process().children() if p.is_running()]
   peak=max(peak,sum(p.memory_info().rss for p in proc)/2**20)
  except Exception:pass
  while not drain and pending and len(active)<limit:
   chunk=1 if scope=='test' or retries[pending[0]] else (3 if job=='axes' else 2)
   if not input_ready(pending[0]):
    k=next((j for j,i in enumerate(pending) if input_ready(i)),None)
    if k is None: break
    pending.rotate(-k)
   idx=[pending.popleft()]
   while pending and len(idx)<chunk and input_ready(pending[0]):idx.append(pending.popleft())
   active[pool.submit(run,idx)]=idx
  if active:done,_=cf.wait(active,timeout=5,return_when=cf.FIRST_COMPLETED)
  else:time.sleep(3);done=[]
  for ft in done:
   idx=active.pop(ft)
   try:code,out,err,t=ft.result()
   except Exception as ex:code,out,err,t=1,'',str(ex),0
   emit(dict(utc=utc(),blocks=idx,status=code,elapsed=t,out=out,err=err))
   if code:
    print('ERROR',idx,err[:420],flush=True)
    for i in idx:
     if not complete(i):
      retries[i]+=1
      if retries[i]<=2:pending.append(i)
      else:failed.append(i)
  if time.monotonic()>last+25 or not active:
   last=time.monotonic()
   n=target-len(pending)-sum(map(len,active.values()))-len(failed)
   a=dict(time=utc(),elapsed=int(time.monotonic()-started),done=n,target=target,failed=failed,pending=len(pending),active=list(active.values()),peakRSS=round(peak),freeMB=round(mem.available/2**20))
   # Windows readers can briefly hold a deny-delete handle. Losing a progress
   # snapshot must never bring down a worker or lose completed blocks.
   for attempt in range(8):
    try:
     tmp=status/'current.tmp';tmp.write_text(json.dumps(a));tmp.replace(status/'current.json')
     break
    except PermissionError:
     if attempt==7:print('progress snapshot busy, will retry next interval',flush=True)
     else:time.sleep(.015*(attempt+1))
   print(a['time'],n,'/',target,'failed',len(failed),'active',len(active),'peak',a['peakRSS'],'free',a['freeMB'],flush=True)
print('drained' if drain else 'complete','remaining',len(pending),'failed',failed,flush=True)
sys.exit(1 if failed else 2 if pending else 0)
