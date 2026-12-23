"""Vite 5306，模擬原生橋接與跨來源拒絕，不連線至漫畫網站。"""
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

owner='11111111-1111-4111-8111-111111111111'
def api(route):
    if urlparse(route.request.url).path.endswith('/wp_owner_status'):
        return route.fulfill(json={'is_owner':True,'has_owner':True})
    assert '/wp-chapter-temp/' not in route.request.url
    return route.fulfill(json=[])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    c=b.new_context(viewport={'width':390,'height':860},service_workers='block',has_touch=True,is_mobile=True)
    c.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-auth',JSON.stringify({
      access_token:'test',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+7200,user:{id:'"""+owner+"""',email:'test@example.org'}}));""")
    c.route('https://*.supabase.co/**',api)
    c.add_init_script("""window.androidBridge={};window.opened=[];window.Capacitor={
       PluginHeaders:[{name:'Photobook',methods:['session','beginShare','exportChunk','positions','info','chapterPart','openManga','immersive','mangaControls'].map(name=>({name,rtype:'promise'}))}],
       nativePromise:async (plugin,method,args)=>{
         if(method==='session')return {value:localStorage.getItem('wp-auth')}
         if(method==='info')return {version:'9.1.7',android:'15',webView:'137.0',commit:'fixture'}
         if(method==='beginShare'){window.sent='';return {id:'mock'}}
         if(method==='exportChunk'){window.sent+=atob(args.data);return {}}
         if(method==='openManga'){
           if(!args.autoPages)throw Error('expected automatic reading')
           window.opened.push(args.url)
           return {capture:{number:1,total:218,captured:0,state:'pixel-denied',diagnostic:{imageReads:1,last:{visible:true,fetch:'request',fetchError:'TypeError',canvasError:'SecurityError',http:null,source:'https://secret.example/?token=no-leak',canvas:'failed'}}}}
         }
         if(method==='chapterPart')return args.clear?{}:{bytes:window.image,last:true}
         return {}
       }}""")
    page=c.new_page()

    page.set_default_timeout(10000)
    page.goto('http://127.0.0.1:5306/#/manga')
    page.wait_for_selector('.gallery-top')
    data=page.evaluate("""async()=>{
      const lib=await import('/src/manga/library.ts')
      const book=lib.makeBook('測試漫畫')
      book.chapters=[{id:'chapter',url:'https://reader.example/volume',title:'第01卷'}]
      await lib.putBook(book)
      return book.id
    }""")
    page.goto('http://127.0.0.1:5306/#/manga/work/'+data)
    page.get_by_text('一鍵更新所有章節圖片',exact=True).click()
    page.get_by_text('確認有權暫存，開始自動收錄',exact=True).click()

    expect(page.get_by_text('複製 JSON')).to_be_visible(timeout=15000)
    assert page.evaluate("window.opened.length===1")
    page.get_by_text('分享 JSON',exact=True).click()
    page.wait_for_function('window.sent?.length>5')
    assert page.evaluate('''()=>{
      const report=JSON.parse(new TextDecoder().decode(Uint8Array.from(window.sent,c=>c.charCodeAt(0))))
      return report.finalStatus==='failed'&&report.appVersion==='9.1.7'&&report.imageCollection[0].last.http===null&&report.imageCollection[0].storage.step==='not_run'&&!window.sent.includes('no-leak')
    }''')
    page.get_by_text('查看本次診斷').click()
    expect(page.get_by_text('原圖 TypeError · 畫布 SecurityError',exact=False)).to_be_visible()
    page.reload()
    page.get_by_role('button',name='作品同步紀錄').click()
    expect(page.get_by_text('原圖 TypeError · 畫布 SecurityError',exact=False)).to_be_visible()
    print('自動產生失敗報告、未知 HTTP、JSON 分享、隱私清理及重開通過')
