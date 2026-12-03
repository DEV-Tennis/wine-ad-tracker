import http.server, threading, functools, sys
from playwright.sync_api import sync_playwright
H=functools.partial(http.server.SimpleHTTPRequestHandler, directory='/mnt/project-files/ad-tracker-app/app')
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),H); threading.Thread(target=srv.serve_forever,daemon=True).start()
stub=open('supabase-stub.js').read()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    pg=b.new_page(viewport={'width':1600,'height':900})
    pg.on('pageerror',lambda e:print('PAGEERROR',e))
    pg.route('**/cdn.jsdelivr.net/**',lambda r:r.fulfill(body=stub,content_type='application/javascript'))
    pg.goto('http://127.0.0.1:8765/'); pg.wait_for_selector('.layout')
    st=lambda:pg.evaluate("document.querySelector('.layout .main').scrollTop")
    from axe_playwright_python.sync_playwright import Axe
    axe=Axe(); pg.set_viewport_size({'width':1500,'height':850}); pg.wait_for_timeout(600)
    def run(label):
        r=axe.run(pg,options={'runOnly':{'type':'tag','values':['wcag2a','wcag2aa','wcag21aa','wcag22aa','best-practice']}})
        v=r.response['violations']; print(label,len(v),'violations')
        for x in v: print('  ',x['id'],x['impact'],len(x['nodes']),x['help'][:70], '|', x['nodes'][0]['target'])
    run('light table')
    pg.click('#mg'); pg.wait_for_timeout(300); pg.click('.gcard >> nth=2'); pg.wait_for_timeout(500); run('light grid+panel')
    pg.click('#tt'); pg.wait_for_timeout(400); run('dark grid+panel')
    pg.click('#av'); pg.wait_for_timeout(300); run('dark menu')
    b.close()
