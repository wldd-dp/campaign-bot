import json,glob,csv,io,urllib.parse as U
from playwright.sync_api import sync_playwright
D='/tmp/claude-tool-results/8653585a-dec0-592c-9c71-6ed41e9238df/mcp-Google_Sheets-get_values-'
def rows(f): t=open(D+f+'.txt').read(); return json.loads(t[t.index('{'):])['values']
T={'Requests':rows('qxqxhmnoxkmj-67fbe7ba'),'Daily posts':rows('rwrsxbircsau-ac1b7bd0')}
H={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
def go(q):
    seen=[]
    def route(r):
        u=r.request.url
        if u.endswith('d3.min.js'): return r.fulfill(path='/tmp/d3/package/dist/d3.min.js')
        if 'docs.google.com' in u: seen.append('REAL SHEET'); return r.abort()
        if '/control' in u:
            s=U.parse_qs(U.urlparse(u).query).get('sheet')
            if s: seen.append('test:'+s[0]); b=io.StringIO(); w=csv.writer(b); m=T.get(s[0],[['a']]); [w.writerow(x+['']*(19-len(x) if s[0]=='Requests' else 0)) for x in m]; return r.fulfill(headers=H,json={'ok':True,'csv':b.getvalue()})
            return r.fulfill(headers=H,json={'ok':True,'groups':[],'pages':[],'months':[],'jobs':[]})
        if u.startswith('file:'): return r.continue_()
        return r.abort()
    pg=ctx.new_page(); pg.route('**/*',route); pg.goto('file:///home/claude/dp-meme/campaigns-site/index.html'+q); pg.wait_for_timeout(2500)
    t=pg.inner_text('body'); print(q or '(normal)','| title:',pg.title(),'| badge:','Test data' in t,'|',sorted(set(seen)),'| tables rows',pg.evaluate("document.querySelectorAll('tbody tr').length")); pg.screenshot(path='/tmp/site%s.png'%('T' if q else 'N')); return pg
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=sorted(glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))[-1],args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':1280,'height':800}); go(''); go('?test=1'); b.close()
