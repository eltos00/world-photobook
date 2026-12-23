"""以自製圖和模擬私有儲存測試分頁歸章、WebP 及閱讀器。請啟動 Vite 5306。"""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
from email.parser import BytesParser
from email.policy import default
import base64

owner='11111111-1111-4111-8111-111111111111'
bucket={}
def api(route):
    req=route.request
    path=urlparse(req.url).path
    if path.endswith('/wp_owner_status'):
        return route.fulfill(json={'is_owner':True,'has_owner':True})
    if '/wp-chapter-temp/' in path:
        key=path.split('/wp-chapter-temp/')[1]
        assert key.startswith(owner+'/') and key.endswith('.webp')
        if req.method=='POST':
            head=('Content-Type: '+req.headers['content-type']+'\r\n\r\n').encode()
            message=BytesParser(policy=default).parsebytes(head+req.post_data_buffer)
            image=list(message.iter_parts())[-1].get_payload(decode=True)
            assert image[:4]==b'RIFF' and image[8:12]==b'WEBP'
            bucket[key]=image
            return route.fulfill(json={'Key':key,'Id':'test'})
        return route.fulfill(content_type='image/webp',body=bucket[key])
    return route.fulfill(json=[])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':390,'height':860},service_workers='block',has_touch=True,is_mobile=True)
    c.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-auth',JSON.stringify({
      access_token:'test',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+7200,user:{id:'"""+owner+"""',email:'test@example.org'}}));""")
    c.route('https://*.supabase.co/**',api)
    page=c.new_page()
    page.set_default_timeout(10000)
    page.goto('http://127.0.0.1:5306/#/manga')
    page.wait_for_selector('.gallery-top')
    data=page.evaluate("""async()=>{
      const lib=await import('/src/manga/library.ts')
      const {pageLinks,asWebP}=await import('/src/manga/chapter-cache.ts')
      const book=lib.makeBook('測試漫畫')
      const url='https://reader.example/comic/4841/45331.html'
      const row=n=>({number:n,url:n===1?url:url+'#p='+n,image:'https://reader.example/'+n+'.webp'})
      const rows=pageLinks(url,[row(2),row(1),row(2),{...row(3),url:'https://reader.example/next#p=3'}])
      if(rows.map(r=>r.number).join()!= '1,2')throw Error('分頁歸章失敗')
      book.chapters=[{id:'chapter',url,title:'第01卷'}]
      book.bookmarks.chapter=1
      await lib.putBook(book)
      const canvas=document.createElement('canvas');canvas.width=300;canvas.height=420
      const png=canvas.toDataURL()
      const webp=canvas.toDataURL('image/webp')
      const blob=await (await fetch(webp)).blob()
      const same=await asWebP(blob)
      if(await same.text()!==await blob.text())throw Error('原檔變更')
      return [book.id,png,webp]
    }""")
    page.goto('http://127.0.0.1:5306/#/manga/work/'+data[0])
    page.get_by_text('收錄圖片',exact=True).click()
    dlg=page.get_by_role('dialog')
    dlg.locator('input[type=file]').set_input_files([{'name':str(i)+'.'+ext,'mimeType':'image/'+ext,'buffer':base64.b64decode(src.split(',')[1])} for i,ext,src in [(10,'webp',data[2]),(2,'png',data[1])]])
    dlg.get_by_role('checkbox').check()
    dlg.get_by_text('私人暫存 2 頁',exact=True).click()
    expect(page.get_by_text('私人 · 2 頁')).to_be_visible()
    assert len(bucket)==2 and list(bucket.values())[1]==base64.b64decode(data[2].split(',')[1])
    page.reload()
    page.get_by_role('link',name='第01卷').click()
    page.wait_for_function("document.querySelector('.page-slot img')?.naturalWidth===300")
    assert page.evaluate("""async id=>{const lib=await import('/src/manga/library.ts');const b=await lib.getBook(id);return b.chapters.length===1&&b.bookmarks.chapter===1&&b.chapters[0].cloud.count===2}""",data[0])
    c.route('https://reader.example/**',lambda r:r.fulfill(content_type='text/html',body='<div id="cp_img"><img src="'+data[1]+'"></div><a href="#p=2">下一頁</a>') if r.request.resource_type=='document' else r.fulfill(content_type='image/png',body=base64.b64decode(data[1].split(',')[1])))
    page.goto('https://reader.example/comic/4841/45331.html')
    page.evaluate("document.querySelector('img').src='/page.png'")
    page.wait_for_function("document.querySelector('img').currentSrc.startsWith('https:')&&document.querySelector('img').complete")
    script=Path('android/app/src/main/assets/chapter-pages.js').read_text()
    assert page.evaluate(script)['next'].endswith('#p=2')
    page.locator('a').click()
    assert page.evaluate(script).get('next') is None
    print('自製兩頁 WebP、排序、分頁與整章、重啟、保留書籤、模擬雲端讀寫通過')
    # 全程使用自製網頁和測試圖，攔截測試網域，不連線原站。
    image=base64.b64decode(data[2].split(',')[1])
    def fixture(r):
       if r.request.resource_type=='document':
           return r.fulfill(content_type='text/html; charset=utf-8',body="""<title>範例 第01卷</title><div>第01卷 <span id="counter">1/218P</span></div><img style="width:100%" src="/sample.webp?w=720"><footer><img src="/ad.webp"></footer>""")
       return r.fulfill(content_type='image/webp',body=image)
    page.route('https://m.manhuagui.com/**',fixture)
    page.goto('https://m.manhuagui.com/comic/4841/45331.html')
    probe=Path('android/app/src/main/assets/chapter-pages.js').read_text()
    read=Path('android/app/src/main/assets/chapter-bytes.js').read_text()
    result=page.evaluate(probe)
    assert result['total']==218 and result['next'].endswith('#p=2')
    page.evaluate(read+'("test","'+result['image']+'")')
    page.wait_for_function('window.test.state==="ok"',timeout=4000)
    assert base64.b64decode(page.evaluate("window.test.data"))==image
    page.evaluate("location.hash='p=2'")
    assert page.evaluate(probe)['state']=='waiting'
    page.evaluate("document.querySelector('#counter').innerText='2/218P'")
    assert page.evaluate(probe)['next'].endswith('#p=3')
    page.evaluate("document.querySelector('#counter').innerText='218/218P';location.hash='p=218'")
    assert not page.evaluate(probe).get('next')
    print('模擬 1/218P、原始 WebP、延遲換頁與末頁停止通過')
    # 模擬已正常解碼、稍後無法重新取得的同源圖片；不能匯出的跨來源圖必須停下。
    page.route('**/offline.webp',lambda r:r.fulfill(content_type='image/webp',body=image) if r.request.resource_type=='image' else r.abort())
    page.route('https://other.example/**',lambda r:r.fulfill(content_type='image/webp',body=image,headers={'Access-Control-Allow-Origin':'https://different.example'}))
    def check_image(url):
        page.evaluate("""async url=>{const img=document.querySelector('img');img.src=url;await img.decode()}""",url)
        page.evaluate(read+'("test",document.querySelector("img").currentSrc)')
        page.wait_for_function('window.test.state!=="pending"',timeout=4500)
        return page.evaluate('window.test.state')
    assert check_image('/offline.webp')=='ok'
    assert page.evaluate('window.test.data.length')>20
    assert check_image('https://other.example/not-readable.webp')=='pixel-denied'
    assert page.evaluate('!window.test.data')
    evidence=page.evaluate('window.test.trace')
    assert evidence['http'] is None and evidence['crossOrigin'] and evidence['visible']
    assert evidence['fetchError']=='TypeError' and evidence['canvasError']=='SecurityError'
    assert 'other.example' not in str(evidence)
    page.route('**/denied.webp',lambda r:r.fulfill(content_type='image/webp',body=image) if r.request.resource_type=='image' else r.fulfill(status=403))
    assert check_image('/denied.webp')=='http-403'
    assert page.evaluate('window.test.trace.http===403 && window.test.trace.canvas==="not_run"')
    page.route('**/private.webp',lambda r:r.fulfill(content_type='image/webp',body=image,headers={'Cache-Control':'no-store'}))
    assert check_image('/private.webp')=='restricted'
    print('已載入圖片可匯出時轉 WebP、跨來源拒絕與 no-store 停止通過')
