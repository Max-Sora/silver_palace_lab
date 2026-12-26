"""Browser acceptance on published or preview assets. Uses isolated, empty contexts.
Requires Python Playwright and WebKit, Edge or Chromium. No storage writes to the site.
"""
from pathlib import Path
import json,sys,time,traceback,os,re,argparse
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('target')
parser.add_argument('out',type=Path)
parser.add_argument('--engines',default='chromium,webkit')
parser.add_argument('--screens',default='360,390,430,900,1366,1440,1920')
parser.add_argument('--flows',default='home,detail')
parser.add_argument('--partial',action='store_true')
parser.add_argument('--scale',default=100,type=int)
parser.add_argument('--scheme',choices=['dark','light','both','mixed'],default='mixed')
parser.add_argument('--timeout',type=int,default=24000)
args=parser.parse_args()
dims={360:800,390:844,430:932,900:1000,1366:768,1440:900,1920:1080}
base=args.target.rstrip('/')+'/'
sample='728f6e90102f695314df64d091b355458083b909d40bb44755941e322e380452'
d21=base+'?lineup='+sample+'&opening=100&axis=regular'
def wall():return time.monotonic()
def number(txt):return float(re.search(r'[\d,]+(?:\.\d+)?',txt).group().replace(',',''))
def test(browser,name,w,theme,scale):
    output=args.out/name/(theme+'-'+str(scale))
    output.mkdir(parents=True,exist_ok=True)
    fmt=lambda label:str(output/f'{w}-{label}')
    touch=w<1000
    context=browser.new_context(viewport=dict(width=w,height=dims[w]),locale='zh-CN',has_touch=touch,is_mobile=w<540,color_scheme=theme)
    p=context.new_page()
    p.set_default_timeout(args.timeout)
    p.set_default_navigation_timeout(max(45000,args.timeout))
    errors=[];stats=[];warnings=[];network=[]
    def event(kind,**data):
        stats.append(dict(label=kind,**data))
    p.on('pageerror',lambda e:errors.append(str(e)[:340]))
    def log_browser(e):
        if e.type not in ('warning','error'):return
        warnings.append(e.text[:300])
        if e.type=='error':
            event('console error',message=e.text[:240],resource=e.location.get('url','')[:190])
    p.on('console',log_browser)
    def failed_request(req):
        reason=req.failure or 'unknown transport failure'
        # Navigation and cancelling a pending worker may abort an in-flight fetch.
        # Keep aborted requests in the step log, and fail on all other transport errors.
        aborted=any(x in reason.lower() for x in ('cancelled','canceled','aborted','interrupted by another navigation'))
        event('fetch cancelled' if aborted else 'transport error',reason=reason[:120],url=req.url[:190])
        if not aborted:network.append([reason[:120],req.url[:190]])
    p.on('requestfailed',failed_request)
    p.on('response',lambda r:network.append([r.status,r.url[:190]]) if r.status>=400 else None)
    p.add_init_script("localStorage.setItem('sp-lab-theme','"+theme+"')")
    if scale!=100:
        p.add_init_script("document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.fontSize='"+str(scale)+"%'})")
    def item(css):return p.locator(css).first
    def text(css):return item(css).inner_text().strip()
    def bp(label):return p.get_by_role('button',name=label,exact=True).first
    def click(ref):
        el=bp(ref)if isinstance(ref,str)else ref
        if touch:el.tap()
        else:el.click()
    def snap(label,after=0):
        if after:p.wait_for_timeout(after)
        b=p.evaluate("""() => ({width:document.documentElement.scrollWidth,body:document.body.scrollWidth,
        win:innerWidth,root:getComputedStyle(document.documentElement).fontSize,
        bad:[...document.querySelectorAll('img[src]')].filter(x=>x.offsetWidth&&x.complete&&!x.naturalWidth).map(x=>x.src.slice(-45)),
        overflow:[...document.querySelectorAll('button,select,.line b,.tip,.number')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+3)
           .map(x=>[x.className,x.textContent.slice(0,16),x.scrollWidth-x.clientWidth]).slice(0,7)})""")
        event(label,**b)
        p.screenshot(path=fmt(label)+'.png',timeout=36000)
        if max(b['width'],b['body'])>w+1 or b['bad']:errors.append([label,b])
    def show(url,css):
        start=wall()
        p.goto(url,wait_until='domcontentloaded')
        item(css).wait_for()
        event('navigate',page=url.split('?')[-1][:25],ms=round((wall()-start)*1000))
        p.wait_for_timeout(230)
    def check_hero():
        root=p.locator('.profiles .profile')
        chips=p.locator('.filters button')
        assert [x.split('\n')[0] for x in root.all_inner_texts()[:3]]==['全员 P0','灰姑娘 0+1','侦探 2+1'],root.all_inner_texts()[:3]
        assert all(a in b for a,b in zip(['灰姑娘','侦探','阿芙','咯噔队长'],chips.all_inner_texts()[:4])),chips.all_inner_texts()[:4]
        controls=[]
        for x in [root.nth(0),root.nth(1),chips.nth(0),chips.nth(1),item('.rank-row .open'),item('.rank-row .numbers strong')]:
            box=x.bounding_box()
            controls.append([round(box[k])for k in ('x','y','width','height')])
            if box['x']< -1 or box['x']+box['width']>w+1 or (scale==100 and box['y']+box['height']>dims[w]+1):
                errors.append(['hero-clipped',box,x.inner_text()])
        event('first screen',controls=controls,tally=text('.tally b'))
        if not args.partial:assert '3876' in text('.tally b').replace(',','')
    def home():
        show(base,'.rank-row')
        snap('home')
        check_hero()
        ctrl=item('.filters button')
        for label in ('必带','排除','不限'):
            click(ctrl);assert label in ctrl.get_attribute('aria-label')
            event(label,teams=text('.tally b'))
        p.get_by_label('锁定主控',exact=True).select_option('1501')
        click(p.locator('.profiles .profile').nth(2))
        click('解除冲突')
        assert p.get_by_label('锁定主控',exact=True).input_value()==''
        assert '侦探' in text('.rank-row .lead')
        event('profile',preset=text('.profiles .profile[aria-pressed=true]'),n=text('.tally b'))
        p.evaluate("scrollTo(0,0)");snap('profile')
        first=item('.rank-row')
        id0=first.get_attribute('data-version')
        score=int(first.get_attribute('data-stock'))/60
        click(item('.rank-row .open'))
        item('.team-desk .portraits').wait_for()
        assert abs(number(text('.scorebar strong'))-score)<.0051,(text('.scorebar strong'),score)
        assert id0 in p.url,p.url
        event('first result',key=id0,dps=score)
        click('配装')
        item('.joint').wait_for()
        assert '侦探' in text('.team-desk .who')
        p.go_back(wait_until='commit')
        if not item('.rank-row').is_visible():
            p.wait_for_timeout(330)
            if item('.team-desk').is_visible():click('返回上一页')
        item('.rank-row').wait_for()
        assert id0==item('.rank-row').get_attribute('data-version')
        p.reload(wait_until='domcontentloaded');item('.rank-row').wait_for()
        assert id0==item('.rank-row').get_attribute('data-version'),p.url
        event('back and refresh',url=p.url)
    def detail():
        show(d21,'.team-desk .portraits')
        item('.cue').wait_for()
        snap('team')
        def check_caption():
            layout = item('.scorebar').evaluate("""bar=>{
                const sizes = selector => {
                    const n = bar.querySelector(selector)
                    return !n || n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1
                }
                return {captionFits:sizes('.caption'),bonus:sizes('.delta'),points:sizes('strong')}
            }""")
            assert all(layout.values()),layout
            event('scorebar',**layout)
        check_caption()
        assert number(text('.scorebar strong'))==18367.68,text('.scorebar strong')
        assert '/ 54' in text('.cue small')
        assert p.locator('.portraits button').count()==4
        click('下一步')
        step=text('.cue small')
        assert '第 2 ' in step,step
        click('放大')
        zoom=item('.coach .tracks').evaluate('x=>x.style.width')
        event('seek',step=step,zoom=zoom)
        click('配装')
        item('.joint').wait_for()
        assert '建议一起换' in text('.joint .tip'),text('.joint')
        assert '奉承与真心' in text('.summary-gear .book') and '燃烧' in text('.summary-gear .book')
        assert number(text('.joint .total strong'))==19359.90
        p.evaluate('window.scrollTo(0,0)');snap('joint')
        click(item('.joint .choices button:last-child'))
        assert '少年的烦恼' in text('.joint .why'),text('.joint .why')
        event('support',explanation=text('.joint .why'))
        click(item('.joint .choices button'))
        click(p.locator('.joint summary').filter(has_text='同分替换').first)
        alts=p.locator('.joint .alternates button')
        click(alts.filter(has_text='等待，或仍有希望').first)
        click('试穿整套')
        assert '等待，或仍有希望' in text('.parts')
        assert number(text('.scorebar strong'))==19359.90
        check_caption()
        event('try',points=text('.scorebar strong'),pieces=text('.parts'))
        click('撤销')
        assert number(text('.scorebar strong'))==18367.68
        click('应用并看轴')
        assert number(text('.scorebar strong'))==19359.90
        assert text('.cue small')==step,(step,text('.cue small'))
        assert zoom==item('.coach .tracks').evaluate('x=>x.style.width')
        event('apply',points=text('.scorebar strong'),step=step)
        click('撤销')
        assert number(text('.scorebar strong'))==18367.68
        assert text('.cue small')==step
        click('配装');start=wall();click('换启示')
        item('.gear-choice').wait_for()
        timing=round((wall()-start)*1000)
        first=text('.gear-choice')
        event('swap',ms=timing,first=first[:155],summary=text('.window-gear')[:165])
        assert '魔犬的诅咒' in first,first[:170]
        q=p.get_by_label('检索换装',exact=True)
        q.fill('摩戈街惨案')
        assert '莫戈街惨案' in text('.gear-choice')
        q.fill('')
        p.evaluate('window.scrollTo(0,0)')
        snap('book',200)
        click('看轴')
        click('下次切人')
        assert text('.cue small')!=step
        click('下个大招')
        event('ultimate',step=text('.cue small'),title=text('.cue h2'))
        click('单段循环');click('播放');p.wait_for_timeout(250);click('暂停')
        assert p.get_by_role('button',name='播放',exact=True).first.is_visible()
        click('伤害')
        snap('damage')
        click('贡献')
        snap('credit')
        click('养成')
        item('.growth-tiers tr.current').wait_for()
        assert '当前' in text('.growth-tiers tr.current')
        snap('growth',220)
        click('下一级试算')
        item('.window-gear').wait_for()
        snap('next',200)
    def restored():
        ident='f0e159fc1edeabb72a56402661c1716af59056a760490208a2e7ea2c63df059e'
        url=base+'?lineup='+ident+'&opening=100&axis=regular&gear='
        show(url+'fixed','.team-desk .joint')
        assert number(text('.scorebar strong'))==round(846322/60,2)
        assert number(text('.joint .total strong'))==round(1025697/60,2)
        show(url+'paired','.team-desk .joint')
        assert number(text('.joint .total strong'))==round(1100492/60,2)
        click(p.locator('.joint summary').filter(has_text='联换与逐击依据').first)
        item('.joint .restore-check').wait_for()
        assert '这条重排轴的配装与同轴推荐不同' in text('.joint')
        assert '保留原动机' in text('.joint .tip') and '36.45' in text('.joint .tip')
        assert '原动机' not in text('.joint .restore-check')
        assert '原附记' in text('.joint .restore-check')
        item('.joint .restore-check').scroll_into_view_if_needed()
        snap('motive-recheck')
        click('应用并看轴')
        assert number(text('.scorebar strong'))==round(1100492/60,2)
        click('撤销')
        assert number(text('.scorebar strong'))==round(846322/60,2)
        p.reload(wait_until='domcontentloaded')
        item('.team-desk .portraits').wait_for()
        assert 'gear=paired' in p.url,p.url
        # Applying opens the axis tab. A reload restores that tab as well as the chosen comparison.
        if not item('.team-desk .joint').is_visible():click('配装')
        item('.team-desk .joint').wait_for()
        assert number(text('.joint .total strong'))==round(1100492/60,2)
        event('restored gear',fixed=1025697,initial=1098305,final=1100492)
    def native():
        # The original 19-character board and the native pool have different
        # legal rosters. A picked driver must not be lost to team deduplication.
        for actor,opening,method in [('1002',100,'fixed'),('1504',100 if args.partial else 0,'paired')]:
            show(base+f'?board=native&opening={opening}&driver={actor}&gear={method}&axis=all','.board .rank-row')
            lead='.team-picker [data-character="'+actor+'"]'
            assert item(lead).get_attribute('data-state')=='主控', text('.team-picker .strip')
            assert p.get_by_label('全配队配装口径',exact=True).input_value()==method
            assert p.get_by_label('计算档位',exact=True).input_value()=='native'
            for kind in ['stock','paired','fixed',method]:
                p.get_by_label('全配队配装口径',exact=True).select_option(kind)
                values=p.locator('.board .rank-row').evaluate_all('a=>a.map(v=>+v.dataset.damage)')
                assert values and values==sorted(values,reverse=True)
            row=item('.board .rank-row')
            rowid=row.get_attribute('data-version')
            score=int(row.get_attribute('data-damage'))/60
            stock=int(row.get_attribute('data-stock'))/60
            assert score>=stock and abs(number(text('.board .metrics b'))-score)<.0051
            snap('native-'+actor,150)
            click(row.locator('.actions .btn-primary'))
            item('.team-desk .joint').wait_for()
            assert 'board=native' in p.url and 'pick='+rowid in p.url and 'gear='+method in p.url
            assert abs(number(text('.scorebar strong'))-stock)<.0051
            assert abs(number(text('.joint .total strong'))-score)<.0051
            snap('native-gear-'+actor)
            p.reload(wait_until='domcontentloaded')
            item('.team-desk .joint').wait_for()
            assert abs(number(text('.joint .total strong'))-score)<.0051
            event('native result',actor=actor,opening=opening,method=method,stock=stock,recommend=score)
            if score>stock and bp('应用并看轴').count():
                click('应用并看轴')
                assert abs(number(text('.scorebar strong'))-score)<.0051
                click('撤销')
                assert abs(number(text('.scorebar strong'))-stock)<.0051
            click('队伍版本、分享与保存')
            click('返回榜单')
            item('.board .rank-row').wait_for()
            assert p.get_by_label('全配队配装口径',exact=True).input_value()==method
            assert item('.board .rank-row').get_attribute('data-version')==rowid
            click(p.locator('.team-picker .reset').first)
            assert item(lead).get_attribute('data-state')=='不限'
    def ranking():
        show(base,'.rank-row')
        click(p.locator('.profiles .profile').nth(2))
        assert '侦探' in text('.rank-row .lead')
        mode=p.get_by_label('配装口径',exact=True)
        for kind in ('fixed','paired'):
            mode.select_option(kind)
            for axis in ['regular','advanced','']:
                p.get_by_label('手法',exact=True).select_option(axis)
                scores=p.locator('.rank-row').evaluate_all('a=>a.map(v=>+v.dataset.damage)')
                assert scores and scores==sorted(scores,reverse=True)
            first=item('.rank-row')
            assert int(first.get_attribute('data-damage'))>=int(first.get_attribute('data-stock'))
            score=int(first.get_attribute('data-damage'))/60
            stock=int(first.get_attribute('data-stock'))/60
            note=text('.rank-row .aura-caution')
            snap('rank-'+kind)
            event('ranking',mode=kind,stock=stock,score=score,caution=note)
            click(item('.rank-row .open'))
            item('.team-desk .joint').wait_for()
            assert '&gear='+kind in p.url,p.url
            assert abs(number(text('.scorebar strong'))-stock)<.0051
            assert abs(number(text('.joint .total strong'))-score)<.0051
            assert '少年的烦恼' in text('.joint .why')
            snap('focus-'+kind)
            p.reload(wait_until='domcontentloaded')
            item('.team-desk .joint').wait_for()
            assert abs(number(text('.joint .total strong'))-score)<.0051
            click('应用并看轴')
            assert abs(number(text('.scorebar strong'))-score)<.0051
            click('撤销')
            assert abs(number(text('.scorebar strong'))-stock)<.0051
            click('队伍版本、分享与保存')
            click('返回榜单')
            item('.rank-row').wait_for()
            assert mode.input_value()==kind,(p.url,mode.input_value())
        mode.select_option('stock')
        click(p.locator('.profiles .profile').first)
        p.get_by_label('开局',exact=True).select_option('0')
        p.wait_for_url('**/*opening=0*')
        item('.rank-row').wait_for()
        event('empty energy',url=p.url,count=text('.tally b'))
        if not args.partial:assert '3876' in text('.tally b').replace(',','')
        snap('zero')
        p.reload(wait_until='domcontentloaded')
        item('.rank-row').wait_for()
        assert p.get_by_label('开局',exact=True).input_value()=='0'
        p.get_by_label('排序',exact=True).select_option(label='DPS ↑')
        scores=p.locator('.rank-row').evaluate_all('a=>a.map(v=>+v.dataset.damage)')
        assert len(scores)>1 and scores==sorted(scores)
        click(item('.rank-row .crew button'))
        item('.team-desk .joint').wait_for()
        assert text('.sections [aria-pressed=true]')=='配装'
        assert p.locator('.portraits [aria-pressed=true]').count()==1
        event('individual',focus=text('.team-desk .who'))
    def growth():
        show(d21,'.team-desk .portraits')
        click('养成')
        item('.growth-tiers tr.current').wait_for()
        menu=p.get_by_label('养成项目',exact=True)
        tracks=menu.locator('option').evaluate_all('opts=>opts.map(o=>o.value)')
        for key in ['potential','refine','basic','skill','ultimate','chain','study0','study1','study2','note0','note1','note2','note3']:
            assert key in tracks,key
        before=number(text('.scorebar strong'))
        for k in tracks:
            menu.select_option(k)
            current=text('.growth-tiers tr.current td:nth-child(2)')
            assert abs(number(current)-before)<.001,(k,current,before)
            event('growth tier',track=k,rows=p.locator('.growth-tiers tbody tr').count(),dps=current)
        menu.select_option('potential')
        click('看原轴')
        item('.tier-plan li').wait_for()
        click('关闭预览')
        def row(n):return p.locator('.growth-tiers tbody tr').nth(n)
        def check(n):
            click(row(n).get_by_role('button',name='只算这档',exact=True))
            row(n).get_by_role('button',name='看重排',exact=True).wait_for(timeout=95000)
        check(3);check(4)
        click(row(3).get_by_role('button',name='看重排',exact=True))
        item('.tier-plan li').wait_for()
        assert 'P3' in text('.tier-plan strong')
        snap('growth-replan')
        click('关闭预览')
        menu.select_option('refine')
        menu.select_option('potential')
        assert row(3).get_by_role('button',name='看重排',exact=True).is_visible()
        target=number(row(3).locator('td').nth(1).inner_text())
        click(row(3).get_by_role('button',name='应用原轴',exact=True))
        assert abs(number(text('.scorebar strong'))-target)<.001
        click('撤销')
        assert number(text('.scorebar strong'))==before
        event('growth undo',change=target-before,dps=before)
    def edit_share():
        # The isolated test recipient acts as a clipboard sink. No system clipboard access.
        p.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.__spCopy=s}}})")
        show(d21,'.team-desk .portraits')
        click('配装')
        item('.joint').wait_for()
        target=number(text('.joint .total strong'))
        click('应用并看轴')
        assert abs(number(text('.scorebar strong'))-target)<.001
        click('排轴编辑器')
        item('.hud-dps').wait_for()
        assert abs(number(text('.hud-dps'))-target)<.001
        step=p.locator('.team-desk button:visible').count()
        click('下一步')
        click('下次绝技')
        snap('editor',140)
        # Open a real slot action menu, keep the live plan untouched when the user dismisses it.
        p.locator('.cs-add-btn:visible').first.click()
        selector=item('.insert-popover .manual-switch-option')
        selector.wait_for()
        assert '只切人' in selector.inner_text()
        bounds=selector.bounding_box()
        assert bounds and bounds['x']>=-1 and bounds['x']+bounds['width']<=w+1 and bounds['height']>=44
        event('switch menu',text=selector.inner_text()[:110],locked=selector.is_disabled())
        p.locator('.insert-popover .ip-header button').click()
        assert abs(number(text('.hud-dps'))-target)<.001
        click('队伍版本、分享与保存')
        click('复制分享码')
        p.wait_for_function("()=>!!window.__spCopy")
        code=p.evaluate("()=>window.__spCopy")
        assert code.startswith('SP1-') and len(code)>120
        click('保存副本')
        p.get_by_text('副本已保存',exact=True).first.wait_for()
        click('返回榜单')
        item('.rank-row').wait_for()
        click('更多');click('我的方案')
        field=p.get_by_placeholder('粘贴 SP1 分享码')
        field.wait_for()
        saved=bp('打开副本').locator('..').inner_text()
        assert ('%.2f'%target) in saved.replace(',',''),saved[:110]
        field.fill(code)
        click('预览分享码')
        bp('在排轴中打开').wait_for()
        result=bp('在排轴中打开').locator('..').inner_text()
        assert ('%.2f'%target) in result.replace(',',''),result[:110]
        event('saved and shared',length=len(code),target=target,controls=step)
        field.fill('')
        p.reload(wait_until='domcontentloaded')
        if not bp('打开副本').is_visible():
            p.locator('.rank-row,button:has-text("打开副本")').first.wait_for()
            if item('.rank-row').is_visible():
                click('更多');click('我的方案')
        click('打开副本')
        item('.team-desk .scorebar strong').wait_for()
        assert abs(number(text('.scorebar strong'))-target)<.001
        event('stored reload',dps=text('.scorebar strong'))
    def advanced():
        show(d21,'.team-desk .portraits')
        click('配装')
        click('换启示')
        item('.gear-choice').wait_for()
        panel=item('.window-gear .explore')
        click(panel.locator('summary').first)
        panel.locator('select').first.select_option('archive')
        click(panel.get_by_text('深搜行装与启示',exact=False).first)
        click('开始联合优化')
        p.wait_for_function("() => /[1-9][0-9]+ 次/.test(document.querySelector('.explore [role=status]')?.innerText||'')",timeout=38000)
        event('pause',progress=text('.explore [role=status]'))
        click(panel.get_by_role('button',name='暂停',exact=True))
        click('继续未完成计算')
        panel.locator('.joint,[role=alert]').first.wait_for(timeout=240000)
        assert panel.locator('.joint').count()==1,panel.inner_text()[-170:]
        assert abs(number(text('.explore .joint .total strong'))-19359.90)<.005
        begin=wall();click('开始联合优化')
        panel.get_by_text('本机复用',exact=False).first.wait_for()
        event('reuse full joint',ms=round((wall()-begin)*1000))
        panel.locator('select').first.select_option('native')
        assert not panel.locator('.joint').count()
        click('开始联合优化')
        p.wait_for_function("() => /[1-9][0-9]+ 次/.test(document.querySelector('.explore [role=status]')?.innerText||'')",timeout=38000)
        start=wall();click(p.locator('.portraits button').nth(2))
        item('.team-desk .who').wait_for()
        assert '库拉蒂' in text('.team-desk .who')
        event('cancel by changing slot',ms=round((wall()-start)*1000))
        p.wait_for_timeout(500)
        assert not p.locator('.explore .joint:visible').count()
        click(p.locator('.portraits button').nth(1))
        click('配装')
        click('换动机')
        item('.gear-choice').wait_for()
        panel=item('.window-gear .explore')
        if not panel.locator('details[open]').count():click(panel.locator('summary').first)
        panel.locator('select').first.select_option('archive')
        click(panel.get_by_text('允许调整全队',exact=False).first)
        for v in panel.locator('.flags input').all():
            if v.locator('..').inner_text()=='全队催化剂':
                if v.is_checked():click(v)
            elif not v.is_checked():click(v)
        click('开始联合优化')
        panel.locator('.joint,[role=alert]').first.wait_for(timeout=210000)
        assert '加试全队催化剂' in panel.inner_text(),panel.inner_text()[-290:]
        assert not panel.locator('[role=alert]').count()
        target=number(text('.explore .joint .total strong'))
        event('catalysts',score=target)
        panel.locator('.joint').first.scroll_into_view_if_needed()
        snap('catalysts',150)
        if target>18367.68:
            click(panel.get_by_role('button',name='应用并看轴',exact=True))
            assert abs(number(text('.scorebar strong'))-target)<.001
            click('撤销')
            assert number(text('.scorebar strong'))==18367.68
        click('配装');click('换启示')
        item('.gear-choice').wait_for()
        p.get_by_label('装备范围',exact=True).select_option('owned')
        p.wait_for_timeout(700)
        event('inventory',msg=text('.window-gear')[:240])
        assert '仓库' in text('.window-gear')
        snap('owned')
    def matched():
        show(base,'.rank-row')
        truth={}
        time_reference={}
        root=args.out.parent
        if (root/'gear.path').exists():
            version=json.loads(Path((root/'gear.path').read_text().strip()).read_bytes())['version']
            reports=root/'reports'/version/('interim' if args.partial else 'paired')
            study_table=reports.parent/'evidence/after-cutoff/counts.json'
            if not args.partial and study_table.exists():
                time_reference={(str(r['开局']),r['档位'],r['阶段']):r for r in json.loads(study_table.read_bytes())}
            for opening,path in [('100','full'),('0','zero')]:
                f=reports/path/'summary.json'
                if not f.exists():
                    if not args.partial:raise ValueError(str(f))
                    continue
                for s in json.loads(f.read_bytes()):
                    if s['分组']=='全体':truth[opening,s['条件'],s['轴'],s['指标']]=s
        for opening in (['100'] if args.partial else ['100','0']):
            if opening=='0':
                p.get_by_label('开局',exact=True).select_option('0')
                p.wait_for_url('**/*opening=0*')
                item('.rank-row').wait_for()
            click('更多');click('灰姑娘与侦探 · 同队友对照')
            item('.match[open]').wait_for()
            dlg=item('.match[open]')
            control=lambda n:p.get_by_label(n,exact=True)
            for profile in (['P0','C01-D21']if args.partial else ['P0','C01-D21','C01-D01','archive-C01-D21']):
                control('对照档位').select_option(profile)
                for k,kind in [('best','两轴取高'),('regular','常规'),('advanced','进阶')]:
                    control('对照手法').select_option(k)
                    for stage,title in [('stock','原装定轴'),('fixed','联换定轴'),('paired','重排保优')]:
                        control('对照配装').select_option(stage)
                        s=truth.get((opening,profile,kind,title))
                        if s and not s['有效']:
                            assert not dlg.locator('.balance').count()
                            continue
                        c=int(text('.match .cw'));d=int(text('.match .dw'))
                        if s and (not args.partial or s['有效']==c+d+s['平']):
                            assert (c,d)==(s['灰胜'],s['侦胜']),(opening,profile,kind,title,c,d,s)
                            med=float(text('.match .gap').split(' ')[0].replace(',',''))
                            assert abs(med-s['灰减侦中位DPS'])<.0052,(s,med)
                        if k=='best' and stage=='paired':
                            assert c+d<=680 and '680 组' in text('.match .sides')
                            assert '仅保留最强一本' in text('.match .sensitivity')
                            event('paired',opening=opening,profile=profile,c=c,d=d)
                            if time_reference:
                                clock=time_reference[opening,profile,title]
                                click(dlg.get_by_role('button',name='查看侦探蓄力 E 计时对照'))
                                block=item('.match .clock-totals')
                                block.wait_for()
                                assert block.get_attribute('data-count')=='680'
                                assert list(map(int,re.findall(r'\d+',block.inner_text())))==[*map(int,clock['新计时灰侦平'].split('/')),clock['胜方变化']]
                                assert item('.match .clock-row').is_visible()
                                event('timing',opening=opening,profile=profile,changed=clock['胜方变化'])
                                if profile=='C01-D21':snap('clock-'+opening,90)
                                click(dlg.get_by_role('button',name='收起侦探蓄力 E 计时对照'))
                            if profile=='P0':
                                snap('matched-'+opening,120)
                                assert dlg.evaluate('x=>x.scrollWidth<=x.clientWidth+2')
            control('对照手法').select_option('best')
            control('对照档位').select_option('C01-D21')
            control('共同队友').select_option('1003')
            assert '120 组' in text('.match .sides')
            if time_reference:
                click(dlg.get_by_role('button',name='查看侦探蓄力 E 计时对照'))
                item('.clock-totals[data-count="120"]').wait_for()
                control('对照手法').select_option('regular')
                assert not dlg.locator('.clock-study').count()
                control('对照手法').select_option('best')
                item('.clock-totals[data-count="120"]').wait_for()
                click(dlg.get_by_role('button',name='收起侦探蓄力 E 计时对照'))
            control('胜负筛选').select_option('fragile')
            control('共同队友').select_option('')
            a=item('.match .scores a')
            assert 'gear=paired' in a.get_attribute('href')
            assert '法索' in control('共同队友').inner_text()
            p.wait_for_function("""() => {
                const expected=new URL(document.querySelector('.compare-actions a').href).searchParams
                const actual=new URL(location.href).searchParams
                return [...expected].every(([k,v])=>actual.get(k)===v)
            }""",timeout=5500)
            event('sensitive',opening=opening,count=text('.match .list-tools span'))
            click(dlg.get_by_role('button',name='关闭'))
            assert not dlg.is_visible()
    def support():
        show(d21,'.team-desk .portraits')
        click('辅助榜')
        basis=p.get_by_label('辅助榜配装',exact=True)
        basis.wait_for()
        assert '已验证 816 / 816' in text('.decision'),text('.decision')[:250]
        for mode in ['stock','fixed','paired']:
            basis.select_option(mode)
            click('代表队 A')
            item('.decision-card .personal').wait_for()
            assert '本人' in text('.decision-card .personal')
            event('support',mode=mode,sample=text('.decision-card .strip strong'),self=text('.decision-card .personal')[:54])
        click('查看贡献')
        effect=p.locator('.decision-card details').filter(has_text='合并关闭').last
        click(effect.locator('summary').first)
        click(effect.get_by_role('button',name='同预算重排对照'))
        p.wait_for_function("()=>document.querySelector('.decision-card').innerText.includes('重排净差')",timeout=81000)
        event('support replan',out=effect.inner_text()[-85:])
        p.evaluate("window.scrollTo(0,0)");snap('support',200)
        s=p.get_by_text('我的队第四人换谁',exact=True).first
        if not p.get_by_label('替换位置',exact=True).is_visible():click(s)
        p.get_by_label('替换位置',exact=True).select_option('0')
        p.get_by_label('替补',exact=True).select_option('1003')
        click('锁定其余三人重搜')
        bp('应用副本').wait_for(timeout=75000)
        event('swap ally',value=bp('应用副本').locator('..').inner_text()[:151])
        click(p.get_by_text('双方全队快速重配',exact=True).first)
        click('双方重配并重搜')
        click('停止替补试算')
        click('双方重配并重搜')
        p.locator('.decision [role=alert],.decision button:has-text("应用副本")').first.wait_for(timeout=200000)
        assert not p.locator('.decision [role=alert]').count(),text('.decision [role=alert]')
        event('tuned ally',value=bp('应用副本').locator('..').inner_text()[:151])
        click('应用副本')
        click('撤销替换')
        assert not p.locator('.decision [role=alert]').count()
        snap('support-swap')
    def shelf():
        show(base,'.rank-row')
        click('更多')
        click('历史对照')
        click('查看原档')
        first=item('.shelf .record li')
        first.wait_for()
        assert 'ms' in first.inner_text()
        event('history first step',value=first.inner_text()[:100])
        snap('history',200)
        click('全部档案')
        item('.shelf article .score').wait_for()
        current=number(text('.shelf article .score'))
        click('配装与差异')
        bp('收起').wait_for()
        click(item('.shelf article .primary'))
        item('.team-desk .portraits').wait_for()
        assert abs(number(text('.scorebar strong'))-current)<.001,(current,text('.scorebar strong'))
        event('public sample',score=current)
        snap('archive-plan')
    def cinderella():
        checks=[]
        for i in [0,1]:
            show(base,'.rank-row')
            if i:
                click(p.locator('.profiles .profile').nth(i))
            else:
                p.get_by_label('锁定主控',exact=True).select_option('1501')
            p.locator('.rank-row .lead').first.filter(has_text='灰姑娘').wait_for()
            assert '灰姑娘' in text('.rank-row .lead')
            row=item('.rank-row')
            key=row.get_attribute('data-version')
            points=int(row.get_attribute('data-stock'))/60
            click(item('.rank-row .open'))
            item('.team-desk .portraits').wait_for()
            click('配装')
            item('.summary-gear .weapon').wait_for()
            assert '灰姑娘'in text('.team-desk .who') and abs(number(text('.scorebar strong'))-points)<.0051
            equip=text('.summary-gear .weapon .title')
            assert '共感 R1'in equip and (('5★'in equip)==bool(i)),equip
            click(item('.joint .choices button:last-child'))
            insight=text('.joint .why')
            checks.append([key,equip,insight])
            event('C01' if i else 'C-P0',points=points,weapon=equip,why=insight[:330])
            click(item('.summary-gear .weapon .image'))
            assert item('.summary-gear .weapon details').get_attribute('open')is not None
            item('.joint').scroll_into_view_if_needed()
            snap('grey-C01'if i else'grey-P0',170)
            level=re.search(r'Lv\.\s*(\d+)',text('.summary-gear .book .title'))[1]
            click('换启示')
            item('.gear-choice').wait_for()
            search=p.get_by_label('检索换装',exact=True)
            search.fill('奉承与珍惜')
            item('.held-match,.gear-choice').wait_for(timeout=5500)
            assert '奉承与真心'in text('.held-match,.gear-choice')
            search.fill('')
            control=p.get_by_label('只比同等级',exact=True).first
            control.check()
            assert control.is_checked()
            titles=p.locator('.window-gear .gear-choice').all_inner_texts()
            assert len(titles)>0
            levels={lv for line in titles for lv in re.findall(r'Lv\.\s*(\d+)',line)}
            assert levels=={level},(levels,level,titles)
            event('same level',n=len(titles),levels=list(levels))
            control.uncheck()
            click('动机')
            p.get_by_label('动机上限',exact=True).select_option('4')
            item('.gear-choice').wait_for()
            click('看轴')
            click('换装')
            assert p.get_by_label('动机上限',exact=True).input_value()=='4'
            click('配装与手法一起优化')
            item('.window-gear .pending').wait_for()
            click('取消计算')
            item('.window-gear .pending').wait_for(state='hidden')
            assert abs(number(text('.scorebar strong'))-points)<.0051
            assert not item('.window-gear .problem').is_visible()
            click('附记')
            item('.gear-choice').wait_for()
            snap('notes-'+str(i),100)
        assert all(left!=right for left,right in zip(*checks)),checks
    def link_pair():
        scenario='P0' if args.partial else 'C01-D21'
        show(base+'?compare='+scenario+'&opening=100&stage=fixed&route=regular&partner=1003&result=d','.match[open] .sides')
        dialog=item('.match[open]')
        def check_state(energy):
            for name,value in [('对照档位',scenario),('对照配装','fixed'),('对照手法','regular'),('共同队友','1003'),('胜负筛选','d')]:
                assert p.get_by_label(name,exact=True).input_value()==value,(name,value)
            assert dialog.get_by_role('button',name='满能' if energy==100 else '零能',exact=True).get_attribute('aria-pressed')=='true'
            assert '120 组' in text('.match .sides')
            assert 'opening='+str(energy) in dialog.locator('.compare-actions a').get_attribute('href')
            assert not dialog.locator('[role=alert]').count()
        check_state(100)
        snap('linked-comparison')
        click(dialog.get_by_role('button',name='零能',exact=True))
        p.wait_for_selector('.match[open] .energy button:last-child[aria-pressed=true]')
        check_state(0)
        now=text('.match .sides')
        p.reload(wait_until='domcontentloaded')
        item('.match[open] .sides').wait_for()
        check_state(0)
        assert now==text('.match .sides')
        click(dialog.get_by_role('button',name='关闭',exact=True))
        p.wait_for_function("!location.search.includes('compare=')")
        assert p.get_by_label('开局',exact=True).input_value()=='0'
        event('portable comparison',selected=now)
    def large_rank():
        show(base+'?page=100','.rank-row')
        assert text('.rank-row .number')=='1189',text('.rank-row .number')
        snap('four-digits')
        bounds=p.locator('.rank-row').first.evaluate("""node=>{
            const box=(s)=>node.querySelector(s).getBoundingClientRect()
            const num=node.querySelector('.numbers strong')
            const r=document.createRange(); r.selectNode(num.firstChild)
            const value=r.getBoundingClientRect()
            return {rankRight:box('.number').right,dpsLeft:value.left,dpsRight:value.right,
                    actionLeft:box('.actions').left,actionTop:box('.actions').top,dpsBottom:value.bottom,
                    rankOverflow:node.querySelector('.number').scrollWidth-node.querySelector('.number').clientWidth,
                    w:node.getBoundingClientRect().width}
        }""")
        event('four digit bounds',**bounds)
        assert bounds['rankOverflow']<=1 and bounds['rankRight'] < bounds['dpsLeft'],bounds
        assert bounds['dpsRight'] < bounds['actionLeft'] or bounds['dpsBottom'] <= bounds['actionTop'],bounds
        ctrl=p.get_by_label('锁定主控',exact=True)
        ctrl.select_option('1501')
        assert '灰姑娘' in text('.rank-row .lead')
        assert text('.rank-row .number')=='1'
        if touch and w<=720:
            assert '灰姑娘' in text('.driver-picker span')
        snap('locked-driver')
    flows={'restored':restored,'native':native,'link_pair':link_pair,'large_rank':large_rank,'cinderella':cinderella,'support':support,'shelf':shelf,'matched':matched,'home':home,'detail':detail,'ranking':ranking,'growth':growth,'share':edit_share,'advanced':advanced}
    for f in args.flows.split(','):
        try:flows[f]()
        except Exception as ex:
            err=traceback.format_exc()[-990:]
            errors.append([f,err])
            print('FAIL',name,w,f,err[-315:],flush=True)
            try:p.screenshot(path=fmt(f+'-failure')+'.png',timeout=6000)
            except Exception:pass
    for warning in warnings:
        if 'SecurityError:' in warning or 'replaceState() more than' in warning or 'Content Security Policy' in warning:
            errors.append(['browser',warning])
    record=dict(browser=name,viewport=[w,dims[w]],scale=scale,theme=theme,steps=stats,failed=errors,requests=network,warnings=warnings)
    Path(fmt('steps')+'.json').write_text(json.dumps(record,ensure_ascii=False,indent=1),'utf8')
    print(name,w,scale,theme,'errors',len(errors),'http',len(network),'warnings',len(warnings),flush=True)
    context.close()
    return not (errors or network)
success=True
with sync_playwright() as pw:
    for engine in args.engines.split(','):
        browser=getattr(pw,engine).launch(headless=True,**(dict(channel='msedge')if engine=='chromium'and os.name=='nt'else{}))
        for size in args.screens.split(','):
            w=int(size)
            options={'both':['dark','light'],'mixed':['dark'if list(dims).index(w)%2==0 else 'light']}
            for theme in options.get(args.scheme,[args.scheme]):success=test(browser,engine,w,theme,args.scale) and success
        browser.close()
sys.exit(int(not success))
