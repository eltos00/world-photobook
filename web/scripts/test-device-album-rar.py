"""以實際壓縮的 RAR5 測試 Android 選檔、照片與 PDF 匯入及加密提示。"""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5305/").rstrip("/") + "/"
FIXTURES = Path(__file__).parent / "fixtures"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox", "--ignore-certificate-errors"])
    context = browser.new_context(viewport={"width":420,"height":933}, is_mobile=True, has_touch=True, service_workers="block")
    context.add_init_script("localStorage.setItem('wp-install-done','1')")
    context.route("https://*.supabase.co/**", lambda route: route.fulfill(json=[]))
    page = context.new_page()
    page.goto(BASE + "#/device-albums")

    def picker():
        page.get_by_role("button", name="從裝置匯入相簿").click()
        return page.get_by_label("選取檔案", exact=True)

    choose = picker()
    accept = choose.get_attribute("accept").split(",")
    assert {".rar", ".cbr", "application/vnd.rar", "application/x-rar-compressed"}.issubset(accept)
    choose.set_input_files(str(FIXTURES / "device-album-mixed.rar"))
    expect(page.get_by_label("相簿名稱")).to_have_value("device-album-mixed")
    page.get_by_role("button", name="建立相簿").click()
    expect(page.get_by_role("heading", name="device-album-mixed")).to_be_visible(timeout=25000)
    expect(page.locator(".grid img")).to_have_count(4)
    assert page.locator(".grid img").evaluate_all("images=>images.map(img=>img.alt)") == [
        "1.png", "2.pdf · 第 1 頁", "2.pdf · 第 2 頁", "10.png",
    ]
    page.get_by_role("button", name="瀏覽 2.pdf · 第 2 頁").click()
    expect(page.locator(".iv .slide").first.locator("img")).to_have_js_property("naturalHeight",1600)
    page.get_by_role("button",name="關閉",exact=True).click()
    page.reload()
    expect(page.locator(".grid img")).to_have_count(4)
    print("RAR 副檔名與 Android MIME 已列入選檔器，RAR5 內照片和 PDF 可開啟並在重整後保留",flush=True)

    page.goto(BASE + "#/device-albums")
    choose = picker()
    choose.set_input_files({"name":"同一份相簿.cbr", "mimeType":"application/octet-stream",
                           "buffer":(FIXTURES / "device-album-mixed.rar").read_bytes()})
    page.get_by_role("button",name="建立相簿").click()
    expect(page.get_by_role("heading",name="同一份相簿")).to_be_visible(timeout=25000)
    expect(page.locator(".grid img")).to_have_count(4)
    print("CBR 即使由檔案選擇器標成通用格式，也能匯入",flush=True)

    page.goto(BASE + "#/device-albums")
    picker().set_input_files(str(FIXTURES / "device-album-locked.rar"))
    page.get_by_role("button",name="建立相簿").click()
    page.get_by_text("略過 1 個無法開啟的檔案").click(timeout=25000)
    expect(page.get_by_text("RAR 需要密碼",exact=False)).to_be_visible()
    print("加密的 RAR 顯示需要密碼並保留其他相簿",flush=True)
