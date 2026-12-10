"""照片優先探索與錯誤回歸。可選擇重播正式 Edge 的公開圖片回應，縮圖仍由原網址讀取。"""
import base64
import json
import os
import pathlib
import re
import time
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

BASE=os.getenv('WP_TEST_ORIGIN','http://127.0.0.1:5296/').rstrip('/')+'/'
SOURCE='https://example.org/article'
THUMB='https://imgs.search.brave.com/regression/'
ENDPOINT='https://api.search.brave.com/res/v1/images/search'

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':480,'height':900},has_touch=True,is_mobile=True,
                                service_workers='block',ignore_https_errors=True)
    session={'access_token':'local-fixture','refresh_token':'local-fixture','expires_at':int(time.time())+7200,
             'user':{'id':'image-discovery-regression','email':'fixture@example.org'}}
    context.add_init_script(f"localStorage.setItem('wp-auth',JSON.stringify({json.dumps(session)}));"
                            "localStorage.setItem('wp-install-done','1')")
    calls=[]
    synced=[]
    models=[]
    mode='thumb'
    live_fixtures=json.loads(pathlib.Path(os.environ['WP_LIVE_IMAGE_FIXTURE']).read_text()) if os.getenv('WP_LIVE_IMAGE_FIXTURE') else {}

    def backend(route):
        request=route.request
        path=urlparse(request.url).path
        if path.endswith('/wp_write_search_memory'):
            synced.extend(request.post_data_json['records'])
            return route.fulfill(json=True)
        if path.endswith('/wp_owner_status'):
            return route.fulfill(json={'is_owner':True,'has_owner':True})
        if path.endswith('/wp-gw'):
            payload=request.post_data_json or {}
            if payload.get('kind')=='images':
                calls.append(payload)
                if mode=='social':
                    instagram='site:instagram.com' in payload['q']
                    domain='instagram.com' if instagram else 'threads.com'
                    post='https://www.instagram.com/p/lighting/' if instagram else 'https://www.threads.net/@studio/post/lighting'
                    rows=[
                        {'page_url':post,'type':'social','title':domain+' 公開攝影貼文',
                         'thumb':'https://encrypted-tbn0.gstatic.com/regression/social.png','image_url':'https://images.example/social-original.jpg'},
                        {'page_url':f'https://www.{domain}/accounts/login/','type':'social','title':'登入或私人頁面','thumb':THUMB+'ignored.png'},
                        {'page_url':post.replace('/lighting','/withoutpreview'),'type':'social','title':'公開來源沒有縮圖',
                         'thumb':'https://images.example/no-preview.jpg'},
                        {'page_url':'https://example.com/p/unrelated/','type':'web','title':'無關外站','thumb':THUMB+'ignored.png'},
                    ]
                    return route.fulfill(json={'ok':True,'items':rows,'raw':4,'api_calls':1})
                if mode=='large':
                    rows=[{'page_url':SOURCE,'title':f'風景 {index}','thumb':THUMB+f'wall-{index}.png'} for index in range(99)]
                    return route.fulfill(json={'ok':True,'items':[*rows,rows[0]],'raw':100,'api_calls':1})
                if mode=='yield':
                    if payload['prefer']=='brave':
                        return route.fulfill(json={'ok':True,'items':[],'raw':0,'api_calls':1})
                    seed='alternate' if '人像圖輯' in payload['q'] else 'primary'
                    page_number=payload.get('page',1)
                    rows=[{'page_url':SOURCE,'title':f'圖片描述 {seed} {page_number} {i}','article_title':f'官方形象照網頁 {seed} {page_number} {i}',
                           'thumb':f'https://encrypted-tbn0.gstatic.com/regression/{seed}-{page_number}-{i}.png','image_url':''}
                          for i in range(8)]
                    return route.fulfill(json={'ok':True,'items':rows,'raw':10,'api_calls':1})
                if mode in live_fixtures:
                    return route.fulfill(json=live_fixtures[mode])
                if mode in ('permission','quota'):
                    message='Brave 金鑰或方案未獲准使用圖片搜尋' if mode=='permission' else 'Brave 請求太頻繁（429）'
                    return route.fulfill(json={'ok':False,'api_calls':1,'switched':[{'message':message,
                        'reason':'image_permission' if mode=='permission' else 'quota','http_status':403 if mode=='permission' else 429}]})
                thumb=THUMB+mode+'.png'
                rows=[] if mode=='empty' else [{'page_url':SOURCE,'title':'海邊風景', 'thumb':thumb,'image_url':'','width':None,'height':None}]
                return route.fulfill(json={'ok':True,'provider':'brave','items':rows,'raw':len(rows),
                                           'endpoint':ENDPOINT,'api_calls':1,'http_status':200})
            if payload.get('kind')=='web':
                if mode=='yield':
                    calls.append(payload)
                    return route.fulfill(json={'ok':True,'results':[],'raw':0,'api_calls':1})
                raise AssertionError('圖片探索不應送出一般網頁查詢')
            return route.fulfill(json={'providers':[]})
        return route.fulfill(json=[])

    context.route('https://*.supabase.co/**',backend)
    context.route('**/*smolvlm*',lambda route:(models.append(route.request.url),route.abort()))
    page=context.new_page()
    page.goto(BASE+'#/agent')
    png=base64.b64decode(page.evaluate("""()=>{
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=480
      canvas.getContext('2d').fillRect(10,10,300,440)
      return canvas.toDataURL().split(',')[1]
    }"""))
    def thumbnail(route):
        if mode=='broken':
            return route.fulfill(status=404,body='')
        return route.fulfill(body=png,content_type='image/png')
    context.route(THUMB+'**',thumbnail)

    def submit(term):
        page.get_by_label('搜尋關鍵字').fill(term)
        page.get_by_label('搜尋引擎').select_option('brave')
        page.get_by_label('探索深度').select_option('custom')
        page.get_by_label('API 次數上限').fill('1')
        page.get_by_role('button',name='開始探索').click()
        expect(page.get_by_role('button',name='繼續搜尋')).to_be_enabled(timeout=15000)

    def reopen():
        page.get_by_role('button',name='探索設定',exact=True).click()

    submit('海邊風景')
    wall=page.get_by_role('region',name='探索照片')
    expect(wall.locator('img')).to_have_count(1)
    assert wall.locator('img').evaluate('async image=>{await image.decode();return image.naturalWidth}')==320
    assert calls[0]['kind']=='images' and calls[0]['prefer']=='brave' and calls[0]['count']==50 and 'page' not in calls[0]
    expect(page.get_by_role('button',name='照片 1')).to_have_attribute('aria-pressed','true')
    expect(page.get_by_role('button',name='來源 0')).to_be_visible()
    expect(page.get_by_role('button',name='重新分析')).to_have_count(0)
    wall.locator('button.photo').click()
    expect(page.get_by_label('照片檢視器').locator('[data-quality=thumb]')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.get_by_label('照片檢視器')).to_have_count(0)
    assert not models
    print('圖片優先、未知尺寸縮圖、沉浸檢視與無模型驗證通過',flush=True)

    for mode, message in (('permission','未獲准使用圖片搜尋'),('quota','請求太頻繁'),
                          ('empty','圖片 API 沒有回傳照片'),('broken','縮圖無法載入')):
        reopen()
        submit('海邊風景 '+mode)
        expect(page.locator('.result-head' if mode!='broken' else '.photo-wall')).to_contain_text(message)
        expect(page.get_by_role('button',name='照片 '+('1' if mode=='broken' else '0'))).to_have_attribute('aria-pressed','true')
    page.get_by_text('搜尋診斷 · 1 次 API',exact=True).click()
    expect(page.locator('.result-head')).to_contain_text('圖片載入失敗 1')
    print('HTTP 權限、429、零圖片、縮圖失效及診斷分流通過',flush=True)

    for mode in live_fixtures:
        reopen()
        submit(mode)
        images=wall.locator('img')
        expect(images.first).to_be_visible(timeout=15000)
        decoded=images.evaluate_all("""async images=>{
          const visible=images.slice(0,3)
          return (await Promise.all(visible.map(image=>{
            image.loading='eager'
            return image.decode().then(()=>image.naturalWidth>0,()=>false)
          }))).filter(Boolean).length
        }""")
        assert decoded>0
        print(f'正式 Brave 回應 {mode} · 原始 {live_fixtures[mode]["raw"]} 張 · 圖片牆 {images.count()} 個可顯示項目 · 抽驗 {decoded} 張成功解碼',flush=True)

    mode='yield'
    context.route('https://encrypted-tbn0.gstatic.com/regression/**',thumbnail)
    reopen()
    page.get_by_label('搜尋關鍵字').fill('品牌官方形象照')
    page.get_by_label('搜尋引擎').select_option('smart')
    page.get_by_label('探索深度').select_option('deep')
    page.get_by_label('結果類型').select_option('mixed')
    before=len(calls)
    page.get_by_role('button',name='開始探索').click()
    expect(page.get_by_role('button',name='照片 48',exact=True)).to_be_visible(timeout=15000)
    expect(page.get_by_role('button',name='繼續搜尋')).to_be_enabled()
    batch=calls[before:]
    assert len(batch)==8 and batch[0]['prefer']=='brave' and batch[-1]['kind']=='web',batch
    assert [call['page'] for call in batch[1:-1]]==[1,2,3,4,5,1],batch
    assert all(call['kind']=='images' and call['prefer']=='serper' for call in batch[1:-1]),batch
    wall.locator('img').first.evaluate('image=>image.decode()')
    page.reload()
    page.get_by_role('button',name='歷史探索',exact=True).click()
    page.locator('.history-open').filter(has_text='品牌官方形象照').click()
    expect(page.get_by_role('button',name='照片 48',exact=True)).to_be_visible()
    restored=wall.get_by_role('button',name='官方形象照網頁',exact=False).first
    expect(restored).to_be_visible()
    title=restored.get_attribute('aria-label')
    restored.click()
    expect(page.locator('.iv .ttl .name')).to_have_text(title)
    page.keyboard.press('h')
    expect(page.get_by_role('button',name='人物資訊',exact=True)).to_have_count(0)
    expect(page.get_by_role('button',name='收藏照片',exact=True)).to_be_visible()
    page.get_by_role('button',name='網頁標題',exact=True).click()
    source_panel=page.get_by_role('complementary',name='網頁標題')
    expect(source_panel.locator('.source-title')).to_have_text(title)
    expect(source_panel.get_by_role('link',name='開啟原始網頁',exact=False)).to_have_attribute('href',SOURCE)
    source_panel.get_by_role('button',name='收合',exact=True).click()
    page.get_by_role('button',name='下一張',exact=True).click()
    page.wait_for_function("(previous) => document.querySelector('.iv .ttl .name')?.textContent !== previous",arg=title)
    next_title=page.locator('.iv .ttl .name').text_content()
    if not page.get_by_role('button',name='網頁標題',exact=True).is_visible():
        page.keyboard.press('h')
    page.get_by_role('button',name='網頁標題',exact=True).click()
    expect(source_panel.locator('.source-title')).to_have_text(next_title)
    print('探索檢視器顯示完整來源網頁標題，切換照片時更新，收藏保留',flush=True)
    page.keyboard.press('Escape')
    expect(page.get_by_label('照片檢視器')).to_have_count(0)
    page.get_by_role('button',name='歷史探索',exact=True).click()
    page.locator('.history-open').filter(has_text='海邊風景').filter(has_not_text='permission').filter(has_not_text='quota').filter(has_not_text='empty').filter(has_not_text='broken').click()
    expect(page.get_by_text('這筆紀錄沒有可還原的縮圖。',exact=False)).to_be_visible()
    expect(page.get_by_role('button',name='照片 0',exact=True)).to_be_visible()
    assert len(calls)==before+8
    assert synced and 'encrypted-tbn0.gstatic.com' not in json.dumps(synced)
    print('Google 縮圖重新開啟仍有 48 張，照片採圖片網頁名稱，Brave 僅保留搜尋紀錄，歷史未增加 API 呼叫',flush=True)
    # 模擬手機截圖中 V8.0.41 的紀錄：只有統計與原始批次，沒有保存任何照片網址。
    page.evaluate("""() => new Promise((resolve,reject)=>{
      const open=indexedDB.open('wp-global-search-memory',1)
      open.onsuccess=()=>{
        const db=open.result, tx=db.transaction('records','readwrite'), store=tx.objectStore('records')
        const read=store.get('image-discovery-regression')
        read.onsuccess=()=>{
          const bag=read.result
          const item_key='explore:run:legacy'
          const from=Object.values(bag).find(row=>row.payload?.intent?.query==='品牌官方形象照').payload
          const query='內衣代言'
          const log=[
            {provider:'brave',kind:'images',query,accepted:0,calls:1,received:0,error:''},
            {provider:'serper',kind:'images',query,accepted:8,calls:1,received:10,error:''},
            {provider:'brave',kind:'web',query,accepted:9,calls:1,received:10,error:''},
            {provider:'serper',kind:'images',query:query+' 人像圖輯',accepted:8,calls:1,received:10,error:''},
          ]
          bag[item_key]={item_key,revision:Date.now(),payload:{...from,id:'legacy',key:'legacy',at:Date.now(),
            intent:{...from.intent,query},results:[],omitted:47,log,calls:10,thumbnails:{}}}
          store.put(bag,'image-discovery-regression')
        }
        tx.oncomplete=()=>{db.close();resolve()}
        tx.onabort=()=>reject(tx.error)
      }
    })""")
    page.reload()
    before=len(calls)
    page.get_by_role('button',name='歷史探索',exact=True).click()
    page.locator('.history-open').filter(has_text='內衣代言').click()
    expect(page.get_by_role('button',name='照片 0',exact=True)).to_be_visible()
    assert len(calls)==before
    page.get_by_role('button',name='補回照片（最多 2 次 Google）',exact=True).click()
    expect(page.get_by_role('button',name='照片 16',exact=True)).to_be_visible(timeout=15000)
    expect(page.locator('.result-head').get_by_text('已為這筆紀錄補建 16 張照片。',exact=False)).to_be_visible()
    assert [(call['prefer'],call['kind'],call['q']) for call in calls[before:]]==[
        ('serper','images','內衣代言'),('serper','images','內衣代言 人像圖輯'),
    ]
    page.reload()
    page.get_by_role('button',name='歷史探索',exact=True).click()
    page.locator('.history-open').filter(has_text='內衣代言').click()
    expect(page.get_by_role('button',name='照片 16',exact=True)).to_be_visible()
    assert wall.locator('img').first.evaluate('async image=>{await image.decode();return image.naturalWidth}')>0
    assert len(calls)==before+2
    print('舊紀錄補建 16 張照片，僅重送 2 次當時有效的 Google 圖片查詢；再開同一筆不呼叫 API',flush=True)

    mode='large'
    reopen()
    page.get_by_label('結果類型').select_option('images')
    page.get_by_label('每次圖片數').select_option('100')
    before=len(calls)
    submit('全部風景照片')
    tiles=wall.locator('.tile')
    expect(page.get_by_role('button',name='照片 99',exact=True)).to_be_visible()
    expect(tiles).to_have_count(99)
    assert len(calls)==before+1 and calls[-1]['count']==100
    wall.locator('img').first.scroll_into_view_if_needed()
    wall.locator('img').first.dispatch_event('wheel',{'deltaY':650,'bubbles':True})
    expect(page.locator('.shell')).to_have_class(re.compile(r'gallery-hidden'))
    page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
    last=tiles.last.locator('button.photo')
    last.scroll_into_view_if_needed()
    assert last.locator('img').evaluate('async image=>{await image.decode();return image.naturalWidth}')>0
    last.click()
    expect(page.get_by_label('照片檢視器').locator('.ttl .tiny')).to_have_text('99 / 99')
    assert len(calls)==before+1
    print('手機沉浸照片牆完整排列 99 張，滑到底可直接開啟第 99 張，沒有新增搜尋請求',flush=True)

    page.keyboard.press('Escape')
    expect(page.get_by_label('照片檢視器')).to_have_count(0)
    wall.locator('img').last.dispatch_event('wheel',{'deltaY':-650,'bubbles':True})
    mode='social'
    external_images=[]
    context.on('request',lambda request:external_images.append(request.url) if request.url.startswith('https://images.example/') else None)
    for scope,site,origin in (
        ('instagram','site:instagram.com','https://www.instagram.com/p/lighting/'),
        ('threads','(site:threads.com OR site:threads.net)','https://www.threads.net/@studio/post/lighting'),
    ):
        reopen()
        page.get_by_label('搜尋範圍').select_option(scope)
        page.get_by_label('搜尋關鍵字').fill('公開攝影 '+scope)
        page.get_by_label('搜尋引擎').select_option('smart')
        page.get_by_role('button',name='開始探索').click()
        expect(page.get_by_role('button',name='照片 1',exact=True)).to_be_visible()
        expect(page.get_by_role('button',name='來源 1',exact=True)).to_be_visible()
        assert site in calls[-1]['q'] and calls[-1]['prefer']=='serper'
        assert wall.locator('img').first.evaluate('async image=>{await image.decode();return image.naturalWidth}')>0
        expect(wall.get_by_role('link',name='公開攝影貼文',exact=False)).to_have_attribute('href',origin)
        page.get_by_role('button',name='來源 1',exact=True).click()
        expect(page.get_by_role('region',name='公開來源').get_by_role('link',name='公開來源沒有縮圖',exact=False)).to_be_visible()
        assert not external_images,external_images
    print('Instagram、Threads 範圍會查站內公開貼文，縮圖可解碼，無可用縮圖的貼文仍可開啟原站',flush=True)

    browser.close()
