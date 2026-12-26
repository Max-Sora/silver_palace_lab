"""Open all six P0 rank leaders in clean browsers, including apply and undo.
Usage: python scripts/joint-rank-links.py WORKSPACE http://127.0.0.1:18973/
Requires the P0 report generated from the same release and Playwright.
"""
from pathlib import Path
from urllib.parse import urlsplit
import csv, json, sys, re, os
from playwright.sync_api import sync_playwright
z = Path(sys.argv[1]).resolve()
host=sys.argv[2].rstrip('/')+'/'
if not __debug__:raise RuntimeError('Assertions must be enabled')
assert host in ('http://127.0.0.1:18973/','https://sp.soramax.xyz/')
read = lambda f:json.loads(f.read_bytes())
m=read(Path((z/'gear.path').read_text().strip()))
folder=z/'reports'/m['version']/'p0'
manifest=read(z/'SP-V6-Joint.json')
assert read(folder/'summary.json')['version']==manifest['board']
output=z/('publicLeaders' if host.startswith('https:') else 'localLeaders')
output.mkdir(exist_ok=True)
assert manifest['trial'] is False
result=[]
with sync_playwright() as api:
    browser=api.chromium.launch(headless=True,**(dict(channel='msedge') if os.name=='nt' else {}))
    for op in ('满能','零能'):
        with (folder/('P0-'+op+'.csv')).open(encoding='utf-8-sig')as f:rows=list(csv.DictReader(f))
        assert len(rows)==3876
        for kind in ('新版原装','同轴联换','联换重排'):
            winner=next(r for r in rows if r[kind+'名次']=='1')
            link=winner[kind+'详情']
            assert urlsplit(link).netloc=='sp.soramax.xyz'
            page=browser.new_page(viewport={'width':1366,'height':768},locale='zh-CN')
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)[:100]))
            resp=page.goto(host+'?'+urlsplit(link).query,wait_until='domcontentloaded',timeout=65000)
            assert resp.status==200
            if host.startswith('https:'):assert resp.headers.get('x-sp-release')=='v6-joint-'+manifest['rules'][:8]
            page.set_default_timeout(65000)
            def val(selector):
                return float(re.search(r'[\d,]+(?:\.\d+)?',page.locator(selector).first.inner_text()).group(0).replace(',',''))
            score=val('.scorebar strong')
            target=int(winner[kind+'总伤'])/60
            if kind!='新版原装':
                rec=val('.team-desk .joint .total strong')
                assert abs(rec-target)<.0051,(rec,target,link)
                page.get_by_role('button',name='应用并看轴',exact=True).first.click()
                assert abs(val('.scorebar strong')-target)<.0051
                page.get_by_role('button',name='撤销',exact=True).first.click()
                assert val('.scorebar strong')==score
            else:assert abs(score-target)<.0051
            assert not errors,errors
            result.append(dict(opening=op,mode=kind,team=winner['四人阵容'],stock=score,dps=round(target,2),url=link))
            print(op,kind,winner['四人阵容'],score,round(target,2),flush=True)
            page.close()
    browser.close()
(output/'leaders.json').write_text(json.dumps(dict(board=manifest['board'],base=host,checked=result),ensure_ascii=False,indent=2),'utf8')
