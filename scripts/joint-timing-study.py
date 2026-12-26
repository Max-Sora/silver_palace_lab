"""Isolated matched-team sensitivity for a change published after the ranking freeze.
No release writer. Never export this workspace to the main leaderboard.
Python 3.11+, Node 24 and installed project dependencies; both git objects required.
python scripts/joint-timing-study.py WORK PRESETS [--prepare | --workers 3]
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys

PIN = '550311644d03e91289c2c5dc5ed58e1248671151'
FOLLOW = 'a64e64f80d2109766b675eb409372718640b80d8'
GROUPS = (0, 2, 40, 14, 1, 3, 67, 41, 4, 16, 15, 5, 43, 42)
read = lambda p: json.loads(p.read_bytes())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()


def run():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('workspace', type=Path)
    ap.add_argument('source', type=Path)
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument('--prepare', action='store_true')
    mode.add_argument('--partial', action='store_true', help='Refine only downloaded blocks. No final receipt.')
    ap.add_argument('--workers', type=int, default=2, choices=range(1, 9))
    arg = ap.parse_args()
    root, old, v = arg.workspace.resolve(), arg.source.resolve(), Path.cwd()
    assert __debug__ and not root.is_relative_to(v) and not root.is_relative_to(old)
    assert not old.is_relative_to(root) and not (root/'versioning').exists()
    snap = root/'study-src'
    if not (snap/'snapshot.json').exists():
        snap.mkdir(parents=True, exist_ok=False)
        # Just the copies used by this job, outside Git. No checkout or worktree changes.
        for rel in ['apps/web/src','packages/engine/src','scripts','node_modules/esbuild','node_modules/@esbuild']:
            shutil.copytree(v/rel,snap/rel,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        for name in ['esbuild','esbuild.cmd']:
            exe = v/'node_modules/.bin'/name
            if exe.exists():
                (snap/'node_modules/.bin').mkdir(exist_ok=True)
                shutil.copy2(exe,snap/'node_modules/.bin'/name)
        patch=sp.check_output(['git','diff',PIN,FOLLOW,'--','packages/engine/src'])
        assert b'1001_10014001_SelfSkill' in patch and b'interruptAtTicks' in patch
        sp.run(['git','apply','-'],cwd=snap,input=patch,check=True)
        record=dict(base=PIN,experiment=FOLLOW,patch=hashlib.sha256(patch).hexdigest(),
                    policy='60s, original settings, timed interrupt disabled, offensive assist disabled')
        (snap/'snapshot.json').write_text(json.dumps(record,indent=2),'utf8')
    state=read(snap/'snapshot.json')
    assert state['base']==PIN and state['experiment']==FOLLOW
    def python(name,*args):
        sp.run([sys.executable,'-X','utf8','-u','scripts/joint-'+name+'.py',*map(str,args)],cwd=snap,check=True)
    python('freeze',root,old,*(['--existing']if (root/'rules.txt').exists()else []))
    files={k:Path((root/(k+'.path')).read_text().strip())for k in ('axes','gear','extra')}
    a=read(files['axes'])
    assert a['seed']==103 and a['offline']==72 and read(files['gear'])['replan']==28
    chosen=[i for group in GROUPS for i,b in enumerate(a['blocks']) if b['group']==group]
    assert len(chosen)==len(set(chosen))==476
    data=dict(manifest=sha(files['axes']),verifier=sha(root/'audit.cjs'),axes=chosen)
    plan=root/'timing-plan.json'
    if not plan.exists():plan.write_text(json.dumps(data,separators=(',',':')),'utf8')
    assert read(plan)==data
    print('Timing comparison only',a['rules'],sha(plan),len(chosen),flush=True)
    if arg.prepare:return
    if not arg.partial:
        for kind in ('axes','gear'):
            python('queue',root,old,kind,arg.workers,'pairs')
    # Use exactly the frozen profiles and equal budget, then verify all winning axes.
    clean = root/'checked'
    final = root/'selected'
    def compile_to(label,path):
        exe=Path('node_modules/.bin/esbuild'+('.cmd'if os.name=='nt'else ''))
        tmp=path.with_suffix('.tmp.cjs')
        sp.run([exe,'scripts/joint-'+label+'.ts','--bundle','--platform=node',
               '--alias:@sp-lab/engine=./packages/engine/src/index.ts','--outfile='+str(tmp)],check=True,cwd=snap)
        if path.exists() and sha(tmp)!=sha(path):raise ValueError('changed solver '+label)
        tmp.replace(path)
    compile_to('refine',root/'joint-refine.cjs')
    python('refine',root,clean,'--partial','--workers',arg.workers)
    compile_to('widen',clean/'joint-widen.cjs')
    python('refine',clean,final,'--partial','--workers',arg.workers,'--widen')
    if arg.partial:
        print('Partial comparison only. Waiting for all matched blocks.')
        return
    compile_to('audit',final/'audit.cjs')
    python('audit',final,'--workers',min(arg.workers,5))
    receipt=read(final/'verified'/sha(final/'audit.cjs')/'summary.json')
    assert receipt['verified']==476 and receipt['live']==a['rules']
    for flag in ([],['--zero']):
        python('pairs',final,old,*flag)
    print('Validated 11,424 matched scenarios in the separate, unreleased sensitivity workspace')


if __name__=='__main__':
    run()
