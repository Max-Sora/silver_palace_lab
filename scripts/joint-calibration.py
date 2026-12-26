"""Check the actual shipped gear choices against both frozen 178 × 29 splits.
Use --partial while gear batches are still being completed. This file never
alters a recommendation, matrix or search profile.
"""
import csv
import gzip
import hashlib
import json
from pathlib import Path
import sys


def read(p):
    content = p.read_bytes()
    return json.loads(gzip.decompress(content) if p.suffix == '.gz' else content)


def run():
    root = Path(sys.argv[1])
    partial = '--partial' in sys.argv
    manifest = lambda name: read(Path((root / (name + '.path')).read_text().strip()))
    axes, gear = manifest('axes'), manifest('gear')
    assert __debug__ and gear['axisVersion'] == axes['version'] and gear.get('previous')
    out = root / 'reports' / gear['version'] / ('calibrating' if partial else 'evidence')
    out.mkdir(exist_ok=True, parents=True)
    held = root / 'holdout' / axes['version']
    reserved = {r['id'] for r in read(root / 'samples.json')}
    assert len(reserved) == 24
    info = dict(source=gear['version'], axis=axes['version'], complete=not partial,
                candidates=read(Path('apps/web/src/data/jointReserve.json')))
    for key, folder, label in [('fit', held, '留出集补选复查'), ('blind', held / 'blind', '补选后独立复查')]:
        if partial and not (folder / 'holdout.json').is_file():
            continue
        expected = read(folder / 'holdout.json')
        basis = read(folder / 'basis.json')
        assert len(expected) == len(basis) == 41
        assert len({v['actor'] for v in expected}) == 19
        tests = []
        details = []
        for i, (h, row) in enumerate(zip(expected, basis, strict=True)):
            ident = h['id']
            assert ident not in reserved and ident == row['id'] and row['route'] == h['route']
            reserved.add(ident)
            assert h['attempted'] == 5162 and h['valid'] > 0 and row['valid'] == h['baseline']
            block = root / 'gear' / gear['gearEngine'] / (row['block'] + '.gz')
            if not block.exists() and partial:
                continue
            batch = read(block)
            assert batch['key'] == row['block'] and batch['version'] == gear['version']
            item, = [x for x in batch['rows'] if x['id'] == ident]
            result = item['plans'][-1]
            slot = h['slot']
            assert result['key'] == row['p']['file']['key'] and slot == row['p']['file']['driver']
            original = row['p']['file']['input']['team'][slot]
            selected = result['personal'][slot]
            c = selected['cross']
            patch = c['patch']
            for field in ['motiveId', 'motiveRefinement', 'gearRefinements', 'revelationStudyLevels', 'revelationResearch']:
                assert patch.get(field, original.get(field)) == original.get(field), (ident, field)
            assert original['characterId'] == h['actor'] and selected['slot'] == slot
            matrix = read(folder / 'basismatrix' / (str(i) + '.json'))
            assert matrix['id'] == ident and matrix['route'] == h['route'] and matrix['base'] == h['baseline']
            assert len(matrix['entries']) == 5162 and matrix['entries'][0]['damage'] == h['exact']
            actual = c['score']['damage']
            assert h['baseline'] <= h['fast'] <= actual <= h['exact'], (i, h['fast'], actual, h['exact'])
            assert result['team']['score']['damage'] >= selected['winner']['score']['damage'] >= actual
            loss = h['exact'] - actual
            if key == 'fit':
                assert loss == 0, ('regression', ident, loss)
            gap = 100 * loss / h['exact']
            miss = actual <= h['baseline'] < h['exact']
            tests.append((h['loss'], loss, gap, miss))
            details.append([ident, h['slug'], h['opening'], h['route'], h['actor'], result['key'],
                            *['%.2f' % (v / 60) for v in (h['baseline'], h['fast'], actual, h['exact'])],
                            '%.6f' % gap, int(miss), patch['revelationId'], '/'.join(patch['gearIds']),
                            h['lead'], '/'.join(h['keys']), h['attempted'], h['valid']])
        target = out / (label + '.csv')
        tmp = target.with_suffix('.csv.part')
        with tmp.open('w', encoding='utf-8-sig', newline='') as fp:
            w = csv.writer(fp)
            w.writerow('阵容,档位,开局,手法,角色ID,轴指纹,原装DPS,初筛DPS,补选DPS,完整矩阵DPS,补选差距%,遗漏提升,入选启示,入选行装,矩阵启示,矩阵行装,组合,合法'.split(','))
            w.writerows(details)
        tmp.replace(target)
        item = dict(n=len(tests), initial=sum(t[0] == 0 for t in tests), exact=sum(t[1] == 0 for t in tests),
                    maxGap=max((t[2] for t in tests), default=0), missed=sum(t[3] for t in tests),
                    attempts=sum(d[-2] for d in details), legal=sum(d[-1] for d in details),
                    sha256=hashlib.sha256(target.read_bytes()).hexdigest())
        info[key] = item
        print(label, item)
        if not partial:
            assert len(tests) == 41
    target = out / 'calibration.json'
    tmp = target.with_suffix('.json.part')
    tmp.write_text(json.dumps(info, indent=2), 'utf8')
    tmp.replace(target)


if __name__ == '__main__':
    run()
