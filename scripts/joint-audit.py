"""Independently replay published gear candidates and issue sealed receipts.

python scripts/joint-audit.py WORKSPACE [--follow] [--workers 1] [--complete]
Only the actual Node verifier may issue certificates. No partial results qualify
for --complete. Input blocks are immutable and may appear in any order.
"""
import argparse
from collections import Counter
import concurrent.futures as cf
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time


def read(p):
    return json.loads(p.read_bytes())


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def put(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix('.tmp.' + str(os.getpid()))
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding='utf8')
    # A live Windows reader can briefly block an otherwise atomic rename.
    for attempt in range(8):
        try:
            tmp.replace(p)
            break
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(.02 * (attempt + 1))


def validate(receipt, board, axis_file, joint_file, block, code, live):
    k = block['key']
    expected = dict(version=board['version'], rules=board['rules'], live=live, source=k, code=code,
                    ax=digest(axis_file), joint=digest(joint_file), group=block['group'], part=block['part'])
    actual = read(receipt)
    for field, value in expected.items():
        if actual.get(field) != value:
            raise ValueError(f"Invalid {field} in {receipt}")
    plans = actual['regular'] + actual['advanced']
    if (actual['regular'] != 24 or not 24 <= plans <= 48 or actual['replays'] < plans * 2 or
            actual['planned'] != plans * 2 * board['replan']):
        raise ValueError(f"Missing full replays for {k}")
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--workers', type=int, choices=range(1, 7), default=1)
    parser.add_argument('--batch', type=int, default=12)
    parser.add_argument('--complete', action='store_true')
    parser.add_argument('--follow', action='store_true')
    parser.add_argument('--max-idle', type=int, default=1200)
    args = parser.parse_args()
    root = args.root.resolve()
    binding = root / 'versioning/basis-change.json'
    exe = root / ('audit-live.cjs' if binding.exists() else 'audit.cjs')
    code = digest(exe)
    folder = root / 'verified' / code
    rules = (root / 'rules.txt').read_text('ascii').strip()
    live = read(binding)['publish'] if binding.exists() else rules
    if binding.exists():
        assert (root/'live.txt').read_text().strip() == live
    boards = {}
    entries = {}
    outstanding = {}
    passed = {}
    for job in ['gear', 'extra']:
        m = boards[job] = read(Path((root / (job + '.path')).read_text().strip()))
        assert rules == m['rules'] and digest(root / (job + '.cjs')) == m[job + 'Engine']
        assert digest(root / 'axes.cjs') == m['axisEngine']
        for i, b in enumerate(m['blocks']):
            k = b['key']
            ax = root / 'axes' / m['axisEngine'] / (k + '.gz')
            joint = root / job / m[job + 'Engine'] / (k + '.gz')
            cert = folder / m['version'] / (k + '.json')
            assert k not in entries
            entries[k] = (job, i, cert, m, ax, joint, b)
            if cert.exists():
                passed[k] = validate(cert, m, ax, joint, b, code, live)
            else:
                outstanding[k] = entries[k]
    assert len(entries) == 6562
    started = time.monotonic()
    last = started
    retries = Counter()

    def snapshot():
        buckets = {}
        for job in boards:
            st = Counter()
            by_character = Counter()
            for k, cert in passed.items():
                if entries[k][0] != job:
                    continue
                st['blocks'] += 1
                st.update({n: cert[n] for n in ('regular', 'advanced', 'replays', 'edits', 'planned', 'unique', 'ms')})
                by_character.update(cert['deltas'])
            buckets[job] = dict(counts=st, deltas=by_character)
        put(folder / 'summary.json', dict(verifier=code, rules=rules, live=live, total=len(entries), verified=len(passed),
            waiting=len(outstanding), time=datetime.now(timezone.utc).isoformat(), scopes=buckets, retries=retries))

    def run(group):
        job = entries[group[0]][0]
        indices = [str(entries[k][1]) for k in group]
        flags = getattr(subprocess, 'BELOW_NORMAL_PRIORITY_CLASS', 0) | getattr(subprocess, 'CREATE_NO_WINDOW', 0)
        try:
            result = subprocess.run(['node', '--max-old-space-size=1550', exe, root, job, rules, *indices],
                capture_output=True, creationflags=flags, timeout=1800, encoding='utf8', errors='replace')
            return (result.returncode, result.stderr[-2000:])
        except subprocess.TimeoutExpired:
            return (1, 'time limit exceeded')

    snapshot()
    print(len(passed), '/', len(entries), 'initial', code, flush=True)
    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        while outstanding:
            active = {}
            for job in boards:
                subset = [k for k, info in outstanding.items() if info[0] == job and info[5].exists()]
                while subset and len(active) < args.workers:
                    group = subset[:max(1, args.batch)]
                    if retries[group[0]]:
                        group = group[:1]
                    subset = subset[len(group):]
                    active[pool.submit(run, group)] = group
            if not active:
                if not args.follow:
                    break
                if time.monotonic() - last > args.max_idle:
                    raise RuntimeError('Producer stalled. Inspect queue logs before resuming.')
                time.sleep(15)
                continue
            for future in cf.as_completed(active):
                group = active[future]
                status, reason = future.result()
                if status:
                    print('Verifier error', reason, flush=True)
                for k in group:
                    _, _, cert, m, ax, joint, block = entries[k]
                    if not cert.exists():
                        retries[k] += 1
                        if retries[k] > 2:
                            raise RuntimeError('Unverified block ' + k + ': ' + reason)
                        continue
                    passed[k] = validate(cert, m, ax, joint, block, code, live)
                    del outstanding[k]
                    last = time.monotonic()
                print(len(passed), '/', len(entries), entries[group[0]][0], round(time.monotonic() - started), 's', flush=True)
            snapshot()
    if args.complete and outstanding:
        raise RuntimeError(f'{len(outstanding)} blocks missing or pending')
    print('verified', len(passed), 'pending', len(outstanding), flush=True)


if __name__ == '__main__':
    main()
