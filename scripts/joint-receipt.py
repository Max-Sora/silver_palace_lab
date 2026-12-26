"""Bind the QA evidence to an extracted, checksum-verified release.

This script never uploads evidence or build files. A partial dry run is written
to WORK only. Full outputs require final coverage and browser checks.
"""
import argparse, csv, hashlib, json, re, shutil, zipfile
from collections import Counter
from datetime import datetime, timezone, timedelta
from pathlib import Path


def read(path):
    return json.loads(path.read_bytes())


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def write(target, text):
    target.parent.mkdir(exist_ok=True, parents=True)
    tmp = target.with_suffix(target.suffix+'.tmp')
    tmp.write_text(text, encoding='utf-8', newline='\n')
    tmp.replace(target)


def copy(src, dst):
    dst.parent.mkdir(exist_ok=True, parents=True)
    if dst.exists() and dst.stat().st_size == src.stat().st_size and digest(dst) == digest(src):
        return
    tmp = dst.with_suffix(dst.suffix+'.tmp')
    shutil.copyfile(src, tmp)
    assert digest(tmp) == digest(src)
    tmp.replace(dst)


def table(headers, rows):
    def row(cells):
        return '| ' + ' | '.join(str(cell).replace('|', '｜') for cell in cells) + ' |'
    return '\n'.join([row(headers), row(['---']*len(headers)), *(row(r) for r in rows)])


def json_text(value):
    return json.dumps(value, ensure_ascii=False, indent=1)+'\n'


def clean(tag):
    assert re.fullmatch('[a-zA-Z0-9_.-]{1,90}', tag) and '..' not in tag
    return tag


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('workspace', type=Path)
    ap.add_argument('destination', type=Path)
    ap.add_argument('--trial', action='store_true')
    ap.add_argument('--commit', default='')
    ap.add_argument('--preview', default='tested-all')
    ap.add_argument('--check', default='siteFinal')
    ap.add_argument('--http', default='localHttp')
    ap.add_argument('--qa', default='qaAll,qaScale,qaFlows')
    ap.add_argument('--performance', default='performance')
    ap.add_argument('--engine', default='roundE')
    ap.add_argument('--web', default='nativeTests')
    ap.add_argument('--build', default='buildFinal')
    ap.add_argument('--public-http')
    ap.add_argument('--public-qa')
    ap.add_argument('--public-performance')
    opt = ap.parse_args()
    if not __debug__:
        raise RuntimeError('Assertions must be enabled')
    root, dest, trial = opt.workspace.resolve(), opt.destination.resolve(), opt.trial
    if trial:
        assert dest.is_relative_to(root) and not opt.public_http and not opt.commit
    if opt.public_http:
        assert not trial and opt.public_qa and re.fullmatch('[0-9a-f]{40}', opt.commit)
    repo = Path(__file__).resolve().parents[1]
    get = lambda name: read(Path((root/(name+'.path')).read_text().strip()))
    manifests = {k: get(k) for k in ('axes','gear','extra')}
    reports = root/'reports'/manifests['gear']['version']
    overall = reports/('draft' if trial else 'overview')
    details = reports/('all-progress' if trial else 'all')
    archive = 'SP-V6-Joint'+('-LOCAL-TEST' if trial else '')
    version = read(root/(archive+'.json'))
    release = root/(archive+'.zip')
    assert digest(release) == version['sha256'] and version['trial'] == trial
    ext = root/clean(opt.preview)
    board = read(ext/'site/presets/home.json')
    quick = read(ext/'site/presets/quick/keys.json')
    kinds = version['items']
    assert board['rules'] == quick['rules'] == version['rules'] and quick['loadout'] == version['loadout']
    assert board['version'] == version['board'] and board['partial'] == trial
    assert len(quick['refs'])+1 == kinds['quick']
    site = read(root/(clean(opt.check)+'.json'))
    assert site['board'] == version['board'] and site['live'] == version['rules'] and site['preview'] == trial
    stat, metrics = site['stats'], board['summary']
    assert stat['regular'] == stat['scenarios'] == metrics['scenarios']
    assert stat['advanced'] == metrics['advanced'] and stat['entries'] == 3058
    assert metrics['verified'] == metrics['joint'] == stat['advanced']+stat['regular']
    if not trial:
        assert site['checked'] == stat['entries']+stat['rehydrated']
    verifier = digest(root/('audit-live.cjs' if (root/'versioning/basis-change.json').is_file() else 'audit.cjs'))
    auditfile = root/'verified'/verifier/'summary.json'
    audit = read(auditfile)
    summary = read(overall/'summary.json')
    assert summary['draft'] == trial and summary['rules'] == audit['live'] == version['rules']
    assert len(summary['comparison']) == 8
    if not trial:
        assert site['full'] and stat['rehydrated'] == summary['routes'] == metrics['joint']
        assert summary['scenarios'] == stat['regular'] == 157488
        assert stat['groups'] == summary['coverage'] == 138 and summary['actors'] == 21
        assert stat['batches'] == audit['verified'] == audit['total'] == 6562
        assert stat['paired'] == 216 and stat['controls'] == 72
        assert len(site['teamRanks']) == 6 and all(v['teams'] == 3876 for v in site['teamRanks'])
        assert read(details/'manifest.json')['complete']
        assert read(reports/'notes/manifest.json')['full']
        assert not audit['waiting'] and not read(reports/'notes/manifest.json')['invalid']
    p0dir = reports/('p0-preview' if trial else 'p0')
    history = read(p0dir/'summary.json')
    assert history['old'] == manifests['axes']['oldVersion'] and history['version']==version['board'] and history['preview']==trial
    shifts = history['shifts']
    assert len(shifts)==8
    for x in shifts:
        if not trial:
            assert x['size']==3876
        target = {'新版原装':'stock','同轴联换':'fixed','联换重排':'paired'}[x['step'].split('→')[-1]]
        pos = next(v for v in site['teamRanks'] if v['opening']==x['opening'] and v['mode']==target)
        assert x['id']==pos['top'][0]['lineup'] and pos['teams']==x['size']
        assert abs(x['dps']-pos['top'][0]['total']/60)<0.00501
    examples = reports/('examples-preview' if trial else 'examples')
    picks = read(examples/'summary.json')
    assert picks['version']==version['board'] and picks['rules']==version['rules'] and picks['partial']==trial
    if not trial:
        assert len(picks['drivers'])==21 and picks['native']==126 and picks['scored']==534
        controls=read(reports/'controls/manifest.json')
        assert controls['source']==manifests['gear']['version'] and controls['live']==version['rules']
        assert controls['blocks']==476 and controls['scenarios']==9520 and controls['stageRows']==19040
        assert controls['groupRows']==84 and controls['cases']==48
        assert controls['control']==digest(root/'joint-controls.cjs')
        comparison = reports/'evidence/after-cutoff'
        if comparison.exists():
            impact=read(comparison/'manifest.json')
            assert impact['firstGear']==manifests['gear']['version'] and impact['first']==version['rules']
            assert stat['timing']==24 and set(board['timing'])=={'100','0'}
            assert impact['second']!=impact['first'] and impact['blocks']==476 and impact['comparisons']==21760
            assert set(impact['files'])=={'计时变化逐队.csv','计时变化分组.csv'}
            for name,checksum in impact['files'].items():
                assert digest(comparison/name)==checksum
        fit = read(root/'refine-summary.json')
        assert fit['version']==manifests['gear']['gearEngine']==digest(root/'gear.cjs')
        assert digest(root/'extra.cjs')==manifests['extra']['extraEngine']
        if 'previous' in manifests['gear']:
            prior=root.parent/'checked'
            initial=read(prior/'refine-summary.json')
            assert initial['total']==initial['done']==6562 and initial['workers']==initial['queued']==0
            for kind in ['gear','extra']:
                manifest=read(Path((prior/(kind+'.path')).read_text().strip()))
                assert manifest[kind+'Engine']==initial['version']==digest(prior/(kind+'.cjs'))
                if kind=='gear':
                    assert manifest['version']==manifests['gear']['previous']
                    assert manifest['primary']==manifests['gear']['primary']
                else:
                    assert manifest==manifests[kind]
            check=read(reports/'evidence/calibration.json')
            assert check['complete'] and check['source']==manifests['gear']['version']
            assert check['candidates']==read(repo/'apps/web/src/data/jointReserve.json')
            for name, filename in [('fit','留出集补选复查'),('blind','补选后独立复查')]:
                split=check[name]
                assert split['n']==41 and split['attempts']==5162*split['n']
                assert split['sha256']==digest(reports/'evidence'/(filename+'.csv'))
            assert check['fit']['exact']==check['fit']['n']
        else:
            assert fit['version']==manifests['extra']['extraEngine']
        assert fit['total']==fit['done']==6562 and fit['queued']==fit['workers']==0
        assert fit['metrics']['plans']==metrics['joint']
        if (root/'versioning/basis-change.json').exists():
            sealed=read(root/'paired-scope-checked.json')
            first=read(root/'paired-scope.json')
            assert {k:v for k,v in sealed.items() if k!='details'}=={k:v for k,v in first.items() if k!='details'}
            assert sealed['blocks']==476 and sealed['confirmation']==version['rules']
            assert all(v['plans']==u['plans'] and v['block']==u['block'] for v,u in zip(sealed['details'],first['details'],strict=True))
            assert sum(r['scenarios'] for r in read(root/'equivalence-checked.json'))==48
        assert all(manifests[job]['primary']!=manifests[job]['version'] and manifests[job]['postRules']==version['rules'] for job in ('gear','extra'))
        with (details/'档位计算与排名变化.csv').open(encoding='utf-8-sig') as f:
            by_group=list(csv.DictReader(f))
        for field,title in (('checks','同轴还原试验'),('valid','还原有效'),('fixed','修正同轴条数'),('paired','修正重排条数')):
            assert fit['metrics'][field]==sum(int(g[title]) for g in by_group)
        if 'previous' in manifests['gear']:
            for field,label in [('plans','补选轴数'),('scans','补选比较'),('valid','补选有效'),('leaders','主控重新配装'),
                                ('allies','队友重新配装'),('extraTests','补选单人尝试'),('extraLegal','补选单人合法'),
                                ('reruns','补选重排调用'),('checks','补选新增还原'),('validChecks','补选新增还原有效'),
                                ('retained','保留前轮配装列'),('fixed','补选同轴提升'),('paired','补选重排提升')]:
                assert fit['metrics']['reserve_'+field]==sum(int(g[label]) for g in by_group)
            assert fit['metrics']['reserve_plans']==sum(int(g['routes']) for g in by_group if int(g['编号'])<68)
            for field,title in (('checks','首次还原试验'),('valid','首次还原有效'),('fixed','首次还原同轴提升'),('paired','首次还原重排提升')):
                assert initial['metrics'][field]==sum(int(g[title]) for g in by_group)
        with (reports/'controls/动机附记变化汇总.csv').open(encoding='utf-8-sig') as f:
            summary_rows=list(csv.DictReader(f))
        assert len(summary_rows)==84 and all(int(v['换回反胜'])==0 for v in summary_rows)
        with (reports/'controls/复查前后胜负.csv').open(encoding='utf-8-sig') as f:
            assert len(list(csv.DictReader(f)))==16
    evidence = {}

    def add(src, label):
        label = Path(label).as_posix()
        assert '..' not in label and not any(c in label for c in ':\\') and not label.startswith('/')
        assert src.is_file() and not src.is_symlink() and label not in evidence
        evidence[label] = src

    for folder in [overall, details, reports/'notes', reports/'paired', reports/'controls', reports/'evidence', p0dir, examples]:
        for f in folder.rglob('*'):
            if f.is_file() and f.suffix in {'.csv','.json','.gz','.md','.pdf','.html'}:
                add(f, f.relative_to(reports))
    if not trial:
        handout = root/'output/pdf/SP-V6-680.pdf'
        assert handout.stat().st_mtime_ns >= (overall/'合作方一页摘要.html').stat().st_mtime_ns
        assert handout.read_bytes().startswith(b'%PDF-')
        add(handout, 'overview/'+handout.name)
    add(repo/'docs/JOINT-GEAR.md', '复现说明.md')
    add(repo/'scripts/joint-inputs.json', 'checks/inputs.json')
    add(root/(archive+'.json'), 'checks/package.json')
    add(auditfile, 'checks/batch-validation.json')
    add(root/(opt.check+'.json'), 'checks/decoder.json')
    for item in ('refine-summary.json','versioning/basis-change.json','versioning/manual-scope.json','paired-scope.json','equivalence.json','paired-scope-checked.json','equivalence-checked.json','bridge/host-comparison.json','throughput.json'):
        if (root/item).is_file():
            add(root/item, 'checks/'+Path(item).name)
    for f in sorted((root/'before').glob('*.png')):
        add(f, 'screens/before/'+f.name)
    # Do not copy personal machine paths, shell scripts or scheduler environments.
    tests = []
    test_logs = {}
    for name, tag in [('引擎',opt.engine),('网页',opt.web),('生产构建',opt.build)]:
        if trial and name == '引擎':
            continue
        tag = clean(tag)
        assert (root/(tag+'.done')).read_text('utf8').strip() == '0', tag
        raw = (root/(tag+'.log')).read_text('utf8',errors='replace')
        raw = re.sub(r'\x1b\[[0-9;]*m', '', raw)
        found = re.findall(r'\bTests\s+([0-9]+) passed \(([0-9]+)\)', raw)
        if name != '生产构建':
            assert found and found[-1][0] == found[-1][1], (name, tag)
            result = found[-1][0]+' 项通过'
        else:
            assert 'built in' in raw
            result = '成功'
        tests.append([name,result])
        test_logs[name]=[s.strip() for s in raw.splitlines() if re.search(r'(Test Files|Tests\s+\d|Duration\s|built in|\.test\.ts\s+\()',s) and ':' not in s[:5]]
    logdir = root/'receipt-tables'/version['board']
    write(logdir/'suites.json', json_text(test_logs))
    add(logdir/'suites.json', 'checks/suites.json')
    checksums = read(ext/'checksums.json')
    assert len(checksums) == version['files']
    host_tables = []
    hosts = {}
    for name, tag in [('本地',opt.http),('公网',opt.public_http)]:
        if not tag:
            continue
        path = root/(clean(tag)+'.json')
        result = read(path)
        assert result['version'] == version['board'] and result['rules'] == version['rules']
        expect = 'https://sp.soramax.xyz/' if name == '公网' else 'http://127.0.0.1:'
        assert result['base'].startswith(expect)
        hosts[name] = result['base']
        data = result['checks']
        assert len(data) >= 28 and len(set(d['path'] for d in data)) == len(data)
        assert all(d['status'] == 200 and checksums[d['path'] if d['path'] != '/' else 'index.html'] == d['sha256'] for d in data)
        assert all(any(d['path'].startswith(prefix) for d in data) for prefix in (
            'presets/quick/', 'presets/recommend/', 'presets/clock/', 'presets/roster/', 'presets/team/',
            'presets/original/', 'assets/engine.worker-', 'assets/main-', 'game-icons/Icon/Gear/'))
        entry = next(d for d in data if d['path'] == '/')
        if name == '公网':
            assert entry['release'] and entry['release'].endswith(version['rules'][:8])
        host_tables.append([name,len(data),sum(i['tries']-1 for i in data),sum(i['bytes'] for i in data),entry['release'] or '本地压缩包'])
        add(path, 'checks/'+tag+'.json')
        if not trial:
            leaders = 'localLeaders' if name == '本地' else 'publicLeaders'
            report = root/leaders/'leaders.json'
            probes = read(report)
            assert probes['base'] == result['base'] and probes['board'] == version['board']
            examples_by_key = {(r['opening'],r['mode']):r for r in probes['checked']}
            assert len(examples_by_key) == len(probes['checked']) == 6
            for shift in shifts:
                key = ('满能' if shift['opening']==100 else '零能',shift['step'].split('→')[-1])
                sample = examples_by_key[key]
                assert shift['id'] in sample['url'] and sample['team'] == shift['team']
                assert abs(sample['dps']-shift['dps']) < .0051
            add(report,'checks/'+leaders+'.json')
    run_tables, browser_logs = [], []
    expected_widths = {360,390,430,900,1366,1440,1920}
    for location, tags in [('本地',opt.qa),('公网',opt.public_qa)]:
        if not tags:
            continue
        where = hosts[location]
        failed = images = preload = other = events = 0
        browsers, devices, done = set(), set(), set()
        totals = Counter()
        samples = 0
        for tag in tags.split(','):
            folder = root/clean(tag)
            data = sorted(folder.glob('*/*/*-steps.json'))
            assert data and (root/(tag+'.done')).read_text('utf8').strip() == '0', tag
            for f in data:
                record = read(f)
                width, height = record['viewport']
                engine, theme, scale = (record[k] for k in ('browser','theme','scale'))
                assert not record['failed'] and not record['requests']
                assert all(not r.get('bad') and not r.get('overflow') for r in record['steps'])
                assert all(v['page'].startswith(where) or v['page'].startswith('lineup=') for v in record['steps'] if v['label']=='navigate' and v['page'].startswith('http'))
                browsers.add(engine)
                devices.add((engine, width, theme, scale))
                labels = set(r['label'] for r in record['steps'])
                if 'team' in labels and 'first screen' in labels:
                    assert {'joint','try','apply','book','credit','back and refresh'} <= labels
                    done.add((engine,width,theme,scale))
                warnings = record['warnings']
                assert not any('SecurityError:' in s or 'replaceState() more than' in s or 'Content Security Policy' in s for s in warnings)
                load_warnings = sum('was preloaded using link preload' in line for line in warnings)
                preload += load_warnings
                other += len(warnings)-load_warnings
                samples += 1
                events += len(record['steps'])
                totals.update(labels)
                browser_logs.append(dict(scene=location,case=tag,browser=engine,width=width,height=height,
                                         theme=theme,scale=scale,steps=len(record['steps']),errors=len(record['failed']),
                                         http=len(record['requests']),preload=load_warnings,other=len(warnings)-load_warnings))
            for path in folder.rglob('*'):
                if path.suffix in ('.json','.png'):
                    images += int(path.suffix=='.png')
                    add(path,'screens/'+tag+'/'+path.relative_to(folder).as_posix())
        if not trial and location=='本地':
            assert all((b,w,t,100) in done for b in ('chromium','webkit') for w in expected_widths for t in ('light','dark'))
            assert all(any((b,w,t,125) in done for t in ('light','dark')) for b in ('chromium','webkit') for w in expected_widths)
            assert all(totals[k]>=4 for k in ('linked-comparison','history','stored reload','support-swap','reuse full joint','notes-1','matched-100','matched-0','inventory','native result','restored gear'))
        if location=='公网':
            assert browsers=={'chromium','webkit'} and {390,1366} <= {x[1] for x in devices}
            assert all(totals[k] for k in ('home','joint','ranking','matched-100','matched-0','apply','portable comparison','native result','restored gear'))
        run_tables.append([location,samples,events,images,preload,other,failed])
    write(logdir/'browsers.json',json_text(browser_logs))
    add(logdir/'browsers.json','checks/browsers.json')

    timings = []
    perf_titles = {'cold_list':'冷开排名','reload_list':'刷新排名','profile':'换预设','open':'开工作区','first_advice':'联合建议',
                   'first_swap':'首次换装','switch':'换角色','warm_slot':'返回缓存','cancel':'取消计算','supersede':'切换并取消'}
    perf_coverage = []
    for label, tag in [('本地',opt.performance),('公网',opt.public_performance)]:
        if not tag:
            continue
        data = root/clean(tag)/'timings.json'
        perf = read(data)
        assert perf['url'] == hosts[label]
        if not trial:
            assert all('3876' in re.sub('[^0-9]','',r['count']) for r in perf['raw'])
            if label == '本地':
                assert all(sum(r['engine']==b and r['width']==w for r in perf['raw'])>=10
                           for w in (390,1366) for b in ('chromium','webkit'))
        add(data, 'checks/'+tag+'.json')
        for key,title in perf_titles.items():
            measurements = [x for x in perf['stats'] if x['key']==key]
            if not measurements:
                continue
            def view(x):
                return str(x['p50'])+' / '+str(x['p95']) if x['n']>=10 else str(x['max'])
            index = {(r['engine'],r['width']):view(r) for r in measurements}
            timings.append([label,title,*[index.get((engine,w),'—') for engine in ['chromium','webkit'] for w in [390,1366]]])
        perf_coverage.append([label,len(perf['raw']),sum(v['first_source']=='缓存命中' for v in perf['raw']),
                              sum(v['switch_source']=='缓存命中' for v in perf['raw']),
                              '、'.join(sorted({x['engine']+' '+x['browser'] for x in perf['raw']}))])
    jobs = []
    times = []
    primary = root
    observed = [(root,k,k,m)for k,m in manifests.items()]
    decision = ''
    if 'primary' in manifests['gear'] and root.name in ('checked','selected'):
        primary = root.parent
        observed = []
        for key, label in [('axes','新轴'),('gear','转制档联换'),('extra','原生档联换')]:
            entry = read(Path((primary/(key+'.path')).read_text().strip()))
            expected = manifests[key]
            assert entry['version']==expected.get('primary',expected['version']) and entry['blocks']==expected['blocks']
            observed.append((primary,key,label,entry))
        checked = primary/'checked'
        for key,label in [('gear','转制档复查'),('extra','原生档复查')]:
            m=read(Path((checked/(key+'.path')).read_text().strip()))
            assert m['version']==manifests[key].get('previous',manifests[key]['version'])
            observed.append((checked,key,label,m))
        if 'previous' in manifests['gear']:
            observed.append((root,'gear','转制档全员补选',manifests['gear']))
            add(checked/'refine-summary.json','checks/initial-review.json')
            for name in ('equivalence-checked.json','paired-scope-checked.json'):
                if not trial or (checked/name).exists():
                    add(checked/name,'checks/initial-'+name)
        baseline=primary/'reports'/manifests['gear']['primary']/'controls'
        if (baseline/'manifest.json').exists():
            origin = read(baseline/'manifest.json')
            assert origin['source']==manifests['gear']['primary'] and origin['live']==version['rules']
            rescored=Counter()
            with (baseline/'同队友换回对照.csv').open(encoding='utf-8-sig') as f:
                data=list(csv.DictReader(f))
            assert len(data)==19040
            for r in data:
                if any(float(v)<0 for k,v in r.items() if k.startswith('入选减') and v):
                    rescored[r['口径']]+=1
            decision = (f"初筛时分别核查 9,520 个同队友场景，固定轴 {rescored['联换定轴']} 个、重排 {rescored['重排保优']} 个"
                "可通过换回原动机或原附记进一步提高。复查处理了全部候选轴，保留更高的合法结果。详见 controls 和 controls-initial。")
            for p in baseline.iterdir():
                if p.suffix in ('.csv','.json'):
                    add(p,'controls-initial/'+p.name)
    for origin, name, label, m in observed:
        folder = origin/name/m[('axis' if name=='axes' else name)+'Engine']
        dates = [datetime.fromtimestamp(p.stat().st_mtime,tz=timezone.utc) for p in folder.glob('*.gz')]
        assert dates and (trial or len(dates)==len(m['blocks'])), (name,len(dates))
        trail = folder/'progress.ndjson'
        start = min(dates)
        if trail.is_file():
            for entry in trail.read_text('utf8').splitlines():
                step = json.loads(entry)
                start = min(start,datetime.fromisoformat(step['utc'])-timedelta(seconds=step['elapsed']))
        end = max(dates)
        times.extend([start,end])
        jobs.append([label,len(dates),len(m['blocks']),start.strftime('%m-%d %H:%M'),end.strftime('%m-%d %H:%M')])
    plan = primary/'bridge/plan.json'
    extra_partition = primary/'bridge/native.json'
    if extra_partition.is_file():
        first, second, all_jobs = (read(p) for p in [plan, extra_partition, primary/'bridge/merged.json'])
        for key in ('manifest', 'verifier'):
            assert first[key] == second[key] == all_jobs[key]
        assert not set(first['axes']).intersection(second['axes'])
        assert all_jobs['axes'] == first['axes'] + second['axes']
        for definition in (plan, extra_partition):
            receipts = primary/'partitions'/hashlib.sha256(definition.read_bytes()).hexdigest()
            assert {x['i'] for x in read(receipts/'received.json')} == set(read(definition)['axes'])
        plan = primary/'bridge/merged.json'
    dist_note = ''
    if plan.exists():
        assist = read(plan)
        assert len(set(assist['axes'])) == len(assist['axes']) and set(assist['axes']) <= set(range(len(manifests['axes']['blocks'])))
        dist_note = f"共划出 {len(assist['axes']):,} 个互斥块交给远端低优先级进程池。跨系统基准见 checks/host-comparison.json。"
    span = round((max(times)-min(times)).total_seconds()/60)
    runtime = f'{span//60} 小时 {span%60} 分'
    write(logdir/'validated-release.json',json_text({'trial':trial,'utc':datetime.now(timezone.utc).isoformat(),
          'git':opt.commit,'version':version,'stats':stat,'host':hosts,'metrics':metrics,'summary':run_tables,
          'jobs':jobs,'spanMinutes':span,'suites':tests,'http':host_tables}))
    add(logdir/'validated-release.json', 'checks/validated-release.json')
    # Full ranking rows are available in the per-group exports. Also supply a
    # compact list of the leaders reconstructed using the actual UI comparator.
    with (logdir/'tops.csv').open('w',encoding='utf-8-sig',newline='') as f:
        out=csv.writer(f)
        out.writerow(['开局','口径','名次','阵容','主控ID','起始手法','团队总伤','团队DPS','编号'])
        for r in site['teamRanks']:
            for n,top in enumerate(r['top'],1):
                out.writerow([r['opening'],{'stock':'原装','fixed':'同轴联换','paired':'联换重排'}[r['mode']],n,
                              '、'.join(top['names']),top['driver'],'常规' if top['route']=='regular' else '进阶',
                              top['total'],f"{top['total']/60:.2f}",top['lineup']])
    add(logdir/'tops.csv', '双开局三口径前十.csv')
    mark = '部分数据 · 仅本机联调' if trial else '正式包 · ' + ('已查公网' if opt.public_http else '本地验收')
    docs = [
        '# 白银之城 V6 发布与验收记录',
        '**'+mark+'**　[主站](https://sp.soramax.xyz/) · [满能 680 组](https://sp.soramax.xyz/?compare=C01-D21&opening=100) · [零能 680 组](https://sp.soramax.xyz/?compare=C01-D21&opening=0)',
        ('[GitHub 提交](https://github.com/Max-Sora/silver_palace_lab/commit/'+opt.commit+')') if opt.commit else '本地构建已打包。',
        '## 版本与范围',
        table(['对象','值'],[['发布包',archive+'.zip'],['包 SHA-256',version['sha256']],['榜单',version['board']],
            ['战斗规则',version['rules']],['配装缓存',version['loadout']],['旧榜',manifests['axes']['oldVersion']]]),
        f"本包 {version['files']:,} 个站点文件，{stat['entries']:,} 条公开目录记录。"
        f"共 {stat['groups']} 个计算档、{stat['scenarios']:,} 个主控场景、{stat['regular']:,} 条常规轴、{stat['advanced']:,} 条进阶轴。"
        f"战斗模型已逐事件核验 {metrics['verified']:,} 条，浏览器解码器复核 {stat['rehydrated']:,} 条，"
        f"并与线下胜负比对 {stat['paired']} 项、与单份光环对照比对 {stat['controls']} 项。"
        f"随包可用的快捷结果 {len(quick['refs']):,} 条。",
        '## 怎样看自己的主控',
        '在《全角色双开局配装示例》按主控和开局检索。每行列出原生 P0 的一整支实跑队，专项档位见《分档主控与全队实际配装》。每档分原装、同轴联换、联换重排三行，分别锁定该主控取最高，各行可能选到不同队友。比较时看同起点原装和同轴两列。重排行还包括换轴收益。原生空附记没有额外预算，独立补足四槽的实验在 notes。完整组合点击整队详情复查。',
        '## 全员 P0 的名次变化',
        '每队按本站排序逐档取高。新进前十指此前未进入前十而在后一列进入。比较新版原装与同轴联换时，同一条轴不改输入，但四名主控和不同手法可以在各自档内重新竞争。百分比为逐队变化的中位数。',
        table(['开局','比较','队数','涨','跌','持平','中位变化','变更主控','新进前十'],[
            ['满能' if r['opening'] else '零能',r['step'],r['size'],r['higher'],r['lower'],r['equal'],
             f"{r['medianPct']:+.2f}%",r['swaps'],r['top10']] for r in shifts]),
        '逐队名次、主控、总伤与站内链接在 P0-满能.csv 和 P0-零能.csv。排名按未取整总伤，只有完全相同时再比较切换次数、步数和编号。',
        '## 玩家能看到的变化',
        '- 首页从原装口径开始，在同轴联换和联换重排之间切换。每一行都用同一目标和时长计分。\n'
        '- 预设和队友筛选分开。打开队伍可切人、读逐件精炼和附记、核对被动、比较单换与整套、试穿和撤销。\n'
        '- 个人方案和全队联换按实际伤害比较，动机、行装、启示和附记保留对应预算。可按需深搜，换角色时取消过期请求。\n'
        '- 法索三种操作独立计算，旧轴显示首个不兼容处。灰姑娘和侦探对照提供开局、队友和手法筛选。重复团队光环的叠加仍待实测。',
        '## 可追溯计算',
        table(['任务','收到的块','目标块','开始 UTC','最后落盘 UTC'],jobs),
        f"从第一批任务开始到最后一块落盘，跨度约 {runtime}。含等待、跨机传输与断点恢复。各阶段有并行，不计随后封包和端侧验收。"+dist_note,
        decision,
        '## 回归与页面',
        table(['套件','结果'], tests),
        table(['位置','视口轮次','操作与断言记录','截图','预加载提示','其他提示','异常'],run_tables),
        '手机竖屏与平板使用 Windows 上的 Chromium 与 WebKit 触控模拟。未覆盖 iPhone 实机。记录含首次进入、队伍筛选、进详情、试穿、应用、撤销、刷新与分享等完整步骤。WebKit 的模块预加载提示单列，所有页面错误与网络失败都单独检查。',
        table(['位置','HTTP 文件数','重试次数','校验字节','发布头'],host_tables),
        '分别用空白浏览器上下文打开满能、零能的原装、同轴联换和联换重排榜首链接。核对原装分，应用候选后核对榜首分，撤销后再确认恢复。详见 checks 中的 Leaders 记录。' if not trial else '',
        '## 加载表现',
        table(['位置','样本','首次换装命中','换人命中','浏览器版本'],perf_coverage),
        '每格为 P50 / P95，单位毫秒。每轮新开独立上下文，包含等待控件可点的时间。少于 10 次的公网抽查只列最大值，不估算分位数。这里的换装是打开候选页，按需穷举不在计时内。',
        table(['位置','操作','Chromium 390','Chromium 1366','WebKit 390','WebKit 1366'],timings),
        '## 复查与回滚',
        '本地解压发布包，运行 `python serve.py --verify --port 18973`，访问 [本地站](http://127.0.0.1:18973/)。仅绑定回环地址。'
        '复现脚本、测试命令和计算范围在复现说明中。浏览器不会启动全榜离线任务。',
        '旧站保留独立目录、原始索引和配置。需要回滚时先确认当前 SP 版本与本包一致，使用部署记录对应的 rollback 操作，仅恢复 SP 虚拟主机，并验证 Caddy 配置，再平滑重载。'
        '检查首页发布头、旧榜指纹与历史预设的加载。不要混搭新旧索引、配装缓存和引擎。玩家个人仓库存储留在浏览器。',
        '证据包中 overview 为研究说明和单页摘要，paired/full 与 paired/zero 为逐组对照，all 为全角色和排名变化，notes 为原生四槽补充实验，controls 为动机与附记的逐队换回对照，evidence 为逐项验算，screens 为前后对照与步骤，checks 为版本、性能与验收结果。']
    write(logdir/'交付与验收.md','\n\n'.join(docs)+'\n')
    add(logdir/'交付与验收.md', '交付与验收.md')
    write(logdir/'checksums.sha256',''.join(digest(file)+'  '+label+'\n' for label,file in sorted(evidence.items())))
    add(logdir/'checksums.sha256','checksums.sha256')
    bundle = dest/('evidence-public.zip' if opt.public_http else 'evidence.zip')
    temp = bundle.with_suffix('.zip.tmp')
    dest.mkdir(exist_ok=True,parents=True)
    with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=3) as pack:
        for label,file in sorted(evidence.items()):
            method=zipfile.ZIP_STORED if file.suffix in ['.gz','.pdf','.png'] else zipfile.ZIP_DEFLATED
            pack.write(file,label,compress_type=method)
    with zipfile.ZipFile(temp) as pack:
        assert not pack.testzip()
        assert set(pack.namelist())==set(evidence)
    temp.replace(bundle)
    print('verified',len(evidence),'evidence records',bundle,digest(bundle),flush=True)
    for label,file in evidence.items():
        if (label.startswith(examples.name+'/') and label.endswith('.csv')) or label.startswith(p0dir.name+'/P0-') or label.endswith(('.md','.pdf','.html')) or label.endswith('前十.csv') or label.endswith('全角色联合配装.csv') or label.endswith('档位计算与排名变化.csv'):
            copy(file,dest/Path(label).name)
    if not trial:
        copy(release,dest/release.name)
        for source,title in [('five-teams','五队完整矩阵对照'),('detective-d21','侦探54步联换复现'),
                             ('补选后独立复查','独立样本与完整矩阵差距')]:
            copy(reports/'evidence'/(source+'.csv'),dest/(title+'.csv'))
        copy(reports/'controls/双方同轴还原胜负.csv',dest/'680组动机附记还原.csv')
        for name in ('全员动机附记交叉.csv','原生档四槽同预算.csv'):
            copy(reports/'notes'/name,dest/name)
        copy(reports/'controls/动机附记变化汇总.csv',dest/'动机附记变化汇总.csv')
        copy(reports/'evidence/after-cutoff/计时变化分组.csv',dest/'侦探蓄力计时对照.csv')
        copy(root/(archive+'.json'),dest/(archive+'.json'))
        for name in ('full','zero'):
            copy(reports/'paired'/name/'分组统计.csv',dest/('680组统计-'+name+'.csv'))
            for pair in ('P0','C01-D01','C01-D21'):
                copy(reports/'paired'/name/(pair+'.csv'),dest/('680组逐队-'+pair+'-'+name+'.csv'))
        addendum = 'public' if opt.public_http else 'local'
        write(dest/('SHA256-'+addendum+'.txt'),digest(bundle)+'  '+bundle.name+'\n'+version['sha256']+'  '+release.name+'\n')


if __name__=='__main__':
    main()
