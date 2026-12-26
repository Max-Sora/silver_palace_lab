"""Print and visually inspect the joint-overview partner sheet. Requires Playwright, PyMuPDF, Poppler."""
from pathlib import Path
import json, os, sys, subprocess
from playwright.sync_api import sync_playwright
import pymupdf

root=Path(sys.argv[1]).resolve()
draft='--draft' in sys.argv
m=json.loads(Path((root/'gear.path').read_text().strip()).read_bytes())
src=root/'reports'/m['version']/('draft'if draft else'overview')
meta=json.loads((src/'summary.json').read_bytes())
assert draft==meta['draft']
if not draft:
    assert len(meta['comparison'])==8 and meta['scenarios']==157488 and meta['coverage']==138
out=src if draft else root/'output/pdf'
out.mkdir(exist_ok=True,parents=True)
art=root/'tmp/pdfs'
art.mkdir(exist_ok=True,parents=True)
pdf=out/'SP-V6-680.pdf'
with sync_playwright()as pw:
    b=pw.chromium.launch(headless=True,**(dict(channel='msedge')if os.name=='nt'else{}))
    page=b.new_page(viewport=dict(width=704,height=1030))
    page.goto((src/'合作方一页摘要.html').as_uri())
    page.emulate_media(media='print')
    page.evaluate('document.fonts.ready')
    assert page.locator('tbody tr').count()==len(meta['comparison'])
    assert page.locator('main table').evaluate('t=>t.offsetWidth<=t.parentElement.offsetWidth')
    print('content height',page.locator('main').bounding_box()['height'])
    page.pdf(path=str(pdf),print_background=True,prefer_css_page_size=True,tagged=True)
    b.close()
with pymupdf.open(pdf)as doc:
    print('pages',doc.page_count,'fonts',len(doc[0].get_fonts()))
    assert doc.page_count==1
    text=doc[0].get_text()
    assert '白银之城' in text and '侦探' in text and meta['rules'][:12] in text
    assert any(a.get('uri','').startswith('https://sp.soramax.xyz/?compare=') for a in doc[0].get_links())
    assert 'file:///'not in text
subprocess.run(['pdftoppm','-r','96','-singlefile','-png',str(pdf),str(art/'overview')],check=True)
print(pdf)
