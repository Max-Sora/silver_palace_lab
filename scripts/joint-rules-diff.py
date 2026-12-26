"""Replay fixed public probes on each side of the relevant upstream commits.
This script unpacks only tracked engine source under the private work directory.
"""
from pathlib import Path
import csv,hashlib,json,subprocess as sp,zipfile,sys,os
root=Path(sys.argv[1]).resolve()/'diff'
root.mkdir(exist_ok=True)
V=Path.cwd().resolve()
revisions=['97cc55c8','a521a7bd','e040aa57','17a36c0d','dba767ef','414e1679','ef1c9c52','2c5b16dc','6629c436','5fd65611','02ea82de','574f9ffb','988a3cfe']
sha=lambda ref:sp.check_output(['git','rev-parse',ref]).decode().strip()
exe='node_modules/.bin/esbuild.cmd'if os.name=='nt'else'node_modules/.bin/esbuild'
def evaluate(tag):
    if tag=='now':base=V
    else:
        base=root/sha(tag)[:12];base.mkdir(exist_ok=True)
        if not (base/'ready').exists():
            path=base/'engine.zip'
            sp.run(['git','archive','--format=zip','--output='+str(path),tag,'packages/engine/src'],check=True)
            with zipfile.ZipFile(path)as f:
                for entry in f.infolist():
                    assert (base/entry.filename).resolve().is_relative_to(base)
                f.extractall(base)
            (base/'ready').write_text(sha(tag))
    p=base/'packages/engine/src/index.ts'
    name=base.name if tag!='now'else 'now'
    result=root/(name+'.json')
    cli=root/(name+'.cjs')
    sp.run([str(V/exe),'scripts/joint-rules-diff.ts','--bundle','--platform=node','--log-level=error','--alias:@sp-lab/engine='+str(p),'--outfile='+str(cli)],check=True)
    sp.run(['node',cli,result],check=True)
    return json.loads(result.read_bytes())
def compare(u,v):
    if u==v:return None
    if u.get('missing')or v.get('missing'):return ('数据',u.get('tick',v.get('tick',0)))
    if u.get('enemy')!=v.get('enemy'):return('目标',0)
    opts=[]
    for d in [u,v]:
        for item in d.get('warnings',[]):
            if item not in (v if d is u else u).get('warnings',[]):opts.append((item[0],'动作判定'))
    for t,a,b in [('资源及状态',u.get('hud',[]),v.get('hud',[])),('增益',u.get('buff',[]),v.get('buff',[]))]:
        for item in a+b:
            if item not in a or item not in b:opts.append((item[3]if t=='增益'else item[0],t))
    for a,b in zip(u.get('events',[]),v.get('events',[])):
        if a==b:continue
        if a['clock']!=b['clock']:opts.append((min(a['clock'][1],b['clock'][1]),'时钟'))
        if a.get('resumed')!=b.get('resumed'):opts.append((b['clock'][0],'连段'))
        for k,t in [('hits','命中'),('res','积槽'),('cost','体力与治疗')]:
            x=a.get(k,[])or[];y=b.get(k,[])or[]
            for j in x+y:
                if (j not in x or j not in y)and j[0]is not None:opts.append((j[0],t))
    tick,reason=min(opts,default=(None,'其他'))
    return reason,tick
cache={};reports=[]
def pick(ref):
    key=sha(ref)if ref!='now'else 'now'
    if key not in cache:cache[key]=evaluate(ref)
    return cache[key]
for tag in revisions+['local','integration']:
    before,after=(tag+'^',tag) if tag not in ['local','integration'] else (('4263ac8','now')if tag=='local'else('e040aa5','now'))
    a,b=pick(before),pick(after)
    diff=[]
    for case,x in a.items():
        y=b[case];first=compare(x,y)
        if first:diff.append(case)
        def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=False)
        def describe(v,prefix):
            changed=next((e for e in v.get('events',[])if first and first[1]!=None and e['clock'][0]<=first[1]<=e['clock'][1]),None)
            return {prefix+'告警或缺失':compact(v.get('warnings')or v.get('missing')or v.get('issue')or[]),
                    prefix+'总伤（含无效调试样本）':v.get('total'),prefix+'差异动作':(changed or {}).get('id'),
                    prefix+'目标信息':compact(v.get('enemy',[])),prefix+'事件与伤害包':compact(v.get('events',[])),
                    prefix+'增益':compact(v.get('buff',[])),prefix+'反应釜与特殊资源':compact(v.get('hud',[]))}
        reports.append({'变更':tag,'样本':case,'前版本':before,'后版本':after,'相同':not first,
           '首个观测差异':first and first[0],'差异时点tick':first and first[1],**describe(x,'前'),**describe(y,'后')})
    print(tag,len(a),len(diff),','.join(diff)[:115],flush=True)
with (root/'rules.csv').open('w',encoding='utf-8-sig',newline='')as f:
    w=csv.DictWriter(f,list(reports[0].keys()));w.writeheader();w.writerows(reports)
(root/'summary.json').write_text(json.dumps({tag:[x['样本']for x in reports if x['变更']==tag and not x['相同']]for tag in revisions+['local','integration']},ensure_ascii=False,indent=2),'utf8')
assert not any(v.get('issue')for v in pick('now').values())
