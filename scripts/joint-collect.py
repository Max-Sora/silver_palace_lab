"""Pull only expected, completed blocks from a trusted compute host.
Never extract a tar archive into the repository. Verify all three SHA-256 digests,
rule and content identity before promoting a block. Re-run to resume.
"""
import argparse, subprocess, time, os, re, json, hashlib, io, gzip, tarfile
from datetime import datetime, timezone
from pathlib import Path


def sha(data):
    return hashlib.sha256(data).hexdigest()


def put(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    temp = file.with_suffix('.tmp.' + str(os.getpid()))
    with temp.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    # A live Windows reader can briefly block an otherwise atomic rename.
    for attempt in range(8):
        try:
            temp.replace(file)
            break
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(.02 * (attempt + 1))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('plan',type=Path)
    parser.add_argument('host')
    parser.add_argument('remote')
    parser.add_argument('--config',type=Path)
    parser.add_argument('--follow',action='store_true')
    parser.add_argument('--poll',type=int,default=300)
    args=parser.parse_args()
    root=args.root.resolve()
    plan=json.loads(args.plan.read_bytes())
    name=sha(args.plan.read_bytes())
    folder=root/'partitions'/name
    assert re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9.-]*',args.host)
    assert re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9._/-]*',args.remote) and '..' not in args.remote.split('/')
    caller=['ssh']+(['-F',str(args.config.resolve())] if args.config else [])+[
        '-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15',
        '-o','ServerAliveInterval=20',args.host]
    def ssh(op,data=b''):
        return subprocess.run(caller+['cd '+args.remote+' && '+op],input=data,stdout=subprocess.PIPE,
                              check=True,timeout=240).stdout
    files={k:Path((root/(k+'.path')).read_text().strip())for k in ['axes','gear','extra']}
    assert sha(files['axes'].read_bytes())==plan['manifest']
    boards={k:json.loads(f.read_bytes())for k,f in files.items()}
    code=sha((root/'audit.cjs').read_bytes())
    assert code==plan['verifier']
    assigned=set(plan['axes'])
    transferred=set()
    def filenames(item):
        i=item['i']
        assert i in assigned
        b=boards['axes']['blocks'][i]
        key=b['key']
        j='gear' if b['group']<68 else 'extra'
        assert key==item['k'] and item['kind']==j
        meta=boards[j]
        return [('axes/'+meta['axisEngine']+'/'+key+'.gz',item['ax']),
                (j+'/'+meta[j+'Engine']+'/'+key+'.gz',item['joint']),
                ('verified/'+code+'/'+meta['version']+'/'+key+'.json',item['proof'])]
    def collect():
        snap=ssh('cat partitions/'+name+'/current.json')
        state=json.loads(snap)
        assert state['digest']==name and state['target']==len(assigned)
        records=json.loads(ssh('cat partitions/'+name+'/complete.json'))
        assert len({r['i']for r in records})==len(records)
        new=[]
        for item in records:
            if item['i'] in transferred:continue
            paths=filenames(item)
            if all((root/f).is_file() and sha((root/f).read_bytes())==h for f,h in paths):
                transferred.add(item['i'])
            else:
                new.append(item)
        for start in range(0,len(new),56):
            batch=new[start:start+56]
            refs={f:d for item in batch for f,d in filenames(item)}
            data=ssh('tar --no-recursion -cf - --verbatim-files-from -T -', ('\n'.join(refs)+'\n').encode())
            got={}
            with tarfile.open(mode='r:',fileobj=io.BytesIO(data))as archive:
                for member in archive:
                    f=member.name
                    assert f in refs and f not in got and member.isreg() and member.size<=16*1024*1024
                    b=archive.extractfile(member).read()
                    assert sha(b)==refs[f]
                    got[f]=b
            assert got.keys()==refs.keys()
            for item in batch:
                paths=filenames(item)
                proof=json.loads(got[paths[2][0]])
                assert proof['ax']==item['ax'] and proof['joint']==item['joint']
                assert proof['code']==code and proof['source']==item['k'] and proof['regular']==24
                assert proof['rules']==boards['axes']['rules'] and proof['version']==boards[item['kind']]['version']
                for j,(f,d) in zip(['axes',item['kind']],paths[:2]):
                    r=json.loads(gzip.decompress(got[f]))
                    assert r['version']==boards[j]['version'] and r['key']==item['k'] and len(r['rows'])==24
                for f,d in paths:
                    if (root/f).exists():
                        if sha((root/f).read_bytes())!=d:raise ValueError('Concurrent, non-identical result: '+f)
                    else:
                        put(root/f,got[f])
                transferred.add(item['i'])
        now=datetime.now(timezone.utc).isoformat()
        print(now,'transferred',len(transferred),'/',len(assigned),'new',len(new),'failed',state['failed'],flush=True)
        put(folder/'current.json',snap)
        put(folder/'received.json',json.dumps(records,separators=(',',':')).encode())
        if not state['active'] and not state['pending'] and state['failed']:
            raise RuntimeError('Remote calculation reported incomplete blocks.')
        return len(transferred)>=len(assigned)
    failures=0
    while True:
        try:
            done=collect()
            failures=0
        except (subprocess.SubprocessError,TimeoutError) as error:
            print('connection problem',error,flush=True)
            failures+=1
            if not args.follow or failures>=8:raise
            time.sleep(min(30*failures,120))
            continue
        if done or not args.follow:break
        time.sleep(max(60,args.poll))
    if done:
        report=ssh('cat partitions/'+name+'/progress.ndjson')
        put(folder/'progress.ndjson',report)


if __name__=='__main__':
    main()
