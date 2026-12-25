"""End-to-end check for an isolated local release. Python Playwright plus Edge."""
from pathlib import Path
import sys, json, re
from playwright.sync_api import sync_playwright, expect

url,folder=sys.argv[1:3]
assert re.match(r'^http://(127\.0\.0\.1|localhost):\d+/$',url)
root=Path(folder)
root.mkdir(exist_ok=True,parents=True)
expect.set_options(timeout=45000)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='msedge',headless=True)
    for w in (1440,390):
        ctx=browser.new_context(viewport=dict(width=w,height=860),is_mobile=w<500,has_touch=w<500,locale='zh-CN')
        p=ctx.new_page()
        errors=[]
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.set_default_timeout(45000)
        def click(name):
            p.get_by_role('button',name=name,exact=True).first.click()
        def shot(name):
            p.wait_for_timeout(220)
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            p.screenshot(path=str(root/f'{w}-{name}.png'),animations='disabled')
        def icon(name):
            btn=p.locator('.filters button').filter(has_text=name).first
            btn.tap() if w<500 else btn.click()
        try:
            p.goto(url,wait_until='domcontentloaded')
            rows=p.locator('.rank-row')
            expect(rows.first).to_be_visible()
            all_ids=rows.evaluate_all('rs=>rs.map(r=>r.dataset.team)')
            assert rows.first.bounding_box()['y']+rows.first.bounding_box()['height']<860
            assert len(set(all_ids))==12
            expect(p.get_by_label('手法',exact=True)).to_have_value('')
            initial=rows.first.get_attribute('data-team')
            shot('new')
            icon('侦探')
            icon('灰姑娘')
            icon('灰姑娘')
            ids=rows.evaluate_all('rs=>rs.map(r=>r.dataset.team)')
            assert all('1001' in t.split('-') and '1501' not in t.split('-') for t in ids)
            third=rows.nth(2)
            third.evaluate("e=>e.scrollIntoView({block:'center'})")
            shot('filtered')
            pos=third.bounding_box()['y']
            dps=int(third.get_attribute('data-damage'))/60
            third.locator('.open').click()
            p.locator('.side-content').first.wait_for()
            head=p.locator('.head strong').first
            expect(head).to_be_visible()
            expect(rows.first).not_to_be_visible()
            expect(head).to_be_in_viewport()
            assert p.evaluate('window.scrollY') < 3
            score=head.inner_text()
            assert abs(float(score.split()[0].replace(',',''))-dps)<.02
            p.locator('.char-status-cell').nth(1).click()
            shot('focused')
            click('看换装')
            choices=p.locator('.gear-choice')
            choices.first.wait_for()
            for i in range(min(10,choices.count())):
                choices.nth(i).click()
                apply=p.locator('.side-content button').filter(has_text='应用').first
                if apply.is_visible() and apply.is_enabled():break
            apply.click()
            p.get_by_text('撤销替换',exact=True).first.wait_for()
            shot('applied')
            changed=head.inner_text()
            click('撤销替换')
            expect(head).to_have_text(score)
            click('‹ 返回榜单')
            expect(third).to_be_visible()
            shot('returned')
            assert third.get_attribute('data-team')==ids[2]
            assert abs(third.bounding_box()['y']-pos)<6
            expect(p.locator('.filters .must')).to_have_count(1)
            expect(p.locator('.filters .omit')).to_have_count(1)
            third.locator('.open').click()
            expect(head).to_be_visible()
            p.reload()
            expect(head).to_have_text(score)
            p.go_back()
            expect(third).to_be_visible()
            assert third.get_attribute('data-team')==ids[2]
            click('清空角色')
            assert rows.first.get_attribute('data-team')==initial
            p.get_by_label('锁定主控').select_option('1501')
            icon('灰姑娘')
            icon('灰姑娘')
            expect(p.locator('.rank-home')).to_contain_text('暂无该条件下已验证')
            click('重置全榜')
            assert rows.first.get_attribute('data-team')==initial
            for tab in ['预设配队','历史与研究']:
                p.locator('.rank-home .more summary').click()
                click(tab)
                expect(p.locator('.shelf')).to_be_visible()
                p.locator('.shelf').get_by_role('button',name='配队排行榜',exact=True).first.click()
                expect(rows.first).to_be_visible()
                if p.locator('.more[open]').count():p.locator('.more summary').first.click()
            assert not errors,errors
            print('OK',w,ids[2],score,changed,'undo',head.count(),flush=True)
        except Exception:
            p.screenshot(path=str(root/f'failure-{w}.png'))
            print('error',errors,p.locator('body').inner_text()[:230],flush=True)
            raise
        finally:
            ctx.close()
    ctx=browser.new_context()
    p=ctx.new_page()
    p.route('**/presets/home.json',lambda r:r.abort())
    p.goto(url)
    expect(p.get_by_text('重新加载',exact=True)).to_be_visible()
    expect(p.locator('.rank-row')).to_have_count(0)
    p.unroute('**/presets/home.json')
    p.get_by_text('重新加载',exact=True).click()
    expect(p.locator('.rank-row').first).to_be_visible()
    print('missing index recovered')
    browser.close()
