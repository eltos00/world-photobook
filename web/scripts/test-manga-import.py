"""Mobile URL import, incremental sync, and an optional real saved-page check."""
import base64
import os
import re
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get('WP_TEST_ORIGIN', 'http://127.0.0.1:5307/').rstrip('/') + '/'
SOURCE = 'https://manga-import-fixture.example'
KINGDOM = 'https://www.manhuaren.com/manhua-wangzhetianxia/'
ARTIFACTS = os.environ.get('WP_TEST_ARTIFACTS')

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox', '--ignore-certificate-errors'])
    ctx = browser.new_context(viewport={'width': 420, 'height': 933}, is_mobile=True, has_touch=True, service_workers='block')
    ctx.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-auth',JSON.stringify({
      access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+7200,user:{id:'manga-test',email:'check@example.org'}}));""")

    def api(route):
        if urlparse(route.request.url).path.endswith('/wp_owner_status'):
            return route.fulfill(json={'is_owner': True, 'has_owner': True})
        return route.fulfill(json=[])

    ctx.route('https://*.supabase.co/**', api)
    page = ctx.new_page()
    page.set_default_timeout(12000)
    page.goto(BASE + '#/manga')
    png = base64.b64decode(page.evaluate("""() => {
      const canvas=document.createElement('canvas');canvas.width=240;canvas.height=360;
      const paint=canvas.getContext('2d');paint.fillStyle='#47335f';paint.fillRect(0,0,240,360);
      paint.fillStyle='#eac079';paint.font='26px sans-serif';paint.fillText('星橋漫遊',20,80);
      return canvas.toDataURL().split(',')[1];
    }"""))
    extra = False

    def fixture(route):
        path = urlparse(route.request.url).path
        headers = {'Access-Control-Allow-Origin': '*'}
        if path.endswith('.png'):
            return route.fulfill(headers=headers, content_type='image/png', body=png)
        if path != '/work':
            return route.fulfill(status=404, headers=headers)
        chapters = [{'id': f'ch{i}', 'title': f'第{i}話', 'kind': 'serial',
                     'url': f'/read/ch{i}', 'pages': ['/page1.png', '/page2.png']}
                    for i in range(1, 3 + int(extra))]
        chapters.append({'id': 'extra1', 'title': '番外篇', 'kind': 'extra', 'url': '/read/special'})
        return route.fulfill(headers=headers, json={'format': 'wp-manga-v1', 'works': [{
            'id': 'story', 'title': '星橋漫遊', 'author': '測試作者', 'description': '自行建立的授權測試漫畫。',
            'genres': ['冒險', '科幻'], 'status': '連載中', 'url': '/work', 'dateModified': '2026-12-12',
            'cover': '/cover.png', 'displayAllowed': True, 'license': 'https://creativecommons.org/publicdomain/zero/1.0/',
            'latestTitle': '第3話' if extra else '第2話', 'chapters': chapters}]})

    ctx.route(SOURCE + '/**', fixture)

    def preview(url):
        page.get_by_role('button', name='從網址加入漫畫').click()
        page.get_by_label('漫畫作品網址').fill(url)
        page.get_by_role('button', name='取得作品預覽').click()

    preview(SOURCE + '/work?utm_source=test')
    expect(page.get_by_role('region', name='作品預覽')).to_contain_text('已取得 3 章')
    expect(page.get_by_role('img', name='作品封面')).to_be_visible()
    assert page.get_by_role('img', name='作品封面').evaluate('(image) => image.decode().then(() => image.naturalWidth)') == 240
    page.get_by_label('自訂書架名稱').fill('我的星橋')
    page.get_by_role('button', name='加入書架', exact=True).click()
    expect(page.get_by_role('heading', name='我的星橋')).to_be_visible()
    expect(page.get_by_text('冒險、科幻')).to_be_visible()
    grid = page.locator('.chapter-grid')
    expect(grid.locator('.chapter')).to_have_count(3)
    assert len(grid.evaluate("(el) => getComputedStyle(el).gridTemplateColumns.split(' ')")) == 3
    page.get_by_role('button', name='番外', exact=True).click()
    expect(grid.get_by_role('link', name='番外篇')).to_have_attribute('href', SOURCE + '/read/special')
    page.get_by_role('button', name='連載', exact=True).click()
    page.get_by_label('搜尋話數或章名').fill('1')
    expect(grid.locator('.chapter')).to_have_count(1)
    page.get_by_label('搜尋話數或章名').fill('')
    page.get_by_text('話數區間', exact=True).click()
    page.get_by_label('起始話數').fill('2')
    expect(grid.locator('.chapter')).to_have_count(1)
    page.get_by_label('起始話數').fill('')
    page.get_by_label('章節排序').select_option('asc')
    expect(grid.get_by_role('link').first).to_have_text('第1話')
    page.get_by_role('link', name='第1話', exact=True).click()
    expect(page.get_by_label('目前頁碼')).to_have_text('1 / 2')
    page.get_by_role('button', name='下一頁', exact=True).click()
    expect(page.get_by_label('目前頁碼')).to_have_text('2 / 2')
    page.get_by_role('button', name='返回作品').click()
    page.get_by_label('自訂漫畫封面').set_input_files({'name': 'custom.png', 'mimeType': 'image/png', 'buffer': png})
    expect(page.get_by_role('img', name='我的星橋 封面')).to_have_attribute('src', re.compile('^blob:'))
    extra = True
    # A fresh document clears the source service's 30s request cache.
    page.reload()
    page.get_by_role('button', name='同步作品資料').click()
    expect(page.get_by_text('同步完成 · 來源提供 4 章 · 新增 1 章')).to_be_visible()
    expect(page.get_by_role('heading', name='我的星橋')).to_be_visible()
    expect(page.get_by_role('img', name='我的星橋 封面')).to_have_attribute('src', re.compile('^blob:'))
    page.get_by_role('button', name='同步章節').click()
    expect(page.get_by_text('同步完成 · 來源提供 4 章 · 新增 0 章')).to_be_visible()
    page.get_by_role('button', name='最近閱讀').click()
    expect(grid.locator('.chapter.current')).to_contain_text('第1話')
    page.get_by_role('button', name='繼續閱讀').click()
    expect(page.get_by_label('目前頁碼')).to_have_text('2 / 2')
    page.get_by_role('button', name='返回作品').click()
    if ARTIFACTS:
        page.evaluate('window.scrollTo(0, 0)')
        page.screenshot(path=f'{ARTIFACTS}/manga-authorized-import-mobile.png', full_page=True)
    page.goto(BASE + '#/manga')
    page.get_by_role('button', name='檢查漫畫更新').click()
    expect(page.get_by_text('同步完成 1 部 · 新增 0 章')).to_be_visible()
    bottom = page.locator('.site-bottom')
    expect(bottom.get_by_role('link')).to_have_text(['首頁', '探索', '人物', '相簿', '漫畫', '收藏'])
    for tab, route in [('相簿', '#/browse'), ('人物', '#/people'), ('收藏', '#/favorites')]:
        bottom.get_by_role('link', name=tab, exact=True).click()
        expect(page).to_have_url(re.compile(re.escape(route)+r'$'))
    expect(page.locator('.gallery-top').get_by_role('link', name='設定', exact=True)).to_be_visible()
    print('PASS authorized URLs: preview fields and decoded cover, filters, 3-column layout, new chapter, idempotence, manual cover/name, pending read positions')

    saved_html = os.environ.get('WP_MANHUAREN_HTML')
    if saved_html:
        page.goto(BASE + '#/manga')
        preview(KINGDOM + '?from=%-list%2f')
        expect(page.get_by_text(re.compile('無法跨網域讀取原站資料|讀取原站逾時'))).to_be_visible(timeout=12000)
        expect(page.get_by_role('link', name='開啟原站')).to_have_attribute('href', KINGDOM + '?from=%-list%2f')
        page.get_by_label('作品名稱（選填）').fill('王者天下（書架自訂）')
        page.get_by_role('button', name='儲存原站書籤').click()
        expect(page.get_by_text('尚未取得章節', exact=False)).to_be_visible()
        work_route = page.url
        page.get_by_role('button', name='補充作品資料').click()
        page.get_by_label('從已儲存的作品網頁同步（HTML）').set_input_files(saved_html)
        expect(page.get_by_text('原泰久', exact=True)).to_be_visible()
        expect(page.get_by_text('來源有封面，尚未確認展示授權', exact=False)).to_be_visible()
        expect(page.get_by_role('heading', name='王者天下（書架自訂）')).to_be_visible()
        count_result = page.get_by_text('同步完成 · 來源提供', exact=False)
        print('PASS real public saved HTML:', count_result.inner_text())
        expect(page.get_by_role('link', name='第897话 ↗')).to_have_attribute('href', 'https://www.manhuaren.com/m1867733/')
        page.get_by_role('button', name='展開全部章節', exact=False).click()
        expect(grid.locator('.chapter')).to_have_count(60)
        page.get_by_role('button', name='下一段').click()
        expect(grid.locator('.chapter')).to_have_count(60)
        page.get_by_label('搜尋話數或章名').fill('897')
        expect(grid.locator('.chapter')).to_have_count(1)
        page.get_by_role('button', name='批次標記').click()
        page.get_by_role('button', name='全選篩選結果').click()
        page.get_by_role('button', name='標記已讀', exact=True).click()
        page.get_by_role('button', name='取消批次').click()
        page.get_by_label('僅顯示未讀').check()
        expect(grid.locator('.chapter')).to_have_count(0)
        page.reload()
        assert page.url == work_route
        expect(page.get_by_role('link', name='第897话 ↗')).to_have_attribute('href', 'https://www.manhuaren.com/m1867733/')
        expect(grid.locator('.chapter.read')).to_contain_text('第897话')
        if ARTIFACTS:
            page.evaluate('window.scrollTo(0, 0)')
            page.screenshot(path=f'{ARTIFACTS}/manga-kingdom-catalog-mobile.png', full_page=True)
        print('PASS real public saved HTML: normal browsing respects CORS, existing bookmark enriched, no restricted cover, chapters/links, staged display, persisted read marker')
    browser.close()
