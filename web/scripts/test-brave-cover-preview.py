"""以同樣的 Brave 圖片 API 介面驗證封面，測試攔截所有後端請求。"""
import base64
import json
from pathlib import Path
import os
import time
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv('WP_TEST_ORIGIN', 'http://127.0.0.1:5292/').rstrip('/') + '/'
OWNER = 'cover-preview-test'
THUMB = 'https://imgs.search.brave.com/test/'
SECRET_ORIGINAL = 'https://example.org/original-photo.jpg'


def row(title, thumbnail, caption=''):
    return {'title': title, 'alt_text': caption, 'thumb_url': thumbnail,
            'image_url': SECRET_ORIGINAL, 'page_url': 'https://example.org/'+thumbnail.split('/')[-1],
            'display': False, 'engine': 'brave_images', 'width': 640, 'height': 800}


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.getenv('WP_TEST_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 412, 'height': 840}, is_mobile=True,
                              has_touch=True, service_workers='block', ignore_https_errors=True)
    session = {'access_token': 'local-fixture', 'refresh_token': 'local-fixture',
               'expires_at': int(time.time()) + 7200, 'user': {'id': OWNER, 'email': 'fixture@example.org'}}
    ctx.add_init_script(script=f"localStorage.setItem('wp-auth', JSON.stringify({session!r}));"
                               "localStorage.setItem('wp-install-done','1')")
    calls = []
    public_queries = []
    originals = []
    scenario = 'valid'
    live=json.loads(Path(os.environ['WP_LIVE_COVERS']).read_text()) if os.getenv('WP_LIVE_COVERS') else {}

    def supabase(route):
        path = urlparse(route.request.url).path
        if path.endswith('/wp_owner_status'):
            route.fulfill(json={'is_owner': True, 'has_owner': True})
        elif path.endswith('/wp-gw') and route.request.post_data_json.get('kind')=='images':
            payload = route.request.post_data_json
            calls.append(payload)
            if scenario == 'live':
                name=payload['q'].split('"')[1]
                return route.fulfill(json=live[name])
            if scenario == 'valid':
                rows = [
                    row('李佳穎與周杰倫同框', THUMB+'group', '李佳穎'),
                    row('李佳穎專訪', THUMB+'headline'),
                    row('李佳穎人物檔案', THUMB+'best', '李佳穎官方肖像'),
                    row('李佳穎官方肖像', 'https://example.org/preview-only.jpg', '李佳穎'),
                ]
                route.fulfill(json={'ok': True,'api_calls': 1,'raw':len(rows),'items':rows})
            elif scenario == 'ambiguous':
                rows = [row('李雪琴現身活動', THUMB+'wrong'), row('李雪與林志玲', THUMB+'two')]
                route.fulfill(json={'ok': True,'api_calls': 1,'raw':len(rows),'items':rows})
            else:
                route.fulfill(json={'ok':False,'api_calls':1,'switched':[{'reason':'quota','http_status':429,'message':'Brave 請求太頻繁（429）'}]})
        else:
            route.fulfill(json=[])

    def public_api(route):
        if scenario=='live': return route.continue_()
        public_queries.append(route.request.url)
        route.fulfill(json={'query': {'pages': []}})

    def original(route):
        originals.append(route.request.url)
        route.abort()

    ctx.route('https://*.supabase.co/**', supabase)
    ctx.route('https://*.wikipedia.org/w/api.php?**', public_api)
    ctx.route('https://commons.wikimedia.org/w/api.php?**', public_api)
    ctx.route(SECRET_ORIGINAL, original)
    page = ctx.new_page()
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(BASE+'#/people')
    expect(page.locator('.catalog-grid')).to_be_visible(timeout=15000)
    png = base64.b64decode(page.evaluate("""() => {
      const canvas=document.createElement('canvas')
      canvas.width=160
      canvas.height=180
      canvas.getContext('2d').fillRect(10,10,140,160)
      return canvas.toDataURL().split(',')[1]
    }"""))
    ctx.route(THUMB+'**', lambda route: route.fulfill(body=png, content_type='image/png'))

    def search(name):
        page.get_by_role('textbox', name='搜尋姓名或別名').fill(name)
        card = page.locator('.person-card').filter(has_text=name)
        card.locator('.cover').click(button='right')
        page.get_by_role('button', name='更新人物封面', exact=True).click()
        page.get_by_role('button', name='開始更新 1 名人物封面', exact=True).click()
        return card

    card = search('李佳穎')
    expect(card.locator('img')).to_have_attribute('src', THUMB+'best')
    expect(card.get_by_text('參考封面', exact=True)).to_be_visible()
    expect(card.get_by_text('0 張', exact=True)).to_be_visible()
    assert calls[0]['kind']=='images' and calls[0]['prefer']=='brave'
    assert calls[0]['maxCalls']==1 and calls[0]['count']==20 and '李佳穎' in calls[0]['q']
    assert not originals and not public_queries
    page.reload()
    expect(card.locator('img')).to_have_attribute('src', THUMB+'best')
    stored = page.evaluate(f"""() => new Promise(resolve=>{{
      const req=indexedDB.open('wp-people-catalog-{OWNER}')
      req.onsuccess=()=>{{
        const get=req.result.transaction('persons').objectStore('persons').getAll()
        get.onsuccess=()=>resolve(get.result.find(person=>person.name==='李佳穎').catalogCover)
      }}
    }})""")
    assert stored['coverMatchStatus']=='probable' and not stored['image']['display']
    assert SECRET_ORIGINAL not in str(stored) and not stored.get('thumbnails')
    print('1 Brave 優先，選用有標題及圖片說明的縮圖，重新整理後仍顯示，原圖未請求或保存', flush=True)

    scenario = 'ambiguous'
    card = search('李雪')
    expect(page.locator('.progress-panel')).to_contain_text('成功更新 0／1', timeout=10000)
    expect(page.locator('.progress-panel')).to_contain_text('本批沒有成功更新的封面')
    expect(card.locator('img')).to_have_count(0)
    assert len(public_queries) >= 2
    print('2 多人同框與相近姓名不套用，改查公開備援來源', flush=True)

    scenario = 'quota'
    public_before = len(public_queries)
    search('李亮瑾')
    expect(page.locator('.progress-panel')).to_contain_text('Brave 已達速率或額度限制', timeout=10000)
    expect(page.locator('.progress-panel')).to_contain_text('已暫停')
    assert len(public_queries) == public_before and len(calls)==3
    print('3 Brave 回報 429 後暫停，未向其他來源發出額外請求', flush=True)

    if live:
        scenario='live'
        names=set(live)
        data=Path(__file__).resolve().parents[1] / 'public/data/persons/taiwan.json'
        people=[person for person in json.loads(data.read_text()) if person['name'] in names]
        tasks=[{'personId':person['id'],'name':person['name'],'attempts':0,'status':'pending'} for person in people]
        queue={'id':'active','generation':'production-cover-check','state':'paused','tasks':tasks,'concurrency':5,
               'refreshAuto':True,'skipHidden':True,'provider':'union'}
        page.evaluate(f"""data=>new Promise(resolve=>{{
          const req=indexedDB.open('wp-people-catalog-{OWNER}')
          req.onsuccess=()=>{{
            const tx=req.result.transaction('cover_queues','readwrite')
            tx.objectStore('cover_queues').put(data)
            tx.oncomplete=()=>{{req.result.close();resolve()}}
          }}
        }})""",queue)
        page.reload()
        progress=page.locator('.progress-panel')
        progress.locator('summary').first.click()
        progress.get_by_role('button',name='繼續',exact=True).click()
        expect(progress.locator('summary').first).to_contain_text('100%',timeout=55000)
        page.reload()
        outcomes=page.evaluate(f"""()=>new Promise(resolve=>{{
          const req=indexedDB.open('wp-people-catalog-{OWNER}')
          req.onsuccess=()=>{{
            const result=req.result.transaction('cover_queues').objectStore('cover_queues').get('active')
            result.onsuccess=()=>resolve(result.result.tasks)
          }}
        }})""")
        for task in outcomes:
            if task['status']=='completed':
                page.get_by_role('textbox',name='搜尋姓名或別名').fill(task['name'])
                cover=page.locator(f'.person-card[data-person-id="{task["personId"]}"] img')
                expect(cover).to_be_visible(timeout=8000)
                assert cover.evaluate('async image=>{await image.decode();return image.naturalWidth}')>0
            print('正式封面',task['name'],task['status'],task.get('reason',''),flush=True)
    browser.close()
