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
    for mode in ['Grid','Table']:
        pg.click(f'text={mode}'); pg.wait_for_timeout(300)
        pg.evaluate("document.querySelector('.layout .main').scrollTop=1500"); pg.wait_for_timeout(200)
        s0=st()
        sel='.gcard' if mode=='Grid' else 'tr.row'
        # click an ad currently visible
        pg.evaluate("""sel=>{const m=document.querySelector('.layout .main').getBoundingClientRect();
          const el=[...document.querySelectorAll(sel)].find(e=>{const r=e.getBoundingClientRect();return r.top>m.top+100&&r.bottom<m.bottom});el.click()}""",sel)
        pg.wait_for_timeout(500); s1=st()
        pg.evaluate("""sel=>{const m=document.querySelector('.layout .main').getBoundingClientRect();
          const el=[...document.querySelectorAll(sel)].filter(e=>{const r=e.getBoundingClientRect();return r.top>m.top+100&&r.bottom<m.bottom})[1];el.click()}""",sel)
        pg.wait_for_timeout(500); s2=st()
        pg.click('#close'); pg.wait_for_timeout(500); s3=st()
        print(mode,'before',s0,'open',s1,'switch',s2,'close',s3)
    # filter change should reset to top
    pg.evaluate("document.querySelector('.layout .main').scrollTop=1500")
    pg.select_option('#ftype','brand'); pg.wait_for_timeout(400); print('after filter change',st())
    b.close()
