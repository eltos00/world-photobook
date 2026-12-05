from pathlib import Path
import json,os,urllib.parse
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parents[1]
base=os.environ.get('WP_TEST_ORIGIN','http://127.0.0.1:5261/').rstrip('/')+'/'
tw=json.loads((root/'public/data/persons/taiwan.json').read_text())
jp=json.loads((root/'public/data/persons/japan.json').read_text())
jp_person=next(p for p in jp if p['original'] and p['original']!=p['name'])
person='周曉涵'
svg='<svg xmlns="http://www.w3.org/2000/svg" width="540" height="900"><rect width="100%" height="100%" fill="gold"/></svg>'
calls=[]
delayed=[]
hold=False
def service(r):
    req=r.request
    endpoint=urllib.parse.urlparse(req.url).path.rsplit('/',1)[-1]
    headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'*'}
    if req.method=='OPTIONS': return r.fulfill(status=204,headers=headers)
    d=req.post_data_json or {}
    value={'has_owner':True,'is_owner':True} if endpoint=='wp_owner_status' else []
    if endpoint=='wp-free' and d.get('action')=='union':
        calls.append(d)
        picture='https://catalog.example/one.svg?utm_source='+str(len(calls))
        value={'totals':{'api_calls':1},'items':[
           dict(title=person+' 寫真',image_caption='Model: '+person,image_url=picture,thumb_url=picture,page_url='https://catalog.example/source',display=True,license='CC BY 4.0'),
           dict(title='多人活動合照',image_url='https://catalog.example/group.svg',page_url='https://catalog.example/group',display=True),
           dict(title='只能開啟來源頁',image_url='https://catalog.example/source-only.svg',page_url='https://catalog.example/linked',display=False),
        ]}
    if endpoint=='wp-free' and d.get('action')=='union' and hold:
        delayed.append((r,value,headers))
        return
    return r.fulfill(json=value,headers=headers)
def open_person(page,name):
    field=page.get_by_label('搜尋姓名或別名')
    field.fill(name)
    expect(page.locator('.card-link').filter(has_text=name).first).to_be_visible()
    page.locator('.card-link').filter(has_text=name).first.click()
    expect(page.get_by_role('heading',name=name,exact=True)).to_be_visible()
def make_browser(browser,owner=False):
    ctx=browser.new_context(viewport={'width':390,'height':820},is_mobile=True,has_touch=True,service_workers='block' if owner else 'allow')
    ctx.add_init_script("localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-vlm-auto','0');")
    if owner:
        ctx.add_init_script("""if(!localStorage.getItem('wp-auth'))localStorage.setItem('wp-auth',JSON.stringify({access_token:'test',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'builtin-test',email:'catalog@example.org'}}));""")
        ctx.route('https://*.supabase.co/**',service)
        ctx.route('https://catalog.example/**',lambda r:r.fulfill(content_type='image/svg+xml',body=svg))
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.on('dialog',lambda d:d.accept())
    return ctx,p,errors
with sync_playwright() as pl:
    browser=pl.chromium.launch(executable_path=os.environ.get('WP_TEST_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    guest,page,errors=make_browser(browser)
    page.goto(base)
    expect(page).to_have_url(base+'#/people')
    expect(page.get_by_text('共 553 名',exact=True)).to_be_visible()
    page.get_by_role('button',name='台灣',exact=True).click()
    expect(page.get_by_text('共 355 名',exact=True)).to_be_visible()
    page.get_by_role('button',name='日本',exact=True).click()
    expect(page.get_by_text('共 198 名',exact=True)).to_be_visible()
    assert page.evaluate("localStorage.getItem('wp-auth')") is None
    assert page.locator('.catalog-grid').evaluate("(node)=>getComputedStyle(node).gridTemplateColumns.split(' ').length")==3
    print('1 guest startup seeds 553 records, including 355 Taiwan and 198 Japan',flush=True)
    open_person(page,jp_person['name'])
    detail=page.url
    page.evaluate('navigator.serviceWorker.ready')
    page.reload()
    page.wait_for_function('!!navigator.serviceWorker.controller')
    guest.set_offline(True)
    page.reload()
    expect(page.get_by_role('heading',name=jp_person['name'],exact=True)).to_be_visible()
    page.get_by_role('link',name='← 人物圖鑑').click()
    expect(page.get_by_text('共 553 名',exact=True)).to_be_visible()
    print('2 offline reload and navigation without sign in',flush=True)
    page.goto(detail+'?collect=1')
    expect(page.get_by_role('heading',name='蒐集照片')).to_be_visible()
    expect(page.get_by_text('尚未收錄照片。')).to_be_visible()
    page.get_by_role('button',name='官方照片',exact=True).click()
    page.get_by_role('button',name='雜誌封面',exact=True).click()
    value=page.get_by_label('第 1 批搜尋詞').input_value()
    assert jp_person['original'] in value and '公式写真' in value and '雑誌 表紙' in value,value
    expect(page.get_by_role('button',name='開始蒐集')).to_be_disabled()
    assert not calls
    print('3 empty photo page opens and builds editable Japanese queries offline',flush=True)
    assert not errors,errors
    guest.close()
    owner,page,errors=make_browser(browser,True)
    page.goto(base+'#/people')
    expect(page.locator('nav.site-bottom .tab')).to_have_count(5)
    expect(page.get_by_text('共 553 名',exact=True)).to_be_visible()
    open_person(page,person)
    person_url=page.url
    page.get_by_role('button',name='蒐集照片',exact=True).click()
    page.get_by_label('搜尋模式').select_option('batch')
    page.get_by_role('button',name='官方照片',exact=True).click()
    page.get_by_role('button',name='寫真集',exact=True).click()
    expect(page.get_by_label('第 2 批搜尋詞')).to_be_visible()
    hold=True
    page.get_by_role('button',name='開始蒐集').click()
    for _ in range(20):
        if delayed: break
        page.wait_for_timeout(100)
    assert delayed
    page.get_by_role('button',name='暫停',exact=True).click()
    route,payload,headers=delayed.pop()
    hold=False
    route.fulfill(json=payload,headers=headers)
    expect(page.get_by_text('已暫停 · 1／2 批 · 1 次 API · 3 筆結果')).to_be_visible()
    page.get_by_role('button',name='繼續蒐集').click()
    expect(page.get_by_text('已完成 · 2／2 批 · 2 次 API · 3 筆結果')).to_be_visible()
    assert len(calls)==2 and all(person in c['q'] and c['lang']=='zh-hant' for c in calls)
    expect(page.get_by_role('button',name='檢視照片 '+person+' 寫真',exact=True)).to_have_count(1)
    page.reload()
    expect(page.get_by_role('button',name='檢視照片 '+person+' 寫真',exact=True)).to_have_count(1)
    page.get_by_role('button',name='搜尋歷史',exact=True).click()
    expect(page.get_by_role('button',name='查看已保存結果')).to_be_visible()
    page.get_by_role('button',name='查看已保存結果').click()
    expect(page.get_by_role('link',name='只能開啟來源頁 ↗')).to_be_visible()
    assert len(calls)==2
    page.get_by_role('button',name='收藏 '+person+' 寫真',exact=True).click()
    page.get_by_role('button',name='收藏照片',exact=True).click()
    expect(page.get_by_role('button',name='檢視照片 '+person+' 寫真',exact=True)).to_be_visible()
    print('4 two batches, safe linking, dedup, favorites and history persisted',flush=True)
    page.get_by_role('button',name='收藏人物',exact=True).click()
    page.get_by_role('button',name='編輯資料').click()
    page.get_by_label('姓名',exact=True).fill(person+'（手動修正）')
    page.get_by_role('button',name='儲存',exact=True).click()
    expect(page.get_by_role('heading',name=person+'（手動修正）',exact=True)).to_be_visible()
    new_tw=[{**item,'height':169} if item['name']==person else item for item in tw]
    other=next(item for item in new_tw if item['name']!=person)
    new_tw=[{**item,'height':182} if item['id']==other['id'] else item for item in new_tw]
    manifest=json.loads((root/'public/data/persons/manifest.json').read_text())
    manifest['version']=2
    owner.route('**/data/persons/manifest.json',lambda r:r.fulfill(json=manifest))
    owner.route('**/data/persons/taiwan.json',lambda r:r.fulfill(json=new_tw))
    page.reload()
    expect(page.get_by_role('heading',name=person+'（手動修正）',exact=True)).to_be_visible()
    expect(page.get_by_role('button',name='檢視照片 '+person+' 寫真',exact=True)).to_be_visible()
    expect(page.get_by_role('button',name='取消收藏人物',exact=True)).to_be_visible()
    assert page.url==person_url
    page.goto(base+'#/people/'+other['id'])
    expect(page.get_by_text('182 cm',exact=False)).to_be_visible()
    version=page.evaluate("""() => new Promise((resolve,reject)=>{const r=indexedDB.open('wp-people-catalog-builtin-test');r.onerror=reject;r.onsuccess=()=>{const q=r.result.transaction('catalog_meta').objectStore('catalog_meta').get('seed');q.onsuccess=()=>resolve(q.result.version)}})""")
    assert version==2,version
    assert not errors,errors
    print('5 version 2 applied upstream change and preserved corrections, favorite, photo, and person ID',flush=True)
    owner.close()
