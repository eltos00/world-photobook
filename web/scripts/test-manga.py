"""漫畫閱讀器驗收，自製三章各 20 頁與本機來源回應。"""
import base64
import os
from io import BytesIO
from zipfile import ZIP_DEFLATED, ZipFile
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

BASE=os.environ.get('WP_TEST_ORIGIN','http://127.0.0.1:5306/').rstrip('/')+'/'
SOURCE='https://manga-fixture.example'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--ignore-certificate-errors'])
    ctx=browser.new_context(viewport={'width':420,'height':933},is_mobile=True,has_touch=True,service_workers='block')
    ctx.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-auth',JSON.stringify({
      access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+7200,user:{id:'manga-test',email:'check@example.org'}}));""")
    def api(route):
        path=urlparse(route.request.url).path
        if path.endswith('/wp_owner_status'): return route.fulfill(json={'is_owner':True,'has_owner':True})
        if path.endswith('/wp_meta_counts'): return route.fulfill(json={})
        if path.endswith('/wp_search'): return route.fulfill(json={'items':[],'total':0})
        return route.fulfill(json=[])
    ctx.route('https://*.supabase.co/**',api)
    page=ctx.new_page()
    page.set_default_timeout(11000)
    page.goto(BASE+'#/manga')
    expect(page.get_by_role('heading',name='漫畫',exact=True)).to_be_visible()
    bar=page.locator('.site-bottom')
    expect(bar.get_by_role('link')).to_have_text(['首頁','探索','人物','相簿','漫畫','收藏'])
    expect(page.locator('.gallery-top').get_by_role('link',name='設定',exact=True)).to_be_visible()
    page.get_by_role('button',name='漫畫來源',exact=True).click()
    expect(page.get_by_text('尚無漫畫來源',exact=False)).to_be_visible()
    payloads=page.evaluate("""()=>{
      const image=document.createElement('canvas');image.width=360;image.height=520;
      const g=image.getContext('2d');
      return Array.from({length:20},(_,i)=>{
        g.fillStyle='#efe3be';g.fillRect(0,0,360,520);
        g.strokeStyle='#504475';g.lineWidth=3;g.strokeRect(14,14,332,222);g.strokeRect(14,250,332,256);
        g.fillStyle='#443b6f';g.fillRect(15,15,330,220);
        g.fillStyle='#f5c579';g.beginPath();g.arc(252,80+i,38,0,Math.PI*2);g.fill();
        g.fillStyle='#8583a9';g.beginPath();g.moveTo(16,219);g.lineTo(123,115);g.lineTo(192,210);g.lineTo(279,160);g.lineTo(344,223);g.fill();
        g.fillStyle='#312c3e';g.font='bold 24px sans-serif';g.fillText('想像島的航行',28,303);g.font='16px sans-serif';g.fillText('我沿著月光找到回家的路。',28,344);
        g.fillText('P. '+(i+1),292,481);
        return image.toDataURL().split(',')[1]
      });
    }""")
    images=[base64.b64decode(x) for x in payloads]
    files=[{'name':f'{i}.png','mimeType':'image/png','buffer':images[i-1]} for i in [1,10,*range(2,10),*range(11,21)]]
    def fixture(route):
        path=urlparse(route.request.url).path
        headers={'Access-Control-Allow-Origin':'*'}
        if path=='/catalog':
            return route.fulfill(headers=headers,json={'format':'wp-manga-v1','works':[{'id':'demo','title':'授權來源漫畫','author':'測試作者',
                'license':'https://creativecommons.org/publicdomain/zero/1.0/','displayAllowed':True,'cover':'/one.png',
                'chapters':[{'id':'ch1','title':'授權章節','pages':['/one.png','/two.png'],'url':'/read','date':'2026-12-11'}]}]})
        if path.endswith('.png'): return route.fulfill(headers=headers,body=images[0],content_type='image/png')
        return route.fulfill(status=403,body='Restricted')
    ctx.route(SOURCE+'/**',fixture)
    def add_source(name,url):
        page.get_by_role('button',name='新增來源').click()
        page.get_by_label('來源網址').fill(url)
        page.get_by_label('自訂網站名稱').fill(name)
        page.get_by_role('button',name='保存來源').click()
        expect(page.get_by_text(name,exact=True)).to_be_visible()
    add_source('可讀測試來源',SOURCE+'/catalog')
    add_source('原站書籤來源',SOURCE+'/blocked')
    page.reload()
    page.get_by_role('button',name='漫畫來源',exact=True).click()
    blocked=page.locator('.entry').filter(has_text='原站書籤來源')
    expect(blocked.get_by_role('link',name='開啟原站',exact=False)).to_have_attribute('href',SOURCE+'/blocked')
    blocked.get_by_role('button',name='重新檢查').click()
    expect(blocked.get_by_text('模式 C')).to_be_visible()
    page.get_by_role('button',name='漫畫搜尋',exact=True).click()
    page.get_by_label('搜尋漫畫').fill('授权来源漫画')
    page.get_by_role('button',name='搜尋',exact=True).click()
    page.get_by_role('button',name='加入書架',exact=True).click()
    cover=page.get_by_label('授權來源漫畫',exact=True)
    expect(cover).to_be_visible()
    cover.click()
    page.get_by_role('link',name='授權章節',exact=True).click()
    expect(page.get_by_label('目前頁碼')).to_have_text('1 / 2')
    expect(page.get_by_role('img',name='第 1 頁')).to_be_visible()
    page.get_by_role('button',name='返回作品').click()
    page.goto(BASE+'#/manga')
    print('漫畫導覽、空白來源、持久保存、來源搜尋及原站備援通過',flush=True)

    page.get_by_role('button',name='匯入本機漫畫').click()
    page.get_by_label('作品名稱').fill('想像島')
    page.get_by_label('章節名稱').fill('第一章')
    page.get_by_label('漫畫檔案').set_input_files(files)
    page.get_by_role('button',name='建立漫畫').click()
    expect(page.get_by_role('heading',name='想像島')).to_be_visible(timeout=25000)
    for title in ('第二章','第三章'):
        page.get_by_role('button',name='匯入本機章節').click()
        page.get_by_label('章節名稱').fill(title)
        page.get_by_label('漫畫檔案').set_input_files(files)
        page.get_by_role('button',name='匯入章節').click()
        expect(page.get_by_role('link',name=title,exact=True)).to_be_visible(timeout=25000)
    expect(page.get_by_text('20 頁',exact=True)).to_have_count(3)
    work_url=page.url
    page.get_by_role('link',name='第一章',exact=True).click()
    strip=page.get_by_label('漫畫閱讀器')
    counter=page.get_by_label('目前頁碼')
    expect(counter).to_have_text('1 / 20')
    expect(page.locator('.site-bottom')).to_have_count(0)
    expect(page.get_by_role('img',name='第 1 頁')).to_be_visible()
    def swp(left,right):
        page.mouse.move(left,420)
        page.mouse.down()
        page.mouse.move(right,420,steps=8)
        page.mouse.up()
    swp(80,340)
    expect(counter).to_have_text('2 / 20')
    def mode(name):
        page.get_by_role('button',name='閱讀設定').click()
        page.get_by_label('閱讀方式').select_option(label=name)
        dialog=page.get_by_role('dialog',name='閱讀設定')
        dialog.get_by_role('button',name='關閉').click()
        expect(dialog).to_have_count(0)
    mode('左至右')
    swp(340,80)
    expect(counter).to_have_text('3 / 20')
    mode('雙頁')
    expect(page.locator('.spread img')).to_have_count(2)
    page.get_by_role('button',name='下一頁').click()
    expect(counter).to_have_text('5 / 20')
    mode('垂直連續')
    page.locator('.stage').evaluate("(el)=>{el.scrollTop=el.querySelector('[data-page=\"7\"]').offsetTop+4;}")
    expect(counter).to_have_text('8 / 20')
    assert page.locator('.strip img').count()<=8
    page.reload()
    expect(counter).to_have_text('8 / 20')
    mode('右至左')
    print('三章 60 頁、自然排序、右至左、左至右、雙頁、垂直分段與重整續讀通過',flush=True)
    cdp=ctx.new_cdp_session(page)
    for event, spread in [('touchStart',30),*[('touchMove',i) for i in range(40,105,10)],('touchEnd',0)]:
        points=[] if event=='touchEnd' else [{'x':210-spread,'y':370,'id':1},{'x':210+spread,'y':370,'id':2}]
        cdp.send('Input.dispatchTouchEvent',{'type':event,'touchPoints':points})
    page.wait_for_function("document.querySelector('.stage').classList.contains('zoomed')")
    swp(85,334)
    expect(counter).to_have_text('8 / 20')
    page.keyboard.press('h')
    expect(page.get_by_role('button',name='章節目錄')).to_be_hidden()
    expect(counter).to_be_visible()
    shot=os.environ.get('WP_MANGA_SCREENSHOT')
    if shot:
        page.keyboard.press('h')
        page.get_by_role('button',name='下一頁').click()
        expect(page.locator('.spread img')).to_be_visible()
        page.screenshot(path=shot,animations='disabled')
    else: page.keyboard.press('h')
    page.get_by_role('button',name='下一章').click()
    expect(counter).to_have_text('1 / 20')
    expect(page.locator('.toolbar.top')).to_contain_text('第二章')
    page.go_back()
    expect(page).to_have_url(work_url)
    expect(page.get_by_role('heading',name='想像島')).to_be_visible()
    page.get_by_role('link',name='第二章',exact=True).click()
    page.get_by_role('button',name='章節目錄').click()
    page.get_by_role('dialog',name='章節目錄').get_by_role('button',name='第三章').click()
    expect(page.locator('.toolbar.top')).to_contain_text('第三章')
    print('雙指縮放與拖曳、沉浸、下一章、章節目錄及瀏覽器返回通過',flush=True)
    page.goto(BASE+'#/manga')
    cover=page.get_by_label('想像島',exact=True)
    cover.scroll_into_view_if_needed()
    box=cover.bounding_box()
    point={'x':box['x']+15,'y':box['y']+20,'id':1}
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[point]})
    expect(page.get_by_role('dialog',name='書架管理')).to_be_visible()
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    page.get_by_role('button',name='批次選取').click()
    page.get_by_role('button',name='加到最愛').click()
    page.get_by_label('書架篩選').select_option('favorite')
    expect(cover).to_be_visible()
    page.get_by_role('button',name='漫畫設定').click()
    page.get_by_label('書架排列').select_option('list')
    page.get_by_role('button',name='清除漫畫快取').click()
    page.reload()
    expect(page.locator('.shelf')).to_have_class('shelf layout-list')
    expect(page.get_by_label('想像島',exact=True)).to_be_visible()
    print('長按批次最愛、版面記憶與快取清除保持書架資料',flush=True)
    buffer=BytesIO()
    with ZipFile(buffer,'w',ZIP_DEFLATED) as archive:
        archive.writestr('10.png',images[9])
        archive.writestr('2.png',images[1])
        archive.writestr('1.png',images[0])
    page.get_by_role('button',name='匯入本機漫畫').click()
    page.get_by_label('作品名稱').fill('單本 CBZ')
    page.get_by_label('漫畫檔案').set_input_files({'name':'讀本.cbz','mimeType':'application/zip','buffer':buffer.getvalue()})
    page.get_by_role('button',name='建立漫畫').click()
    expect(page.get_by_role('heading',name='單本 CBZ')).to_be_visible()
    expect(page.get_by_text('3 頁',exact=True)).to_be_visible()
    print('CBZ 直接從漫畫分頁匯入並建立章節',flush=True)
