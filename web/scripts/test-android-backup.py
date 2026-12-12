"""驗證 PWA ZIP 與 Blob round-trip，以及合併保留裝置現有資料。"""
import os
import re
from playwright.sync_api import expect, sync_playwright

base=os.environ.get('WP_TEST_ORIGIN','http://127.0.0.1:5320/').rstrip('/')+'/'
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    original=browser.new_context(accept_downloads=True,service_workers='block')
    original.add_init_script("localStorage.setItem('wp-install-done','1')")
    page=original.new_page()
    page.goto(base+'#/backup')
    expect(page.get_by_role('heading',name='備份與移轉')).to_be_visible()
    page.evaluate("""async()=>{
      localStorage.setItem('wp-auth','TEST-SESSION-EXCLUDED');
      localStorage.setItem('wp-theme','blackgold');
      const open=indexedDB.open('wp-manga-library',2);
      open.onupgradeneeded=()=>['books','sources','pages','cache','sync-diagnostics'].forEach(name=>open.result.createObjectStore(name));
      const db=await new Promise(resolve=>open.onsuccess=()=>resolve(open.result));
      const tx=db.transaction(['books','pages'],'readwrite');
      tx.objectStore('books').put({id:'book',title:'保留章節與書籤',progress:{page:6}},'book');
      tx.objectStore('pages').put(new Blob(['測試漫畫影像'],{type:'image/png'}),['book','chapter',0]);
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    }""")
    page.evaluate("""async () => {
      const request=indexedDB.open('wp-people-catalog-12345678-1234-1234-1234-123456789012',5);
      request.onupgradeneeded=()=>request.result.createObjectStore('persons');
      const db=await new Promise(resolve=>request.onsuccess=()=>resolve(request.result));
      const tx=db.transaction('persons','readwrite');
      tx.objectStore('persons').put({title:'PRIVATE OTHER ACCOUNT'},'stored');
      await new Promise(resolve=>tx.oncomplete=resolve);
      db.close();
    }""")
    with page.expect_download() as download:
        page.get_by_role('button',name='匯出備份 ZIP').click()
    assert download.value.suggested_filename.endswith('.zip')
    data=open(download.value.path(),'rb').read()
    import io
    import zipfile
    assert b'PRIVATE OTHER ACCOUNT' not in zipfile.ZipFile(io.BytesIO(data)).read('manifest.json')
    target=browser.new_context(service_workers='block')
    target.add_init_script("localStorage.setItem('wp-install-done','1')")
    app=target.new_page()
    app.goto(base+'#/backup')
    app.get_by_label('選取備份 ZIP').set_input_files({'name':'backup.zip','mimeType':'application/zip','buffer':data})
    expect(app.get_by_text(re.compile(r"版本 1 · \d+ 個資料庫 · 2 筆資料 · 1 項設定"))).to_be_visible()
    app.get_by_role('button',name='確認合併還原').click()
    expect(app.get_by_text('已還原 3 筆 · 保留 0 筆既有資料')).to_be_visible()
    actual=app.evaluate("""async()=>{
      const open=indexedDB.open('wp-manga-library');
      const db=await new Promise(r=>open.onsuccess=()=>r(open.result));
      const tx=db.transaction(['books','pages']);
      const get=request=>new Promise(r=>request.onsuccess=()=>r(request.result));
      const [book, image]=await Promise.all([get(tx.objectStore('books').get('book')),
        get(tx.objectStore('pages').get(['book','chapter',0]))]);
      db.close();
      return {title:book.title,page:book.progress.page,blob:await image.text(),session:localStorage.getItem('wp-auth')};
    }""")
    assert actual=={'title':'保留章節與書籤','page':6,'blob':'測試漫畫影像','session':None}, actual
    app.get_by_label('選取備份 ZIP').set_input_files({'name':'backup.zip','mimeType':'application/zip','buffer':data})
    app.get_by_role('button',name='確認合併還原').click()
    expect(app.get_by_text('已還原 0 筆 · 保留 3 筆既有資料')).to_be_visible()
    print('PASS PWA archive, browser-to-browser restore, Blob bytes, session exclusion, merge preserves existing data')
    browser.close()
