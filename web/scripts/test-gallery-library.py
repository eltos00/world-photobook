"""Five mobile browser checks against a built site, with intercepted search services."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlparse
import json
import os
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5283/").rstrip("/") + "/"
DATA = Path(__file__).resolve().parents[1] / "public/data/persons"
TW = next(p for p in json.loads((DATA/"taiwan.json").read_text()) if p["name"] == "林志玲")
JP = next(p for p in json.loads((DATA/"japan.json").read_text()) if p["name"] == "小池榮子")
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "*"}
SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="900"><rect width="100%" height="100%" fill="#aa7"/></svg>'
calls = []
research = []

def api(route):
    req = route.request
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=CORS)
    endpoint = urlparse(req.url).path.rsplit("/", 1)[-1]
    body = req.post_data_json or {}
    result = []
    if endpoint == "wp_owner_status":
        result = {"is_owner": True, "has_owner": True}
    elif body.get("action") in ("union","multi_search"):
        q = body["q"]
        japanese_query = any(name and name in q for name in [JP["name"], JP["original"]])
        japanese_region = body.get("region") == "jp" or body.get("country") == "JP"
        person = JP if japanese_query or japanese_region else TW
        calls.append(q)
        rows = []
        for i in [1, 2]:
            rows.append({"id": f"{person['region']}-{i}", "engine": "commons", "display": True, "title": f"{person['name']} 測試照片 {i}",
                         "page_url": f"https://photos.example/{person['region']}/{i}", "image_url": f"https://photos.example/{person['region']}/{i}.svg",
                         "thumb_url": f"https://photos.example/{person['region']}/{i}-thumb.svg", "width": 540, "height": 900})
        result = {"items": rows, "totals": {"api_calls": 1}}
    elif endpoint == "wp-gw" and body.get("kind") == "images":
        result = {"ok":False,"api_calls":0,"switched":[{"reason":"no_key","message":"尚未設定 Brave 金鑰"}]}
    elif body.get("action") in ("engine_stats","engines"):
        result = {"engines":[{"key":"google_images","name":"Google","enabled":True,"ready":True}]}
    elif endpoint in ["wp-gw", "wp-person"] or (endpoint == "wp-search" and "person" in str(body)):
        research.append(body)
    return route.fulfill(json=result, headers=CORS)

def launch(browser, profile):
    ctx = browser.launch_persistent_context(profile, executable_path=os.environ.get("WP_TEST_CHROMIUM", "/usr/bin/chromium"),
        args=["--no-sandbox"], viewport={"width": 410,"height": 835}, is_mobile=True, has_touch=True,
        ignore_https_errors=True, service_workers="block")
    ctx.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-auth',JSON.stringify({access_token:'test',
      refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'gallery-test',email:'test@example.org'}}));""")
    ctx.route("https://*.supabase.co/**", api)
    ctx.route("https://photos.example/**", lambda r:r.fulfill(content_type="image/svg+xml",body=SVG,headers=CORS))
    page = ctx.pages[0]
    page.on("dialog", lambda d:d.accept())
    return ctx,page

def open_result(page, person, index=1):
    page.get_by_role("button",name=f"檢視照片 {person['name']} 測試照片 {index}",exact=True).click()
    page.locator(".iv").wait_for()
    if not page.get_by_role("button",name="照片收藏選項").is_visible():
        page.keyboard.press("h")
    expect(page.locator(".iv .photo-heart")).to_be_visible()

def show_controls(page):
    page.locator(".iv").wait_for()
    button=page.get_by_role("button",name="人物資訊",exact=True)
    more=page.get_by_role("button",name="照片收藏選項")
    if not more.is_visible():
        page.keyboard.press("h")
    expect(more).to_be_visible()
    if not button.is_visible():
        more.click()
        return page.get_by_role("button",name="人物關聯資訊")
    return button

def collect(page, person):
    page.goto(BASE+"#/people/"+person["id"]+"?collect=1")
    expect(page.get_by_role("heading",name=person["name"],exact=True)).to_be_visible()
    page.get_by_role("button",name="開始蒐集").click()
    expect(page.get_by_text("有效圖片 2 張",exact=False).first).to_be_visible()

with sync_playwright() as playwright, TemporaryDirectory() as profile:
    ctx,page=launch(playwright.chromium,profile)
    page.goto(BASE+"#/people")
    expect(page.get_by_text("共 553 名",exact=True)).to_be_visible()
    page.get_by_role("button",name="台灣",exact=True).click()
    page.get_by_text("進階篩選",exact=True).click()
    page.get_by_label("職業",exact=True).select_option(label="女演員")
    page.get_by_label("排序",exact=True).select_option("young")
    page.get_by_label("手機欄數",exact=True).select_option("4")
    page.get_by_role("button",name="日本",exact=True).click()
    expect(page.get_by_text("共 198 名",exact=True)).to_be_visible()
    page.get_by_role("button",name="台灣",exact=True).click()
    expect(page.get_by_label("職業",exact=True)).to_have_value("女演員")
    expect(page.get_by_label("排序",exact=True)).to_have_value("young")
    expect(page.get_by_label("手機欄數",exact=True)).to_have_value("4")
    page.evaluate("window.scrollTo(0, 850)")
    page.wait_for_function("window.scrollY>700")
    expect(page.locator(".person-card").nth(10)).to_be_visible()
    page.reload()
    expect(page.get_by_role("button",name="台灣",exact=True)).to_have_attribute("aria-pressed","true")
    expect(page.get_by_label("排序",exact=True)).to_have_value("young")
    page.wait_for_function("window.scrollY>650",timeout=5000)
    page.locator("nav.site-bottom").get_by_role("link",name="收藏",exact=True).click()
    page.locator("nav.site-bottom").get_by_role("link",name="人物",exact=True).click()
    expect(page.get_by_label("手機欄數",exact=True)).to_have_value("4")
    page.wait_for_function("window.scrollY>650",timeout=5000)
    print("1 independent region preferences and scroll restored across reload",flush=True)

    collect(page,TW)
    open_result(page,TW)
    heart=page.locator(".iv .photo-heart")
    expect(heart).to_have_attribute("aria-pressed","false")
    assert heart.bounding_box()["width"]>=44 and heart.bounding_box()["height"]>=44
    heart.click()
    expect(page.get_by_role("button",name="取消收藏照片",exact=True)).to_have_attribute("aria-pressed","true")
    page.get_by_role("button",name="下一筆搜尋結果",exact=True).click()
    expect(page.locator(".iv .photo-heart")).to_have_attribute("aria-pressed","false")
    page.keyboard.press("Escape")
    ctx.close()
    ctx,page=launch(playwright.chromium,profile)
    page.goto(BASE+"?test=gallery-restart#/favorites")
    expect(page).to_have_url(BASE+"?test=gallery-restart#/favorites")
    expect(page.get_by_text("1 張",exact=True)).to_be_visible()
    open_result(page,TW)
    expect(page.get_by_role("button",name="取消收藏照片",exact=True)).to_have_attribute("aria-pressed","true")
    page.keyboard.press("Escape")
    print("2 favorite heart persists and updates per photo across browser restart",flush=True)

    before=len(calls)
    for person in [TW,JP]:
        if person is TW:
            page.goto(BASE+"#/people/"+TW["id"])
            page.get_by_role("button",name="搜尋歷史",exact=True).click()
            page.get_by_role("button",name="查看已保存結果").first.click()
        else:
            collect(page,JP)
        open_result(page,person)
        show_controls(page).click()
        panel=page.get_by_role("complementary", name="人物資料庫")
        expect(panel.get_by_text("指定搜尋人物資料 · 照片人物關聯尚未確認")).to_be_visible()
        expect(panel.get_by_text(person["birth"],exact=True)).to_be_visible()
        expect(panel.get_by_text(person["reference"]["三圍"] or "尚無資料",exact=True).first).to_be_visible()
        expect(panel.get_by_text("AI 圖片內容分析",exact=True)).to_be_visible()
        page.keyboard.press("Escape")
    assert len(calls)==before+1 and not research,(calls,research)
    print("3 directly loaded TW/JP original measurements; zero automatic analysis requests",flush=True)

    page.goto(BASE+"#/people/"+TW["id"])
    page.get_by_role("button",name="搜尋歷史",exact=True).click()
    page.get_by_role("button",name="查看已保存結果").first.click()
    for menu in page.get_by_label("更多照片操作",exact=True).all():
        menu.click()
    page.get_by_role("button",name="加入人物相簿",exact=True).first.click()
    expect(page.get_by_text("已加入人物相簿 1 張",exact=False)).to_be_visible()
    open_result(page,TW)
    show_controls(page).click()
    expect(page.get_by_text("已確認人物關聯 · "+TW["name"],exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    page.goto(BASE+"#/favorites")
    # A new photo collected by an ordinary entrance has no target or confirmed relationship.
    page.evaluate("""()=>new Promise((resolve,reject)=>{
      const r=indexedDB.open('wp-people-catalog-gallery-test')
      r.onsuccess=()=>{
        const tx=r.result.transaction('photo_favorites','readwrite')
        tx.objectStore('photo_favorites').put({id:'general',at:'2026-12-06',photo:{id:'general',assetId:'general',display:true,width:540,height:900,
          sourceTitle:'一般圖片',title:'一般圖片',imageUrl:'https://photos.example/general.svg',image_url:'https://photos.example/general.svg',
          thumbnailUrl:'https://photos.example/general.svg',sourcePageUrl:'https://photos.example/general',resultId:'general'}})
        tx.oncomplete=resolve;tx.onerror=reject
      };r.onerror=reject
    })""")
    page.reload()
    page.get_by_role("button",name="檢視照片 一般圖片",exact=True).click()
    show_controls(page).click()
    expect(page.get_by_text("尚未關聯人物",exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    print("4 confirmed, target-only, and unassociated photos remain distinct",flush=True)

    page.goto(BASE+"#/people/"+TW["id"])
    page.get_by_role("button",name="收藏照片",exact=True).click()
    expect(page.get_by_role("button",name=f"檢視照片 {TW['name']} 測試照片 1",exact=True)).to_be_visible()
    open_result(page,TW)
    more=page.get_by_role("button",name="照片收藏選項")
    if not more.is_visible():
        page.locator(".iv").click(position={"x":180,"y":350})
    more.click()
    page.get_by_label("新相簿名稱",exact=True).fill("測試自訂相簿")
    page.get_by_role("button",name="建立新相簿並加入").click()
    expect(page.get_by_text("已加入指定相簿",exact=True)).to_be_visible()
    page.get_by_role("button",name="設為人物封面並鎖定",exact=True).click()
    expect(page.get_by_text("已設定封面並鎖定",exact=True)).to_be_visible()
    page.get_by_role("button",name="完成",exact=True).click()
    page.get_by_role("button",name="取消收藏照片",exact=True).click()
    expect(page.get_by_role("button",name="收藏照片",exact=True).last).to_have_attribute("aria-pressed","false")
    page.keyboard.press("Escape")
    page.get_by_role("button",name="全部照片",exact=True).click()
    expect(page.get_by_role("button",name=f"檢視照片 {TW['name']} 測試照片 1",exact=True)).to_be_visible()
    page.goto(BASE+"#/favorites")
    page.get_by_label("照片相簿").select_option(label="測試自訂相簿")
    expect(page.get_by_role("button",name=f"檢視照片 {TW['name']} 測試照片 1",exact=True)).to_be_visible()
    page.goto(BASE+"#/people")
    page.get_by_label("搜尋姓名或別名").fill(TW["name"])
    card=page.locator(".person-card").filter(has_text=TW["name"])
    expect(card.get_by_text("1 張",exact=True)).to_be_visible()
    expect(card.get_by_role("img",name=TW["name"]+"封面")).to_be_visible()
    print("5 shared favorites, named album, person album, count and locked cover stay consistent",flush=True)
    ctx.close()
