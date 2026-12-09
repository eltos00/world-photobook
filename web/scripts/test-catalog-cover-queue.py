"""Five browser checks. The Commons requests and photo bytes come from the public provider."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlparse
import base64
import json
import os
from playwright.sync_api import expect, sync_playwright

BASE=os.environ.get('WP_TEST_ORIGIN','http://127.0.0.1:5290/').rstrip('/')+'/'
TW=['林志玲','蔡依林','楊丞琳','許瑋甯']
JP='小池榮子'
PEOPLE=[*TW,JP]
DATA=Path(__file__).resolve().parents[1]/'public/data/persons'
people={person['name']:person for filename in ['taiwan.json','japan.json'] for person in json.loads((DATA/filename).read_text()) if person['name'] in PEOPLE}
requests=[]
held=[]
pause_next=False

def launch(chromium,profile):
    ctx=chromium.launch_persistent_context(profile,executable_path=os.environ.get('WP_TEST_CHROMIUM','/usr/bin/chromium'),
        args=['--no-sandbox'],viewport={'width':412,'height':840},is_mobile=True,has_touch=True,ignore_https_errors=True,service_workers='block')
    previous=list(ctx.pages)
    page=ctx.new_page()
    for old in previous:
        old.close()
    page.on('dialog',lambda dialog:dialog.accept())
    ctx.add_init_script("localStorage.setItem('wp-install-done','1')")
    def commons(route):
        query=parse_qs(urlparse(route.request.url).query).get('gsrsearch',[''])[0]
        if not query:
            return route.continue_()
        requests.append(query)
        if pause_next and not held:
            held.append(route)
        else:
            route.continue_()
    page.route('https://commons.wikimedia.org/w/api.php?**',commons)
    def wiki(route):
        if pause_next and not held:
            held.append(route)
        else:
            route.continue_()
    page.route('https://*.wikipedia.org/w/api.php?**',wiki)
    return ctx,page

def catalog(page):
    page.goto(BASE+'#/people')
    expect(page.get_by_role('heading',name='人物圖鑑',exact=True)).to_be_visible()

def search(page,name):
    page.get_by_label('搜尋姓名或別名').fill(name)

def card(page,name):
    return page.locator('.person-card').filter(has_text=name)

def right_menu(page,name):
    search(page,name)
    cover=card(page,name).locator('.cover')
    expect(cover).to_be_visible()
    cover.click(button='right')
    return page.get_by_role('dialog')

def cover_summary(page):
    return page.locator('.progress-panel summary').first

def wait_done(page):
    expect(cover_summary(page)).to_contain_text('100%',timeout=90_000)

def update_menu(page):
    page.get_by_role('button',name='批次更新人物封面',exact=True).click()
    panel=page.get_by_role('dialog')
    panel.get_by_text('進階設定',exact=True).click()
    panel.get_by_label('封面搜尋來源').select_option('commons')
    return panel

def db_query(page, body):
    return page.evaluate("""source => new Promise((resolve,reject)=>{
      const request=indexedDB.open('wp-people-catalog-guest');
      request.onerror=reject;
      request.onsuccess=()=>{const db=request.result;
        Promise.resolve(Function('db','return (async()=>{'+source+'})()')(db)).then(resolve,reject).finally(()=>db.close())
      }
    })""",body)

def snapshot(page):
    return db_query(page,"""const tables=['person_photos','photo_favorites','favorite_albums','collection_runs'];
      const tx=db.transaction(tables);
      return Promise.all(tables.map(name=>new Promise(resolve=>{const r=tx.objectStore(name).count();r.onsuccess=()=>resolve(r.result)})));""")

def read_queue(page):
    return db_query(page,"""return new Promise(resolve=>{const r=db.transaction('cover_queues').objectStore('cover_queues').get('active');r.onsuccess=()=>resolve(r.result)});""")

with sync_playwright() as p, TemporaryDirectory() as profile:
    ctx,page=launch(p.chromium,profile)
    catalog(page)
    expect(page.get_by_text('共 553 名',exact=True)).to_be_visible()
    baseline=snapshot(page)
    search(page,TW[3])
    cover=card(page,TW[3]).locator('.cover')
    expect(cover).to_be_visible()
    box=cover.bounding_box()
    x,y=box['x']+box['width']/2,box['y']+box['height']/2
    client=ctx.new_cdp_session(page)
    client.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    page.wait_for_timeout(510)
    client.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    expect(page.get_by_text('已選 1 名',exact=True)).to_be_visible()
    expect(page).to_have_url(BASE+'#/people')
    page.get_by_role('button',name='隱藏',exact=True).click()
    expect(card(page,TW[3])).to_have_count(0)
    expect(page.get_by_role('button',name='復原')).to_be_visible()
    page.reload()
    expect(page.get_by_label('搜尋姓名或別名')).to_have_value(TW[3])
    expect(card(page,TW[3])).to_have_count(0)
    page.get_by_role('link',name='人物資料庫管理').click()
    expect(page.get_by_role('heading',name='已隱藏人物（1）')).to_be_visible()
    page.get_by_role('button',name='恢復顯示',exact=True).click()
    expect(page.get_by_role('heading',name='已隱藏人物（0）')).to_be_visible()
    catalog(page)
    right_menu(page,TW[3]).get_by_role('button',name='隱藏此人物').click()
    expect(page.get_by_role('button',name='復原')).to_be_visible()
    print('1 long touch on placeholder, hide/reload, restore, then hide again',flush=True)

    # Use a real provider request through the normal guest option on the complete filtered set.
    search(page,TW[0])
    panel=update_menu(page)
    panel.get_by_role('button',name='開始更新 1 名人物封面').click()
    wait_done(page)
    queue=read_queue(page)
    first=queue['tasks'][0]
    print('   Commons first:',first['name'],first['status'],first.get('reason',''),len(first.get('candidates') or []),flush=True)
    if first['status']=='pending_confirmation':
        page.get_by_text('查看結果及失敗原因（1）',exact=True).click()
        page.get_by_role('button',name='確認並鎖定封面').first.click()
    expect(card(page,TW[0]).get_by_role('img',name=TW[0]+'封面')).to_be_visible()
    expect(card(page,TW[0]).get_by_role('img',name=TW[0]+'封面')).to_have_js_property('complete',True)
    assert card(page,TW[0]).get_by_role('img',name=TW[0]+'封面').evaluate('(img)=>img.naturalWidth')>0
    print('2 live Wikimedia search produced a visible image for the filtered set',flush=True)

    menu=right_menu(page,JP)
    menu.get_by_role('button',name='自訂人物封面').click()
    # User-upload path uses a generated test file; searchable images above/below use Commons.
    png=page.evaluate("""()=>{const canvas=document.createElement('canvas');canvas.width=240;canvas.height=320;
      const context=canvas.getContext('2d');context.fillStyle='#a79553';context.fillRect(0,0,240,320);return canvas.toDataURL('image/png').split(',')[1]}""")
    page.get_by_role('dialog').locator('input[type=file]').set_input_files({'name':'manual.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    expect(card(page,JP).get_by_role('img',name=JP+'封面')).to_be_visible()
    locked=card(page,JP).get_by_role('img',name=JP+'封面').get_attribute('src')
    tasks=[{'personId':people[name]['id'],'name':name,'attempts':0,'status':'pending'} for name in PEOPLE]
    queue={'id':'active','generation':'regression','state':'paused','refreshAuto':True,'skipHidden':True,
        'concurrency':5,'provider':'commons','tasks':tasks}
    db_query(page,"return new Promise((resolve,reject)=>{const tx=db.transaction('cover_queues','readwrite');"
        "tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.objectStore('cover_queues').put("+json.dumps(queue)+");})")
    page.reload()
    expect(cover_summary(page)).to_be_visible()
    cover_summary(page).click()
    pause_next=True
    page.get_by_role('button',name='繼續',exact=True).click()
    for _ in range(80):
        if held: break
        page.wait_for_timeout(100)
    assert held,'expected a live Wikimedia request'
    page.get_by_role('button',name='暫停',exact=True).click()
    pause_next=False
    held.pop().continue_()
    expect(cover_summary(page)).to_contain_text('已暫停')
    expect(page.get_by_role('button',name='繼續',exact=True)).to_be_visible(timeout=25_000)
    paused=read_queue(page)
    assert any(task['status']=='pending' for task in paused['tasks']),paused
    before_close=len(requests)
    ctx.close()
    ctx,page=launch(p.chromium,profile)
    catalog(page)
    if not page.get_by_role('button',name='繼續',exact=True).is_visible():
        cover_summary(page).click()
    assert len(requests)==before_close
    page.get_by_role('button',name='繼續',exact=True).click()
    wait_done(page)
    queue=read_queue(page)
    by_name={task['name']:task for task in queue['tasks']}
    assert by_name[TW[3]]['status']=='skipped',by_name
    assert by_name[JP]['status']=='skipped',by_name
    assert not any(TW[3] in query or JP in query for query in requests),requests
    assert len(requests)==len(set(requests)),requests
    search(page,JP)
    expect(card(page,JP).get_by_role('img',name=JP+'封面')).to_have_attribute('src',locked)
    print('3 hidden person and custom locked cover were skipped',flush=True)
    print('4 paused, reopened without outbound searches, resumed remaining tasks',flush=True)
    for task in queue['tasks']:
        print('   Commons batch:',task['name'],task['status'],task['attempts'],task.get('reason',''),len(task.get('candidates') or []),flush=True)
    assert snapshot(page)==baseline
    assert all(people[name]['id'] in {task['personId'] for task in queue['tasks']} for name in PEOPLE)
    search(page,TW[0])
    expect(card(page,TW[0]).get_by_text('0 張',exact=True)).to_be_visible()
    print('5 cover persistence leaves photo albums, favorites, and search history unchanged',flush=True)
    print('   Live Commons API requests:',len(requests),requests,flush=True)
    ctx.close()
