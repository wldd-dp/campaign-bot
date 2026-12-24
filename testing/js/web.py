import json,glob,shutil
from playwright.sync_api import sync_playwright
shutil.copy('rahul.json','/tmp/Rahul DP Campaign - 2026-12-24 (2).json'); open('/tmp/other.json','w').write('{"a":1}')
posts=[]
H={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
def route(r):
    u=r.request.url
    if r.request.method=='OPTIONS': return r.fulfill(status=204,headers=H)
    if u.endswith('d3.min.js'): return r.fulfill(path='/tmp/d3/package/dist/d3.min.js')
    if 'workers.dev/control' in u:
        b=r.request.post_data
        if b: posts.append(b[:200]); k=json.loads(b)['kind']; return r.fulfill(headers=H,json={'ok':True,'uploadUrl':'https://up.test/x','group':'Rahul DP Campaign','newFolder':False,'hid':'h1','hids':['h1']})
        return r.fulfill(headers=H,json={'ok':True,'groups':[],'history':[],'jobs':[],'pages':[]})
    if u.startswith('https://up.test'): posts.append('PUT '+str(len(r.request.post_data_buffer or b''))+' '+str(r.request.headers.get('content-type'))); return r.fulfill(status=200,headers=H,json={'id':'f'})
    if u.startswith('file:') : return r.continue_()
    return r.abort()
with sync_playwright() as p:
    ex=sorted(glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))
    b=p.chromium.launch(executable_path=ex[-1] if ex else '/usr/bin/google-chrome',args=['--no-sandbox']); pg=b.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:150])); pg.route('**/*',route)
    pg.goto('file:///home/claude/dp-meme/campaigns-site/index.html'); pg.wait_for_timeout(1500); pg.evaluate("document.getElementById('bf-refresh').click()"); pg.wait_for_timeout(600)
    pg.set_input_files('#wa-file','/tmp/other.json'); pg.wait_for_timeout(300); print('other:',pg.inner_text('#wa-up-msg') or pg.evaluate("document.getElementById('wa-up-msg').textContent"))
    pg.set_input_files('#wa-file','/tmp/Rahul DP Campaign - 2026-12-24 (2).json'); pg.wait_for_timeout(500)
    print('group:',pg.evaluate("document.getElementById('wa-group').value")); print('months:',pg.evaluate("document.getElementById('wa-months').textContent"),'| msg:',pg.evaluate("document.getElementById('wa-up-msg').textContent"))
    pg.evaluate("document.querySelectorAll('#wa-mon-box input').forEach(i=>{i.checked=true})"); pg.evaluate("document.getElementById('wa-up-go').click()"); pg.wait_for_timeout(2500)
    print('msg:',pg.evaluate("document.getElementById('wa-up-msg').textContent")); print('\n'.join(posts)); print('errors',errs[:5]); b.close()
