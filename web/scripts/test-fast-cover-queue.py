"""五組封面短測。可用 WP_TEST_ORIGIN 指向正式站。"""
import base64
import json
import os
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv('WP_TEST_ORIGIN', 'http://127.0.0.1:5292/').rstrip('/') + '/'
NAMES = '李佳穎 李佳薇 李芷婷 李芷霖 李亮瑾 李毓芬 李維維 李雪 李霈瑜 林志玲'.split()
PEOPLE = json.loads((Path(__file__).resolve().parents[1] / 'public/data/persons/taiwan.json').read_text())
INDEX = {person['name']: person for person in PEOPLE}

DB = """({op,data}) => new Promise((resolve,reject)=>{
  const request=indexedDB.open('wp-people-catalog-guest')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>{
    const db=request.result
    const tx=db.transaction('cover_queues',op==='put'?'readwrite':'readonly')
    const store=tx.objectStore('cover_queues')
    const query=op==='put'?store.put(data):store.get('active')
    tx.oncomplete=()=>{resolve(query.result);db.close()}
    tx.onabort=()=>{reject(tx.error);db.close()}
  }
})"""


def launch(chromium, profile):
    context = chromium.launch_persistent_context(
        profile, executable_path=os.getenv('WP_TEST_CHROMIUM', '/usr/bin/chromium'),
        args=['--no-sandbox'], viewport={'width': 412, 'height': 840},
        is_mobile=True, has_touch=True, service_workers='block', ignore_https_errors=True)
    context.add_init_script("localStorage.setItem('wp-install-done','1')")
    page = context.pages[0]
    page.goto(BASE + '#/people')
    expect(page.locator('.catalog-grid')).to_be_visible(timeout=15000)
    return context, page


def seed(page, people, concurrency):
    page.evaluate(DB, {'op': 'put', 'data': {
        'id': 'active', 'generation': f'test-{concurrency}', 'state': 'paused', 'refreshAuto': False,
        'skipHidden': True, 'concurrency': concurrency, 'provider': 'commons',
        'tasks': [{'personId': person['id'], 'name': person['name'], 'attempts': 0, 'status': 'pending'} for person in people],
    }})
    page.reload()
    progress = page.locator('.progress-panel')
    expect(progress).to_be_visible(timeout=15000)
    progress.locator('summary').first.click()
    return progress


def read(page):
    return page.evaluate(DB, {'op': 'read'})


def start(page, progress, timeout=55):
    started = time.monotonic()
    progress.get_by_role('button', name='繼續', exact=True).click()
    while time.monotonic() - started < timeout:
        queue = read(page)
        if queue['state'] == 'done' or queue.get('resumeAfter'):
            return queue, time.monotonic() - started
        page.wait_for_timeout(180)
    raise AssertionError(read(page))


def display(page, queue):
    loaded = []
    for task in queue['tasks']:
        if task['status'] != 'completed':
            continue
        page.get_by_role('textbox', name='搜尋姓名或別名').fill(task['name'])
        image = page.locator(f'[data-person-id="{task["personId"]}"] img')
        expect(image).to_be_visible()
        image.evaluate('image=>image.decode()')
        assert image.evaluate('image=>image.naturalWidth') > 0
        loaded.append(task['name'])
    return loaded


with sync_playwright() as playwright, TemporaryDirectory() as folder:
    profiles = [str(Path(folder) / str(i)) for i in range(5)]
    if os.getenv('WP_COVER_SKIP_LIVE') != '1':
        results = {}
        batch = [INDEX[name] for name in NAMES]
        for speed, profile in zip((10, 2), profiles):
            context, page = launch(playwright.chromium, profile)
            progress = seed(page, batch, speed)
            queue, duration = start(page, progress)
            names = display(page, queue)
            print(json.dumps({'parallel_limit': speed, 'seconds': round(duration, 1), 'displayed': names,
                              'tasks': [{k: task.get(k) for k in ('name', 'status', 'reason', 'source', 'diagnostics')}
                                        for task in queue['tasks']]}, ensure_ascii=False), flush=True)
            results[speed] = len(names), duration
            context.close()
            if speed == 10:
                assert names, '真實圖片服務未能顯示任何封面'
        print('1／2 使用相同十人比較真實來源和實測耗時', results, flush=True)
        context, page = launch(playwright.chromium, profiles[0])
        assert len(display(page, read(page))) == results[10][0]
        context.close()
        print('4 關閉瀏覽器並重新開啟後，已完成的封面仍可解碼', flush=True)

    context, page = launch(playwright.chromium, profiles[2])
    page.route('https://*.wikipedia.org/w/api.php?**', lambda route: route.fulfill(json={'query': {'pages': []}}))
    calls = []
    def limit(route):
        calls.append(route.request.url)
        route.fulfill(status=429, headers={'Access-Control-Allow-Origin': '*', 'Retry-After': '9'})
    page.route('https://commons.wikimedia.org/w/api.php?**', limit)
    page.get_by_role('button', name='批次更新人物封面', exact=True).click()
    dialog = page.get_by_role('dialog')
    dialog.get_by_label('更新範圍').select_option('TW')
    dialog.get_by_label('更新速度').select_option('20')
    dialog.get_by_role('button', name='開始更新 '+str(len(PEOPLE))+' 名人物封面').click()
    expect(page.locator('.progress-panel')).to_contain_text('暫時限制請求', timeout=15000)
    queue=read(page)
    assert len(queue['tasks']) == len(PEOPLE) > 100 and queue['adaptiveLimit'] < 20
    assert len(calls) == 1 and queue['resumeAfter'] > time.time() * 1000
    assert all(task['status'] != 'completed' for task in queue['tasks'])
    context.close()
    print(f'3 介面建立及保存 {len(PEOPLE)} 名任務，極速模式遇 429 即停止新請求並保存 Retry-After', flush=True)

    # 各階段故障均以不同紀錄分類，測試圖片使用瀏覽器產生的測試圖。
    for mode in ('search', 'image', 'storage'):
        context, page = launch(playwright.chromium, str(Path(folder) / mode))
        progress = seed(page, [INDEX['林志玲']], 10)
        png = base64.b64decode(page.evaluate("""()=>{
          const canvas=document.createElement('canvas');canvas.width=480;canvas.height=480
          canvas.getContext('2d').fillRect(20,20,110,140)
          return canvas.toDataURL().split(',')[1]
        }"""))
        host = 'https://upload.wikimedia.org/example-cover-test.png'
        def media(route):
            params = parse_qs(urlparse(route.request.url).query)
            if mode == 'search':
                route.fulfill(status=500, headers={'Access-Control-Allow-Origin': '*'})
            elif 'pageimages' in params.get('prop', [''])[0]:
                route.fulfill(json={'query': {'pages': [{'title': '林志玲', 'pageimage': 'Fixture.png',
                              'fullurl': 'https://zh.wikipedia.org/wiki/Fixture',
                              'categories': [{'title': 'Category:1974年出生'}]}]}})
            else:
                route.fulfill(json={'query': {'pages': [{'title': 'File:Fixture.png', 'imageinfo': [{
                    'mime': 'image/png', 'url': host, 'thumburl': host,
                    'descriptionurl': 'https://commons.wikimedia.org/wiki/File:Fixture.png',
                    'width': 480, 'height': 480, 'extmetadata': {'LicenseShortName': {'value': 'CC BY 4.0'}},
                }]}]}})
        page.route('https://*.wikipedia.org/w/api.php?**', media)
        page.route('https://commons.wikimedia.org/w/api.php?**', media)
        page.route(host, lambda route: route.fulfill(status=404 if mode == 'image' else 200,
                   body=b'' if mode == 'image' else png, content_type='image/png', headers={'Access-Control-Allow-Origin': '*'}))
        if mode == 'storage':
            page.evaluate("""() => {
              const put=IDBObjectStore.prototype.put
              IDBObjectStore.prototype.put=function(value,...args){
                if (this.name==='persons' && value.catalogCover) throw new DOMException('模擬容量不足','QuotaExceededError')
                return put.call(this,value,...args)
              }
            }""")
        queue, _ = start(page, progress)
        task = queue['tasks'][0]
        assert task['status'] == 'failed' and task['failure'] == mode, (mode,task)
        expect(progress).to_contain_text('成功更新 0／1')
        context.close()
    print('5 搜尋、圖片及 IndexedDB 寫入故障皆為真實失敗，成功數保持 0', flush=True)
