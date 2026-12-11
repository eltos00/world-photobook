"""驗證 PDF、ZIP／CBZ、混合資料夾、舊相簿跟原檔下載。"""
import base64
from io import BytesIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5303/").rstrip("/") + "/"


def sample_pdf():
    # 固定的小型 PDF，兩頁各有不同純色背景及文字；測試不依賴本機 PDF 套件。
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
    ]
    for color, label in [("1 0 0", "First"), ("0 0 1", "Second")]:
        stream = f"{color} rg 0 0 300 400 re f\n1 1 1 rg BT /F1 24 Tf 30 30 Td ({label}) Tj ET"
        objects.append(f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream")
    objects.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    header = b"%PDF-1.4\n"
    offsets = [0]
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(header))
        header += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    table = f"xref\n0 {len(offsets)}\n0000000000 65535 f \n" + "".join(f"{pos:010d} 00000 n \n" for pos in offsets[1:])
    return header + (table + f"trailer\n<< /Root 1 0 R /Size {len(offsets)} >>\nstartxref\n{len(header)}\n%%EOF\n").encode()


def make_zip(members):
    sink = BytesIO()
    with ZipFile(sink, "w", ZIP_DEFLATED) as output:
        for name, content in members:
            output.writestr(name, content)
    return sink.getvalue()


def payload(name, mime, content):
    return {"name": name, "mimeType": mime, "buffer": content}


def sample_image(page):
    return base64.b64decode(page.evaluate("""()=>{
      const c=document.createElement('canvas');c.width=32;c.height=24;
      const ctx=c.getContext('2d');ctx.fillStyle='#22bb55';ctx.fillRect(0,0,32,24);
      return c.toDataURL().split(',')[1]
    }"""))


def import_files(page, label, files):
    page.goto(BASE + "#/device-albums")
    page.get_by_role("button", name="從裝置匯入相簿").click()
    page.get_by_label(label, exact=True).set_input_files(files)
    page.get_by_role("button", name="建立相簿").click()


def pixel(image):
    return image.evaluate("""async img=>{
      await img.decode();
      const c=document.createElement('canvas');c.width=c.height=1;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0,1,1);
      return [...ctx.getImageData(0,0,1,1).data].slice(0,3)
    }""")


with sync_playwright() as playwright, TemporaryDirectory() as temp:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox", "--ignore-certificate-errors"])
    context = browser.new_context(viewport={"width":420,"height":933}, is_mobile=True, has_touch=True, service_workers="block")
    context.add_init_script("localStorage.setItem('wp-install-done','1')")
    context.route("https://*.supabase.co/**", lambda route: route.fulfill(json=[]))
    page = context.new_page()
    page.goto(BASE+"#/people")
    photo = sample_image(page)
    pdf = sample_pdf()

    # 模擬已使用 V8.0.50 的裝置。更新後原有照片仍可顯示。
    page.evaluate("""async base64 => {
      const image=await(await fetch('data:image/png;base64,'+base64)).blob();
      await new Promise((resolve,reject)=>{
        const r=indexedDB.open('wp-device-albums',1);
        r.onupgradeneeded=()=>{
          r.result.createObjectStore('albums',{keyPath:'id'}).createIndex('owner','owner');
          r.result.createObjectStore('photos',{keyPath:['albumId','index']});
          r.result.createObjectStore('covers');
        };
        r.onerror=()=>reject(r.error);
        r.onsuccess=()=>{
          const db=r.result,tx=db.transaction(['albums','photos'],'readwrite');
          tx.objectStore('albums').add({id:'legacy-album',owner:'guest',title:'既有相簿',count:1,cover:image,created:0});
          tx.objectStore('photos').add({albumId:'legacy-album',index:0,name:'舊圖.png',original:new File([image],'舊圖.png',{type:image.type}),thumbnail:image,width:32,height:24});
          tx.oncomplete=()=>{db.close();resolve()};
          tx.onabort=()=>reject(tx.error);
        };
      });
    }""", base64.b64encode(photo).decode())
    page.goto(BASE+"#/device-albums/legacy-album")
    expect(page.get_by_role("heading",name="既有相簿")).to_be_visible()
    assert pixel(page.get_by_role("img",name="舊圖.png"))[1]>120
    print("舊版 IndexedDB 升級後原有相簿與照片仍可使用",flush=True)

    import_files(page, "選取檔案", payload("攝影手冊.pdf","application/pdf",pdf))
    expect(page.get_by_role("heading",name="攝影手冊")).to_be_visible(timeout=25000)
    expect(page.locator(".grid img")).to_have_count(2)
    assert pixel(page.locator(".grid img").nth(0))[0]>220
    assert pixel(page.locator(".grid img").nth(1))[2]>220
    page.get_by_role("button",name="瀏覽 攝影手冊.pdf · 第 2 頁").click()
    expect(page.locator(".iv .slide").first.locator("img")).to_have_js_property("naturalHeight",1600)
    page.get_by_role("button",name="關閉",exact=True).click()
    page.reload()
    expect(page.locator(".grid img")).to_have_count(2)
    page.get_by_text("PDF 原檔（1）").click()
    with page.expect_download() as saved:
        page.get_by_role("link",name="下載 攝影手冊.pdf").click()
    assert Path(saved.value.path()).read_bytes()==pdf
    print("直接匯入 PDF，逐頁顯示、放大及重開後保留原檔",flush=True)

    zipped = make_zip([("set/10.png",photo),("set/02.pdf",pdf),("set/01.png",photo),("__MACOSX/A.png",photo)])
    import_files(page,"選取檔案",payload("混合相簿.zip","application/zip",zipped))
    expect(page.get_by_role("heading",name="混合相簿")).to_be_visible(timeout=25000)
    assert page.locator(".grid img").evaluate_all("images=>images.map(img=>img.alt)") == ["01.png","02.pdf · 第 1 頁","02.pdf · 第 2 頁","10.png"]
    assert pixel(page.locator(".grid img").nth(2))[2]>220
    page.reload()
    expect(page.locator(".grid img")).to_have_count(4)
    print("ZIP 內照片與 PDF 依自然檔名排列，可在相簿連續瀏覽",flush=True)

    folder=Path(temp)/"測試資料夾"
    folder.mkdir()
    (folder/"01.png").write_bytes(photo)
    (folder/"02.cbz").write_bytes(make_zip([("scan.png",photo)]))
    (folder/"03.pdf").write_bytes(b"%PDF-1.5\ninvalid")
    import_files(page,"選取資料夾",str(folder))
    expect(page.get_by_text("略過 1 個無法開啟的檔案")).to_be_visible(timeout=25000)
    page.get_by_text("略過 1 個無法開啟的檔案").click()
    expect(page.get_by_text("03.pdf · 無法開啟 PDF")).to_be_visible()
    page.get_by_role("link",name="開啟相簿").click()
    expect(page.get_by_role("heading",name="測試資料夾")).to_be_visible()
    expect(page.locator(".grid img")).to_have_count(2)
    print("混合資料夾支援照片與 CBZ，損壞 PDF 有提示且可保留其他內容",flush=True)
