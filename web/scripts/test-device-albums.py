"""手機多選、電腦資料夾、原圖及封面持久化測試。"""
import base64
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5301/").rstrip("/") + "/"

def png(page, color):
    return base64.b64decode(page.evaluate("""color => {
      const canvas=document.createElement('canvas'); canvas.width=960;canvas.height=640;
      const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,960,640);
      return canvas.toDataURL().split(',')[1]
    }""", color))

def pixel(image):
    return image.evaluate("""async img=>{
      await img.decode();
      const c=document.createElement('canvas');c.width=c.height=1;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0,1,1);
      return [...ctx.getImageData(0,0,1,1).data].slice(0,3)
    }""")

with sync_playwright() as playwright, TemporaryDirectory() as temp:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox", "--ignore-certificate-errors"])
    context = browser.new_context(viewport={"width":420,"height":933}, is_mobile=True,has_touch=True, service_workers="block")
    context.add_init_script("localStorage.setItem('wp-install-done','1');")
    context.route("https://*.supabase.co/**", lambda route: route.fulfill(json=[]))
    page = context.new_page()
    page.goto(BASE+"#/device-albums")
    page.get_by_role("button",name="從裝置匯入相簿").click()
    red, blue, green = png(page,"#f02030"), png(page,"#2040f0"), png(page,"#20f030")
    page.get_by_label("選取照片").set_input_files([
        {"name":"第一張.png","mimeType":"image/png","buffer":red},
        {"name":"第二張.png","mimeType":"image/png","buffer":blue},
    ])
    page.get_by_label("相簿名稱").fill("手機相簿")
    page.get_by_role("button",name="建立相簿").click()
    expect(page.get_by_role("heading",name="手機相簿")).to_be_visible()
    page.get_by_role("button",name="瀏覽 第二張.png").click()
    viewer=page.locator(".iv")
    original=viewer.locator(".slide").first.locator('img')
    expect(original).to_have_js_property("naturalWidth",960)
    page.get_by_role("button",name="關閉",exact=True).click()
    expect(viewer).to_have_count(0)
    page.get_by_role("button",name="從相簿選封面").click()
    page.get_by_role("button",name="設為封面 第二張.png").click()
    expect(page.get_by_text("已更新封面")).to_be_visible()
    page.reload()
    local_cover=page.get_by_role("img",name="手機相簿 封面")
    assert pixel(local_cover)[2]>210
    page.get_by_label("上傳自訂封面").set_input_files({"name":"封面.png","mimeType":"image/png","buffer":green})
    expect(page.get_by_text("已更新封面")).to_be_visible()
    page.reload()
    assert pixel(local_cover)[1]>210
    print("手機多選匯入、原圖檢視及兩種封面更換在重整後通過",flush=True)

    desktop = browser.new_context(viewport={"width":1440, "height":900}, service_workers="block")
    desktop.add_init_script("""localStorage.setItem('wp-install-done','1');
        localStorage.setItem('wp-auth',JSON.stringify({access_token:'test',refresh_token:'test',
          expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'device-album-owner',email:'test@example.org'}}));""")
    def backend(route):
        endpoint = urlparse(route.request.url).path.rsplit("/",1)[-1]
        if endpoint=="wp_owner_status":
            return route.fulfill(json={"is_owner":True,"has_owner":True})
        if endpoint=="wp_album_detail":
            return route.fulfill(json={"id":11,"title":"來源相簿", "categories":[], "links":[], "url":"https://example.org/gallery", "display_allowed":False})
        if endpoint in ("wp_search","wp_favorites_list"):
            return route.fulfill(json={"items":[], "total":0})
        return route.fulfill(json=[])
    desktop.route("https://*.supabase.co/**",backend)
    pc=desktop.new_page()
    pc.goto(BASE+"#/browse")
    folder=Path(temp)/"桌面資料夾"
    folder.mkdir()
    (folder/"02.png").write_bytes(blue)
    (folder/"01.png").write_bytes(red)
    (folder/"README.txt").write_text("不屬於相簿的內容")
    pc.get_by_role("button",name="從裝置匯入相簿").click()
    pc.get_by_label("選取資料夾").set_input_files(str(folder))
    expect(pc.get_by_label("相簿名稱")).to_have_value("桌面資料夾")
    pc.get_by_role("button",name="建立相簿").click()
    expect(pc.get_by_text("略過 1 個無法開啟的檔案")).to_be_visible()
    pc.get_by_role("link",name="開啟相簿").click()
    expect(pc.get_by_role("heading",name="桌面資料夾")).to_be_visible()
    assert pixel(pc.get_by_role("img",name="桌面資料夾 封面"))[0]>210
    print("電腦整個資料夾匯入、檔名順序與無效檔案提示通過",flush=True)

    pc.goto(BASE+"#/album/11")
    pc.get_by_role("button",name="自訂封面").click()
    pc.get_by_label("選取封面照片").set_input_files({"name":"cover.png","mimeType":"image/png","buffer":green})
    cover=pc.locator(".cover-wrap img")
    expect(cover).to_be_visible()
    pc.reload()
    assert pixel(cover)[1]>210
    pc.get_by_role("button",name="自訂封面").click()
    pc.get_by_role("button",name="恢復原本封面").click()
    expect(cover).to_have_count(0)
    print("既有網址相簿封面可自訂、重整保留及恢復預設",flush=True)
