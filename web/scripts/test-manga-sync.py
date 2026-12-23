"""行動版漫畫同步診斷。測試情境使用自建回應，真實來源另以 WP_MANGA_REAL=1 執行。"""
import json
import os
from pathlib import Path
import re
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get('WP_TEST_ORIGIN', 'http://127.0.0.1:5307/').rstrip('/') + '/'
EXAMPLE = 'https://manga-test.example'
KINGDOM = 'https://www.manhuaren.com/manhua-wangzhetianxia/'
MANHUAGUI = 'https://m.manhuagui.com/comic/4841/#chapter'
REAL = os.environ.get('WP_MANGA_REAL') == '1'
ARTIFACTS = os.environ.get('WP_MANGA_SYNC_ARTIFACTS')


def add_work(page, url, title):
    page.goto(BASE + '#/manga')
    page.get_by_role('button', name='從網址加入漫畫').click()
    page.get_by_label('漫畫作品網址').fill(url)
    page.get_by_role('button', name='取得作品預覽').click()
    dialog = page.get_by_role('dialog', name='從網址加入漫畫')
    save = dialog.get_by_role('button', name=re.compile('儲存原站書籤|加入書架'))
    expect(save).to_be_enabled(timeout=18000)
    dialog.locator('input[maxlength="150"]').fill(title)
    save.click()
    expect(page.get_by_role('heading', name=title)).to_be_visible()


def open_history(page):
    page.get_by_role('button', name='作品同步紀錄').click()
    return page.get_by_role('dialog', name='漫畫同步紀錄')


def export(page, dialog):
    with page.expect_download() as incoming:
        dialog.get_by_role('button', name='匯出本次 JSON').click()
    file = incoming.value
    assert re.match(r'manga-sync-diagnostics-\d{4}-\d{2}-\d{2}-\d{6}\.json', file.suggested_filename)
    with open(file.path(), encoding='utf-8') as stream:
        return json.load(stream)


def wait_report(page, pattern=r'^(成功|部分成功|失敗|中斷) · V'):
    dialog = open_history(page)
    expect(dialog.get_by_role('heading', name=re.compile(pattern))).to_be_visible(timeout=26000)
    report = export(page, dialog)
    assert report['schemaVersion'] == 3
    environment = report['environment']
    assert environment['runtime']['kind'] in ('web', 'pwa')
    assert environment['runtime']['pluginAvailable'] is False
    assert environment['native'] is None
    assert re.match(r'^\d+\.\d+\.\d+', environment['capacitorCoreVersion'])
    assert environment['capacitorVersionSource'] == 'bundled-package'
    for request in report['requests']:
        if request['stage'] == 'source':
            assert request['transport'] in ('file', 'android-native', 'pwa-fetch', 'none')
            assert request['pluginAvailable'] is False
    return dialog, report


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox', '--ignore-certificate-errors'])
    ctx = browser.new_context(viewport={'width':420,'height':933}, is_mobile=True, has_touch=True, accept_downloads=True,
                              service_workers='allow')
    ctx.add_init_script("localStorage.setItem('wp-install-done','1')")
    page = ctx.new_page()
    page.set_default_timeout(12000)
    if REAL:
        page.goto(BASE + '#/manga')
        page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
        page.reload()
        page.wait_for_function("!!navigator.serviceWorker.controller")
        for url, title in [(KINGDOM,'王者天下'), (MANHUAGUI,'王者天下')]:
            add_work(page, url, title)
            expect(page.get_by_role('link', name='查看原站章節', exact=False)).to_have_attribute('href',url)
            page.get_by_role('button', name='全部同步').click()
            dialog, report = wait_report(page)
            assert len(report['stages']) == 14 and any(request['stage']=='source' for request in report['requests'])
            assert any(request['stage']=='web' for request in report['requests']) or report['statistics']['metadataObtained']
            if ARTIFACTS:
                dest = Path(ARTIFACTS)
                dest.mkdir(parents=True, exist_ok=True)
                site = 'manhuaren' if url == KINGDOM else 'manhuagui'
                (dest / f'manga-sync-{site}.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
                page.screenshot(path=str(dest / f'manga-sync-{site}-mobile.png'))
            print(json.dumps({'title':title,'status':report['finalStatus'],'statusByStage':[
                [stage['id'],stage['status']] for stage in report['stages']],
                'requests':[[r['stage'],r['http'],r.get('gatewayHttp'),r.get('code'),r['calls'],r['results']] for r in report['requests']],
                'errors':[error['code'] for error in report['errors']], 'statistics':report['statistics'],
                'environment':report['environment'],'ms':report['ms']},ensure_ascii=False),flush=True)
        browser.close()
        raise SystemExit(0)

    page.goto(BASE + '#/manga')
    mode = 'blocked'
    provider = 'deny'
    gateway_kinds = []
    png = page.evaluate("""() => {
      const image=document.createElement('canvas');image.width=200;image.height=300;
      image.getContext('2d').fillRect(0,0,200,300);
      return image.toDataURL().split(',')[1]
    }""")
    import base64

    def fixture(route):
        path = urlparse(route.request.url).path
        headers = {'Access-Control-Allow-Origin': '*'}
        if path == '/schema':
            structured={'@context':'https://schema.org','@graph':[
              {'@type':'ComicSeries','name':'公開目錄驗收','hasPart':{'@id':'#toc'}},
              {'@type':'ItemList','@id':'#toc','itemListElement':[{'@type':'ListItem','position':1,'item':{'@id':'#volume'}}]},
              {'@type':'ComicStory','@id':'#volume','name':'第 12 話','url':'/explicit-public-chapter'}]}
            return route.fulfill(headers=headers,content_type='text/html',
                                 body='<script type="application/ld+json">'+json.dumps(structured)+'</script>')
        if path == '/cover.png':
            return route.fulfill(headers=headers, content_type='image/png', body=base64.b64decode(png))
        if mode == 'blocked':
            return route.abort('failed')
        if mode == 'broken':
            return route.fulfill(headers=headers, body='{ "format":', content_type='application/json')
        return route.fulfill(headers=headers, json={'format':'wp-manga-v1','works':[{
            'id':'demo', 'url':path, 'title':'授權測試漫畫','author':'測試作者','description':'自建內容',
            'license':'https://creativecommons.org/publicdomain/zero/1.0/', 'displayAllowed':True,'cover':'/cover.png',
            'chapters':[{'id':'1','title':'第1話','url':'/first','pages':['/cover.png']},
                        {'id':'2','title':'第2話','url':'/second'},
                        {'id':'2','title':'重複','url':'/other'},
                        {'id':'3','title':'不合法','url':'javascript:alert(1)'}]}]})

    def gateway(route):
        query = route.request.post_data_json
        kind = query['kind']
        gateway_kinds.append(kind)
        assert query['prefer']=='brave' and query['maxCalls']==1
        if provider=='deny':
            status = 403 if kind=='web' else 429
            return route.fulfill(json={'ok':False,'api_calls':1,'switched':[{'provider':'brave','reason':'auth' if kind=='web' else 'quota',
                'http_status':status,'message':'api_key: fixture-secret-DO-NOT-EXPORT'}]})
        if provider=='wrong-work' and kind=='web':
            return route.fulfill(json={'ok':True,'http_status':200,'api_calls':1,'raw':1,'results':[
                {'title':'另一部作品','url':'https://public.example/another','desc':'這是不同漫畫的摘要。','host':'public.example'}]})
        if provider=='image-only' and kind=='web':
            return route.fulfill(json={'ok':True,'http_status':200,'api_calls':1,'raw':5,'results':[],'hidden':{'repost':5}})
        if provider=='image-only' and kind=='images':
            return route.fulfill(json={'ok':True,'http_status':200,'api_calls':1,'raw':3,'items':[
                {'page_url':EXAMPLE+'/fault','image_url':EXAMPLE+'/cover.png','license':'https://creativecommons.org/publicdomain/zero/1.0/',
                 'is_cover':True,'display_allowed':True,'title':'授權測試漫畫封面','width':200,'height':300},
                {'page_url':EXAMPLE+'/retailer','image_url':EXAMPLE+'/bad.png','title':'固定名稱(1)'},
                {'page_url':EXAMPLE+'/retailer','image_url':EXAMPLE+'/alternate.png','title':'作品封面','article_title':'固定名稱(1)'}]})
        return route.fulfill(json={'ok':True,'http_status':200,'api_calls':1,'raw':0,'items':[],'results':[]})

    ctx.route('https://www.wikidata.org/w/api.php?**',lambda route:route.fulfill(json={'search':[]},headers={'Access-Control-Allow-Origin':'*'}))
    ctx.route(EXAMPLE+'/**', fixture)
    ctx.route('https://*.supabase.co/functions/v1/wp-gw', gateway)
    add_work(page, EXAMPLE+'/fault?token=super-private-fixture#chapter', '固定名稱')
    expect(page.get_by_role('link', name='查看原站章節', exact=False)).to_have_attribute('href', EXAMPLE+'/fault?token=super-private-fixture#chapter')
    page.get_by_role('button', name='全部同步').click()
    dialog, report = wait_report(page, r'^失敗 · V')
    assert gateway_kinds==['web','images']
    assert report['source']['originalUrl'].endswith('/fault#chapter') and report['source']['canonicalUrl'].endswith('/fault')
    assert all(phrase not in json.dumps(report) for phrase in ['super-private-fixture','fixture-secret-DO-NOT-EXPORT'])
    assert report['requests'][0]['http'] is None
    assert report['requests'][0]['transport'] == 'pwa-fetch'
    assert report['requests'][0]['engine'] == 'PWA 瀏覽器讀取'
    assert 'PWA 瀏覽器讀取' in report['source']['methods']
    assert report['statistics']['transport'] == 'pwa-fetch'
    assert report['statistics']['runtimeKind'] in ('web', 'pwa')
    assert report['statistics']['pluginAvailable'] is False
    assert {'CORS_OR_NETWORK_ERROR','API_PERMISSION_DENIED','API_QUOTA_EXCEEDED'} <= {x['code'] for x in report['errors']}
    assert not report['statistics']['savedChapters'] and report['statistics']['apiCalls']==2
    assert report['stages'][0]['startedAt'] <= report['stages'][0]['endedAt']
    ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=urlparse(BASE).scheme+'://'+urlparse(BASE).netloc)
    dialog.get_by_role('button', name='複製完整診斷').click()
    expect(dialog.get_by_text('已複製完整診斷')).to_be_visible()
    assert json.loads(page.evaluate('navigator.clipboard.readText()'))['sessionId']==report['sessionId']
    page.evaluate("""() => {navigator.clipboard.writeText=()=>Promise.reject(new Error('clipboard unavailable'))}""")
    dialog.get_by_role('button', name='複製完整診斷').click()
    expect(dialog.get_by_label('請選取並複製診斷文字')).to_be_visible()
    dialog.get_by_role('button', name='關閉').click()
    page.get_by_role('button', name='手動加入章節').click()
    page.get_by_label('章節名稱').fill('我保存的章節')
    page.get_by_label('原站章節網址').fill(EXAMPLE+'/manual#chapter')
    page.get_by_role('button', name='儲存章節').click()
    chapter = page.get_by_role('link',name='我保存的章節 ↗')
    expect(chapter).to_have_attribute('href',EXAMPLE+'/manual#chapter')
    # 停留在作品頁，觸發點擊後保存原站閱讀位置。
    chapter.evaluate("(e)=>{e.addEventListener('click',event=>event.preventDefault(),{once:true});e.click()}")
    expect(page.get_by_text('原站頁數未知',exact=False)).to_be_visible()
    page.reload()
    expect(page.get_by_text('原站頁數未知',exact=False)).to_be_visible()
    print('PASS CORS unknown, API permission/quota, redaction, mobile copy/JSON and manually saved chapter/position',flush=True)

    provider='wrong-work'
    page.get_by_role('button',name='同步作品資訊').click()
    dialog, report=wait_report(page,r'^失敗 · V')
    assert [task['task'] for task in report['tasks']]==['metadata']
    assert report['webResults'][0]['summary']=='這是不同漫畫的摘要。'
    assert not report['webResults'][0]['adopted'] and not report['webResults'][0]['matchesWork']
    dialog.get_by_role('button',name='關閉').click()

    # 即使章節無法讀取，也能單獨取得及保存已授權圖片。
    mode,provider='broken','image-only'
    # 去除這筆情境專用的私有查詢，讓圖片結果能依精確作品網址配對。
    page.get_by_role('button', name='補充作品資料').click()
    page.get_by_label('原站作品或章節目錄網址').fill(EXAMPLE+'/fault#chapter')
    page.get_by_role('button', name='儲存基本資料').click()
    page.get_by_role('button', name='全部同步').click()
    dialog, report = wait_report(page,r'^部分成功 · V')
    assert {'CHAPTER_PARSE_FAILED','SEARCH_NO_ELIGIBLE_RESULTS'} <= {x['code'] for x in report['errors']}
    assert report['statistics']['coverLoaded']==1 and report['statistics']['coverUpdated']
    web=next(request for request in report['requests'] if request['stage']=='web')
    assert (web['results'],web['gatewayCount'],web['parsedCount'],web['adoptedCount'])==(5,0,0,0)
    assert web['filtered']=={'repost':5} and len(report['coverResults'])==3
    assert report['statistics']['coverDuplicates']==1 and report['coverResults'][1]['matchesWork']
    assert report['statistics']['validChapters']==0 and report['statistics']['savedChapters']==1
    assert report['statistics']['pageRendered'] is True
    dialog.get_by_role('button', name='關閉').click()
    assert page.get_by_role('img',name='固定名稱 封面').evaluate('(image)=>image.decode().then(()=>image.naturalWidth)')==200
    print('PASS malformed chapter index and empty web results, licensed image search still persists and renders',flush=True)

    page.get_by_role('button',name='更新漫畫封面').click()
    chooser=page.get_by_role('dialog',name='漫畫封面候選')
    expect(chooser.get_by_role('img',name='授權封面候選')).to_have_count(1)
    expect(chooser.get_by_text('未確認展示授權',exact=False)).to_be_visible()
    expect(chooser.get_by_text('合併 1 筆重複來源',exact=False)).to_be_visible()
    chooser.get_by_role('button',name='使用此封面').click()
    expect(chooser.get_by_text('已更新為選擇的封面')).to_be_visible()
    chooser.get_by_role('button',name='關閉').click()
    page.get_by_role('button',name='批次貼上章節').click()
    batch=page.get_by_role('dialog',name='批次貼上章節')
    batch.locator('textarea').fill('第 110 話 https://manga-test.example/110\n第 28 話 https://manga-test.example/28\n重複 https://manga-test.example/28\n錯誤網址 javascript:alert(1)')
    batch.get_by_role('button',name='匯入章節連結').click()
    expect(batch.get_by_text('已加入 2 章 · 重複 1 筆 · 無效 1 筆')).to_be_visible()
    batch.get_by_role('button',name='關閉').click()
    expect(page.get_by_role('link',name='第 28 話 ↗')).to_have_attribute('href',EXAMPLE+'/28')
    expect(page.get_by_role('link',name='第 110 話 ↗')).to_have_attribute('href',EXAMPLE+'/110')
    mode,provider='success','empty'
    page.get_by_role('button', name='全部同步').click()
    dialog, report = wait_report(page,r'^成功 · V')
    assert report['statistics']['validChapters']==2
    assert report['statistics']['duplicateChapters']==1
    assert report['statistics']['excludedChapters']==1
    assert report['statistics']['newChapters']==2
    assert report['statistics']['savedChapters']==5
    dialog.get_by_role('button', name='關閉').click()
    page.evaluate("""() => {const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){const request=put.apply(this,args);
        if(this.name==='books')this.transaction.abort();return request}}""")
    page.get_by_role('button', name='全部同步').click()
    expect(page.get_by_text('IndexedDB 寫入失敗',exact=True)).to_be_visible(timeout=18000)
    dialog, report = wait_report(page,r'^失敗 · V')
    assert any(x['code']=='INDEXEDDB_WRITE_FAILED' for x in report['errors'])
    assert not report['statistics']['indexedDbWritten']
    dialog.get_by_role('button', name='關閉').click()
    page.reload()
    print('PASS authorized source chapters with invalid and duplicate exclusions, safe DB write failure',flush=True)

    page.evaluate("(site)=>{const read=window.fetch;window.fetch=(u,...args)=>String(u).startsWith(site)?new Promise(()=>{}):read(u,...args)}", EXAMPLE)
    page.get_by_role('button', name='全部同步').click()
    dialog=open_history(page)
    expect(dialog.get_by_role('heading',name=re.compile('^執行中 · V'))).to_be_visible()
    page.reload()
    dialog, report = wait_report(page,r'^中斷 · V')
    assert any(stage['status']=='cancelled' for stage in report['stages'])
    dialog.get_by_role('button',name='清除同步紀錄').click()
    dialog.get_by_role('button',name='確認清除').click()
    expect(dialog.get_by_text('已清除同步紀錄')).to_be_visible()
    dialog.get_by_role('button',name='關閉').click()
    expect(page.get_by_role('link',name='我保存的章節 ↗')).to_be_visible()
    expect(page.get_by_role('img',name='固定名稱 封面')).to_be_visible()
    page.goto(BASE+'#/manga')
    page.get_by_role('button',name='全部漫畫同步紀錄').click()
    expect(page.get_by_text('沒有符合條件的同步紀錄。')).to_be_visible()
    print('PASS interrupted stage survives reload, clear only-logs, global history',flush=True)
    page.get_by_role('dialog',name='漫畫同步紀錄').get_by_role('button',name='關閉').click()
    add_work(page,EXAMPLE+'/schema','公開目錄驗收')
    page.get_by_role('button',name='同步章節',exact=True).click()
    dialog, report=wait_report(page,r'^成功 · V')
    assert report['source']['adapter']=='schema.org'
    assert [task['task'] for task in report['tasks']]==['chapters']
    assert report['statistics']['validChapterUrls']==1
    dialog.get_by_role('button',name='關閉').click()
    expect(page.get_by_role('link',name='第 12 話 ↗')).to_have_attribute('href',EXAMPLE+'/explicit-public-chapter')
    print('PASS explicit schema.org ItemList chapter references, chapter-only sync and exact reading link',flush=True)
    page.get_by_role('button',name='記錄原站閱讀進度').click()
    progress=page.get_by_role('dialog',name='記錄原站閱讀進度')
    progress.get_by_label('章節網址',exact=True).fill(EXAMPLE+'/manual-reader#page-7')
    progress.get_by_label('章節名稱',exact=True).fill('原站第 17 話')
    progress.get_by_label('目前第幾頁',exact=False).fill('7')
    progress.get_by_label('總頁數',exact=False).fill('20')
    progress.get_by_label('加入原站書籤').check()
    progress.get_by_role('button',name='儲存閱讀進度').click()
    expect(page.get_by_text('已保存原站閱讀進度')).to_be_visible()
    expect(page.get_by_text('上次閱讀 原站第 17 話 · 第 7 頁／20 頁 · 35%')).to_be_visible()
    work_url=page.url
    page.get_by_role('button',name='返回捷徑').click()
    shortcut=page.get_by_role('dialog',name='返回世界寫真館')
    expect(shortcut.get_by_label('作品捷徑')).to_have_value(work_url)
    shortcut.get_by_role('button',name='關閉').click()
    page.reload()
    expect(page.get_by_text('上次閱讀 原站第 17 話 · 第 7 頁／20 頁 · 35%')).to_be_visible()
    page.get_by_text('原站書籤（1）',exact=True).click()
    with page.expect_popup() as popup:
        page.get_by_role('link',name='原站第 17 話 · 第 7 頁 ↗').click()
    original=popup.value
    expect(original).to_have_url(EXAMPLE+'/manual-reader#page-7')
    original.close()
    expect(page).to_have_url(work_url)
    expect(page.get_by_text('上次閱讀 原站第 17 話 · 第 7 頁／20 頁 · 35%')).to_be_visible()
    page.reload()
    with page.expect_popup() as popup:
        page.get_by_role('button',name='繼續閱讀',exact=True).click()
    popup.value.close()
    expect(page.get_by_text('上次閱讀 原站第 17 話 · 第 7 頁／20 頁 · 35%')).to_be_visible()
    page.goto(BASE+'#/manga')
    page.get_by_role('navigation',name='漫畫分頁').get_by_role('button',name='繼續閱讀',exact=True).click()
    expect(page.get_by_role('article').filter(has_text='公開目錄驗收').get_by_role('link',name='繼續原站閱讀 ↗')).to_have_attribute('href',EXAMPLE+'/manual-reader#page-7')
    if ARTIFACTS:
        dest=Path(ARTIFACTS)
        dest.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(dest/'manga-external-bookmark-mobile.png'))
    print('PASS external bookmark, exact popup/one-close return, reload/resume page and shelf shortcut',flush=True)

    browser.close()
