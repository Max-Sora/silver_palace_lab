"""Measure the real UI on a local production build, using a fresh ephemeral context per sample.
Timings include UI actionability and scrolling. Text checks guard against stale worker results.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import argparse,time,re,json,os,math,sys,platform
p=argparse.ArgumentParser()
p.add_argument('target')
p.add_argument('out',type=Path)
p.add_argument('--rounds',type=int,default=10)
p.add_argument('--engines',default='chromium,webkit')
p.add_argument('--screens',default='390,1366')
p.add_argument('--public-smoke',action='store_true')
a=p.parse_args()
host=a.target.rstrip('/')+'/'
if not a.public_smoke:assert host.startswith('http://127.0.0.1:')or host.startswith('http://localhost:')
if a.public_smoke:assert a.rounds<=2
a.out.mkdir(exist_ok=True,parents=True)
metrics=[]
warn=[]
start=time.monotonic
def run(engine,browser,screen,count):
    mobile=screen<600
    q=browser.new_context(viewport={'width':screen,'height':844 if mobile else 768},locale='zh-CN',is_mobile=mobile,has_touch=mobile,color_scheme='dark')
    x=q.new_page()
    x.set_default_timeout(30000)
    errs=[]
    x.on('pageerror',lambda msg:errs.append(str(msg)))
    x.on('response',lambda r:errs.append(str(r.status)+' '+r.url[:120])if r.status>=400 else None)
    x.on('console',lambda msg:warn.append(msg.text[:250]) if msg.type in ('warning','error') else None)
    sample=dict(engine=engine,browser=browser.version,width=screen,run=count)
    elem=lambda s:x.locator(s).first
    def push(ref):
        if isinstance(ref,str):ref=x.get_by_role('button',name=ref,exact=True).first
        if mobile:ref.tap()
        else:ref.click()
    def stamp(label,n):
        sample[label]=round((start()-n)*1000)
    def ready():
        elem('.window-gear .gear-choice').wait_for()
        x.locator('.window-gear .pending').first.wait_for(state='hidden')
        label=elem('.window-gear .quicktools').inner_text()
        result=re.search(r'(缓存命中|候选实算)\s*·\s*(\d+) ms',label)
        if not result:result=re.search(r'(缓存命中|候选实算)\s*·\s*(\d+) ms',elem('.window-gear').inner_text())
        assert result,label[:200]
        return result[1],int(result[2])
    try:
        t=start()
        x.goto(host,wait_until='domcontentloaded',timeout=45000)
        elem('.rank-row .open').wait_for()
        stamp('cold_list',t)
        sample['count']=elem('.tally b').inner_text()
        t=start()
        x.reload(wait_until='domcontentloaded',timeout=45000)
        elem('.rank-row .open').wait_for()
        stamp('reload_list',t)
        t=start()
        push(x.locator('.profiles .profile').nth(2))
        elem('.rank-row .lead').filter(has_text='侦探').wait_for()
        stamp('profile',t)
        t=start()
        push(elem('.rank-row .open'))
        elem('.cue').wait_for()
        stamp('open',t)
        push('配装')
        elem('.joint').wait_for()
        stamp('first_advice',t)
        portrait=x.locator('.team-desk .portraits button')
        driver=next(i for i in range(4)if portrait.nth(i).get_attribute('aria-pressed')=='true')
        other=(driver+1)%4
        name=portrait.nth(other).inner_text().split('\n')[0]
        t=start()
        push('换启示')
        sample['first_source'],sample['first_worker']=ready()
        stamp('first_swap',t)
        t=start()
        push(portrait.nth(other))
        sample['switch_source'],sample['switch_worker']=ready()
        assert name in elem('.team-desk .who').inner_text(),name
        stamp('switch',t)
        t=start()
        push(portrait.nth(driver))
        src,sample['warm_worker']=ready()
        assert src=='缓存命中'and '侦探'in elem('.team-desk .who').inner_text()
        stamp('warm_slot',t)
        # Cancel a *new* query. The caller can immediately change the selected member.
        push('配装与手法一起优化')
        cancel=x.locator('.window-gear .pending button').first
        cancel.wait_for()
        t=start()
        push(cancel)
        elem('.window-gear .pending').wait_for(state='hidden')
        stamp('cancel',t)
        t=start()
        push('配装与手法一起优化')
        cancel.wait_for()
        push(portrait.nth(other))
        ready()
        stamp('supersede',t)
        x.wait_for_timeout(270)
        assert name in elem('.team-desk .who').inner_text()
        assert not elem('.window-gear .pending').is_visible()
        assert not elem('.window-gear .problem').is_visible()
        assert not errs,errs
        sample['quick_fetches']=x.evaluate("() => performance.getEntriesByType('resource').filter(r=>r.name.includes('/quick/')&&r.name.endsWith('.bin')).length")
    except Exception:
        print('trace',sample,errs[-3:],warn[-2:],flush=True)
        try:x.screenshot(path=str(a.out/(f'fail-{engine}-{screen}.png')))
        except Exception:pass
        raise
    finally:q.close()
    metrics.append(sample)
    print(engine,screen,count,sample['cold_list'],sample['first_swap'],sample['warm_slot'],sample['cancel'],sample['first_source'],flush=True)
def publish():
    results=[]
    for engine,screen in sorted(set((r['engine'],r['width'])for r in metrics)):
        subset=[m for m in metrics if m['engine']==engine and m['width']==screen]
        n=len(subset)
        for k in subset[0]:
            if k in ('run','width','quick_fetches')or type(subset[0][k])is not int:continue
            s=sorted(v[k]for v in subset)
            results.append(dict(engine=engine,width=screen,n=n,key=k,p50=s[math.ceil(n*.50)-1],p95=s[math.ceil(n*.95)-1],max=s[-1]))
    f=a.out/'timings.json'
    tmp=f.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(raw=metrics,stats=results,warnings=warn,environment=platform.platform(),url=host),ensure_ascii=False,indent=1),'utf8')
    tmp.replace(f)
with sync_playwright()as pw:
    for engine in a.engines.split(','):
        browser=getattr(pw,engine).launch(headless=True,**(dict(channel='msedge')if os.name=='nt'and engine=='chromium'else{}))
        for i in range(a.rounds):
            for screen in map(int,a.screens.split(',')):
                run(engine,browser,screen,i+1)
                publish()
        browser.close()
