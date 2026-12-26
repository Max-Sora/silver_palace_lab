"""Recreate the board from *public* ffb4b6a0 inputs. Never touches a server or private inventory.

python scripts/joint-reproduce.py WORK OLD_SITE/presets --through prepare
python scripts/joint-reproduce.py WORK OLD_SITE/presets --workers 8
Repeat with the same paths to resume. The local version-migration archive from Dec 25
is independently sealed and must not be repurposed as a fresh workspace.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess as sp
import sys


def read(file):
    buf = file.read_bytes()
    return json.loads(gzip.decompress(buf) if file.suffix in ('.bin', '.gz') else buf)


def persist(path, obj):
    if path.is_file():
        if read(path) != obj:
            raise ValueError(f'Frozen inputs do not match {path}')
        return
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding='utf-8')
    tmp.replace(path)


def run(*cmd):
    sp.run([str(arg) for arg in cmd], check=True)


def python(name, *args):
    run(sys.executable, '-X', 'utf8', '-u', f'scripts/joint-{name}.py', *args)


def build(work, name, alias=None):
    out = work / ((alias or name) + '.cjs')
    tmp = work / (out.name + '.tmp.cjs')
    exe = Path('node_modules/.bin/esbuild' + ('.cmd' if os.name == 'nt' else ''))
    run(exe, f'scripts/{name}.ts', '--bundle', '--platform=node',
        '--alias:@sp-lab/engine=./packages/engine/src/index.ts', '--outfile=' + str(tmp))
    if out.exists() and tmp.read_bytes() != out.read_bytes():
        raise ValueError('Bundle changed; please select a new work directory: ' + out.name)
    tmp.replace(out)
    return out


def collect(old, work, ids):
    board = read(old / 'home.json')
    assert board['rules'] == ids['rules'] and board['version'] == ids['version']
    assert board == read(old / 'index.json')['board']
    samples = []
    for ref in ids['sample']:
        block = old / 'roster' / (ref['block'] + '.bin')
        assert hashlib.sha256(block.read_bytes()).hexdigest() == ref['block']
        row, = [r for r in read(block)['rows'] if r['id'] == ref['id']]
        plan, = [p for p in row['plans'] if p['row']['route'] == ref['route']]
        assert plan['file']['rules'] == board['rules']
        samples.append(dict(**ref, p=plan))
    assert len(samples) == 24 and len(ids['native']) == 21
    persist(work / 'samples.json', samples)


def native_samples(work, ids):
    m = read(Path((work / 'axes.path').read_text().strip()))
    result = []
    for role, (key, ident) in ids['native'].items():
        data = read(work / 'axes' / m['axisEngine'] / (key + '.gz'))
        assert data['version'] == m['version'] and data['key'] == key
        entry, = [row for row in data['rows'] if row['id'] == ident]
        plan = entry['plans'][-1]
        assert plan['file']['input']['team'][plan['file']['driver']]['characterId'] == role
        result.append(dict(id=ident, block=key, slug='native', route=plan['row']['route'],
                           valid=plan['row']['damage'], p=plan))
    persist(work / 'native-profile/basis.json', result)


def finish(raw, workers, partial=False):
    # Keep the initial search intact. Changing a post-check never changes a
    # winning score in-place, even on an interrupted or resumed run.
    build(raw, 'joint-refine')
    checked = raw / 'checked'
    python('refine', raw, checked, '--workers', min(8, workers), *(['--partial'] if partial else []))
    build(checked, 'joint-widen')
    selected = raw / 'selected'
    python('refine', checked, selected, '--widen', '--workers', min(8, workers), *(['--partial'] if partial else []))
    for workspace in (checked, selected):
        state = read(workspace / 'refine-summary.json')
        if not partial:
            assert state['done'] == state['total'] == 6562
        for name in ('samples.json', 'native-profile/basis.json'):
            if (raw / name).is_file():
                persist(workspace / name, read(raw / name))
    build(selected, 'joint-audit', 'audit')
    return selected


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('work', type=Path)
    ap.add_argument('presets', type=Path)
    ap.add_argument('--workers', type=int, default=6, choices=range(1, 13))
    ap.add_argument('--through', choices=['prepare', 'smoke', 'axes', 'solve', 'audit', 'publishable'], default='publishable')
    args = ap.parse_args()
    if not __debug__ or os.environ.get('PYTHONOPTIMIZE'):
        ap.error('Validation requires Python assertions')
    work, old = args.work.resolve(), args.presets.resolve()
    if old == work or work.is_relative_to(old) or old.is_relative_to(work) or work.is_relative_to(Path.cwd()):
        ap.error('Use an independent workspace outside the checkout and source package')
    if (work / 'versioning').exists() or (work / 'bridge').exists():
        ap.error('Do not rerun this program on a pinned multi-host archive')
    work.mkdir(exist_ok=True, parents=True)
    ids = read(Path('scripts/joint-inputs.json'))
    collect(old, work, ids)
    frozen = (work / 'rules.txt').exists()
    python('freeze', work, old, *(['--existing'] if frozen else []))
    versions = sp.check_output(['node', '--input-type=module', '-e',
        "import{reviewVersion,loadoutVersion}from'./scripts/review-version.mjs';console.log(reviewVersion(),loadoutVersion())"])
    rules, code = versions.decode('ascii').split()
    assert (work / 'rules.txt').read_text().strip() == rules
    # Rebuild for the identity check even when resuming. Never overwrite a changed solver.
    for source, dest in [('axes', 'axes'), ('gear', 'gear'), ('gear', 'extra'), ('audit', 'audit')]:
        build(work, 'joint-' + source, dest)
    if args.through == 'prepare':
        return
    if args.through == 'smoke':
        # One real D21 batch and one independent native batch. Resolve through immutable
        # references; never treat pointers from the full manifest as gear/extra indices.
        archive = ids['sample'][1]['block']
        native = next(iter(ids['native'].values()))[0]
        for job, keys in [('axes', [archive, native]), ('gear', [archive]), ('extra', [native])]:
            m = read(Path((work / (job + '.path')).read_text().strip()))
            positions = [str(i) for i, row in enumerate(m['blocks']) if row['key'] in keys]
            assert len(positions) == len(keys)
            python('queue', work, old, job, min(2, args.workers), ','.join(positions))
        work = finish(work, args.workers, partial=True)
        assert read(work / 'refine-summary.json')['done'] >= 2
        python('audit', work, '--workers', 1)
        return
    for job in ['axes', 'gear', 'extra']:
        python('queue', work, old, job, args.workers, 'all')
        if job == 'axes':
            native_samples(work, ids)
            if args.through == 'axes':
                return
    work = finish(work, args.workers)
    if args.through == 'solve':
        return
    python('audit', work, '--workers', min(6, args.workers), '--complete')
    run('node', build(work, 'joint-auras'), work, rules, '--complete')
    for extra in [[], ['--zero']]:
        for task in ['pairs', 'aura-report']:
            python(task, work, old, *extra)
    python('coverage', work, old)
    run('node', build(work, 'joint-controls'), work, rules)
    python('controls-report', work, old)
    build(work, 'joint-matrix', 'hold-matrix')
    build(work, 'joint-holdout', 'hold-audit')
    python('holdout', work, old)
    python('reserve', work)
    python('holdout', work, old, '--blind')
    python('calibration', work)
    run('node', build(work, 'joint-notes'), work, old, rules, '--complete')
    python('notes-report', work, '--complete')
    if args.through == 'audit':
        return
    run('node', build(work, 'joint-directory'), work, old, (work / 'gear.path').read_text().strip(), rules)
    python('pack', work, old)
    folder = work / 'release' / rules / 'presets'
    python('highlights', work, folder)
    run('node', build(work, 'public-gear'), work, code, work / 'highlights.json')
    python('pack', work, old)
    assert read(folder / 'home.json')['partial'] is False
    print('Static data ready:', folder)


if __name__ == '__main__':
    main()
