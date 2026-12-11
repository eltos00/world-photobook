"""Five small browser checks using the production build and intercepted provider responses."""
import json
import os
import re
from tempfile import TemporaryDirectory
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5275/").rstrip("/") + "/"
PERSON = "李芷婷"
DETAIL = BASE + "#/people/builtin-tw-tw-00248"
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "*"}
SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="900"><rect width="100%" height="100%" fill="gold"/></svg>'
calls = []

def api(route):
    request = route.request
    if request.method == "OPTIONS":
        return route.fulfill(status=204, headers=CORS)
    endpoint = urlparse(request.url).path.rsplit("/", 1)[-1]
    data = request.post_data_json or {}
    action = data.get("action")
    response = []
    if endpoint == "wp_owner_status":
        response = {"is_owner": True, "has_owner": True}
    elif action == "brave_status":
        response = {"usage": {"daily_cap": 20, "monthly_cap": 100}, "errors": [], "themes": {}, "regions": {}}
    elif action in ("engines", "engine_stats"):
        response = {"engines": [{"key": "google_images", "name": "Google", "enabled": True, "ready": True}]}
    elif endpoint == "wp-gw" and data.get("kind") == "images":
        assert data.get("prefer") == "brave"
        response = {"ok":False, "api_calls":0, "switched":[{"reason":"no_key","message":"尚未設定 Brave 金鑰"}]}
    elif action in ("union", "multi_search"):
        query = data["q"]
        calls.append(query)
        hits = [
            {"id": "google-1", "engine": "google_images", "engines": ["google_images"], "title": PERSON + " Google",
             "image_url": "https://images.example/original-disallowed.jpg", "thumb_url": "https://encrypted-tbn0.gstatic.com/allowed.jpg",
             "page_url": "https://publisher.example/picture", "display": False, "width": 4000, "height": 5000, "themes": []},
            {"id": "stock-1", "engine": "commons", "engines": ["commons"], "title": PERSON + " 合法原圖",
             "image_url": "https://images.example/original.jpg", "thumb_url": "https://images.example/thumb.jpg",
             "page_url": "https://publisher.example/authorized", "display": True, "image_caption": "Model: " + PERSON, "themes": []},
            {"id": "text-1", "engine": "google_images", "engines": ["google_images"], "title": "只有文字",
             "page_url": "https://publisher.example/text", "display": False},
        ]
        if "API失敗" in query:
            response = {"items": [], "totals": {"api_calls": 0}, "per_engine": {"google_images": {"status": "daily_cap", "note": "API 每日額度已達上限"}}}
        elif "只有來源" in query:
            response = {"items": hits[2:], "totals": {"api_calls": 1}}
        elif "圖片損壞" in query:
            hits[0]["thumb_url"] = "https://encrypted-tbn0.gstatic.com/broken.jpg"
            response = {"items": hits[:1], "totals": {"api_calls": 1}}
        else:
            response = {"items": hits, "totals": {"api_calls": 1}, "per_engine": {"google_images": {"status": "used", "raw": 2}}}
    return route.fulfill(json=response, headers=CORS)

def session(browser, profile):
    context = browser.launch_persistent_context(profile, executable_path=os.environ.get("WP_TEST_CHROMIUM", "/usr/bin/chromium"),
        args=["--no-sandbox"], viewport={"width": 412, "height": 839}, is_mobile=True, has_touch=True,
        ignore_https_errors=True, service_workers="block")
    context.add_init_script("""localStorage.setItem('wp-install-done','1');
      localStorage.setItem('wp-auth',JSON.stringify({access_token:'test',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'history-test',email:'test@example.org'}}));""")
    context.route("https://*.supabase.co/**", api)
    context.route("https://images.example/**", lambda r:r.fulfill(content_type="image/svg+xml",body=SVG,headers=CORS))
    context.route("https://encrypted-tbn0.gstatic.com/**", lambda r:r.abort() if "broken" in r.request.url else r.fulfill(content_type="image/svg+xml",body=SVG,headers=CORS))
    context.pages[0].on("dialog", lambda dialog: dialog.accept())
    return context, context.pages[0]

def query(page, index=1):
    return page.get_by_label(f"第 {index} 批搜尋詞", exact=True)

def saved(page, text):
    page.get_by_role("button", name="搜尋歷史", exact=True).click()
    page.locator("article").filter(has_text=text).first.get_by_role("button", name="查看已保存結果").click()

with sync_playwright() as playwright, TemporaryDirectory() as profile:
    ctx,page=session(playwright.chromium,profile)
    page.goto(BASE+"#/brave")
    page.locator("#image-search-keyword").fill(PERSON+" 共用圖片測試")
    page.get_by_role("button",name="開始搜尋",exact=True).click()
    expect(page.get_by_role("button",name="檢視照片 "+PERSON+" Google")).to_be_visible()
    wall=page.locator(".search-photo").count()
    assert wall==2,wall

    page.goto(DETAIL+"?collect=1")
    expect(page.get_by_role("heading",name=PERSON)).to_be_visible()
    page.get_by_role("button",name="最新照片",exact=True).click()
    first=f'"{PERSON}" 最新照片'
    expect(query(page)).to_have_value(first)
    page.get_by_role("button",name="開始蒐集").click()
    expect(page.get_by_text("回傳 3 筆 · 有效圖片 2 張 · 重複 0 張 · 載入失敗 0 張")).to_be_visible()
    expect(page.get_by_text("已加入人物相簿 0 張",exact=False)).to_be_visible()
    page.get_by_role("button",name="檢視照片 "+PERSON+" 合法原圖").click()
    expect(page.locator(".iv [data-quality='original']").first).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_role("button",name="檢視照片 "+PERSON+" Google").click()
    expect(page.locator(".iv [data-quality='thumb']").first).to_be_visible()
    page.keyboard.press("Escape")
    for menu in page.get_by_label("更多照片操作",exact=True).all():
        menu.click()
    page.get_by_role("button",name="加入人物相簿").click()
    expect(page.get_by_text("已加入人物相簿 1 張",exact=False)).to_be_visible()
    print("1 shared cards; raw 3, images 2, links 1; permitted original and provider thumbnail; manual album action",flush=True)

    page.get_by_role("button",name="官方照片",exact=True).click()
    expect(query(page,2)).to_be_visible()
    page.get_by_role("button",name="開始蒐集").click()
    expect(page.get_by_text("回傳 6 筆 · 有效圖片 2 張 · 重複 2 張 · 載入失敗 0 張")).to_be_visible()
    page.get_by_label("搜尋模式").select_option("quick")
    expect(query(page,2)).to_have_count(0)
    second=f'"{PERSON}" 自訂原句  保留兩個空格'
    query(page).fill(second)
    page.get_by_role("button",name="開始蒐集").click()
    expect(page.get_by_text("回傳 3 筆 · 有效圖片 2 張 · 重複 0 張 · 載入失敗 0 張")).to_be_visible()
    assert second in calls
    print("2 independent batches, joint query, and two duplicate images collapsed",flush=True)

    before=len(calls)
    saved(page,first)
    expect(query(page)).to_have_value(first)
    expect(page.get_by_role("button",name="最新照片",exact=True)).to_have_attribute("aria-pressed","true")
    expect(page.get_by_role("button",name="檢視照片 "+PERSON+" Google")).to_be_visible()
    saved(page,"自訂原句")
    expect(query(page)).to_have_value(second)
    expect(page.get_by_label("搜尋模式")).to_have_value("quick")
    expect(page.get_by_role("button",name="重新蒐集",exact=True)).to_be_visible()
    assert len(calls)==before
    print("3 alternating snapshots restores complete queries and results with no API calls",flush=True)

    page.reload()
    expect(page.get_by_role("button",name="檢視照片 "+PERSON+" 合法原圖")).to_be_visible()
    ctx.close()
    ctx,page=session(playwright.chromium,profile)
    page.goto(DETAIL)
    expect(page.get_by_role("button",name="檢視照片 "+PERSON+" 合法原圖")).to_be_visible()
    saved(page,"自訂原句")
    expect(query(page)).to_have_value(second)
    old_query=f'"{PERSON}" 舊版原詞'
    page.evaluate("""query=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('wp-people-catalog-history-test')
      request.onerror=reject
      request.onsuccess=()=>{
        const tx=request.result.transaction('collection_runs','readwrite')
        const date=new Date().toISOString()
        tx.objectStore('collection_runs').put({id:'legacy',personId:'builtin-tw-tw-00248',mode:'quick',
          created:date,updated:date,status:'done',next:1,apiCalls:1,jobs:[{q:query,lang:'zh-hant',provider:'union'}],
          hits:[{id:'https://publisher.example/legacy',url:'https://publisher.example/legacy',title:'舊站來源'}]})
        tx.oncomplete=resolve;tx.onerror=reject
      }
    })""",old_query)
    page.reload()
    saved(page,'舊版原詞')
    expect(query(page)).to_have_value(old_query)
    expect(page.get_by_text("舊版紀錄未保存可用圖片。可從原搜尋詞重新蒐集。")).to_be_visible()
    assert len(calls)==before
    print("4 browser restart preserves history and linked portrait; legacy original query remains exact",flush=True)

    for term, expected in [
        ("API失敗","API 每日額度已達上限"),
        ("只有來源","沒有合規且可解析的圖片網址"),
        ("圖片損壞","載入失敗 1 張"),
    ]:
        query(page).fill(term)
        page.get_by_role("button",name=re.compile("^(重新蒐集|開始蒐集)$")).click()
        expect(page.get_by_role("region",name="人物搜尋結果").locator(".summary").first.get_by_text(expected,exact=False)).to_be_visible()
    expect(page.get_by_role("button",name="重新載入圖片")).to_be_visible()
    print("5 quota error, link-only results, thumbnail failure and retry affordance",flush=True)
    ctx.close()
