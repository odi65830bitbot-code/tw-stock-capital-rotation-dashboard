"""Run with python tests/verify_home.py against npm run dev. All API calls are isolated."""
import os
from playwright.sync_api import sync_playwright
import json
from pathlib import Path
from urllib.parse import urlparse

data=Path('public/data')
gold=json.loads((data/'golden_exit_latest.json').read_text())
alpha=json.loads((data/'stock_alpha_v4_latest.json').read_text())
day=gold['data_timestamp']
payloads={'golden_exit_latest.json':gold,'stock_alpha_v4_latest.json':alpha}
def route(r):
    u=urlparse(r.request.url)
    if u.port==3000:
        return r.fulfill(json=[{'id':'1218'},{'id':'0050'}] if u.path=='/api/portfolio' else {},headers={'Access-Control-Allow-Origin':'*'})
    if u.path.startswith('/data/'):
        return r.fulfill(json=payloads.get(u.path.split('/')[-1],{}))
    if u.hostname!='127.0.0.1': return r.abort()
    r.continue_()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    p=b.new_page()
    p.route('**/*',route)
    p.on("pageerror",lambda e:print(e))
    p.goto('http://127.0.0.1:5173')
    p.wait_for_selector('.iv-list article',timeout=10000)
    p.wait_for_timeout(350)
    print(p.locator('.investor').inner_text()[:350])
    for w in (390,768,1024,1440):
        p.set_viewport_size({'width':w,'height':900})
        p.wait_for_timeout(120)
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), w
    assert not p.locator('.alpha-nav').get_by_text('資金圖表').count()
    if day=='2026-07-01':
        assert '208' in p.locator('.iv-tabs').inner_text()
        assert '1218' in p.locator('article').first.inner_text()
        p.get_by_role('button',name='我的持股',exact=False).last.click()
        assert p.locator('.iv-list article').count()==2
    def row(i,c):
        return dict(stock_id=str(1000+i),stock_name='測試',close=c,swing_defense=9,chandelier_exit_short=11)
    payloads['golden_exit_latest.json']=dict(status='ok',data_timestamp='2026-07-01',records=[row(i,c) for i,c in enumerate([11,9,9,11,12])])
    ctx=dict(status='ok',version='golden-context-v1',data_timestamp='2026-07-01',previous_date='2026-06-30',
             previous=[row(i,c) for i,c in enumerate([10,10,11,9,11])],
             records=[dict(stock_id='1000',foreign_net_shares=2,trustee_net_shares=1,dealer_net_shares=-1)])
    payloads['investor_signals_latest.json']=ctx
    p.reload()
    p.wait_for_selector('.iv-list article')
    p.wait_for_timeout(300)
    print(p.locator('.iv-tabs').inner_text())
    for i,label in enumerate(['首買','首賣','首買轉首賣','首賣轉首買','強勢突破']):
        assert p.locator('.iv-list article').filter(has_text=str(1000+i)).locator('strong').inner_text()==label
    assert p.locator('.iv-list b').count()==1
    p.get_by_role('searchbox').fill('1002')
    assert p.locator('.iv-list article').count()==1
    print('OK')
    b.close()
