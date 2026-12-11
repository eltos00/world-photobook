"""瀏覽器驗收相簿置頂、長按刪除索引與原站縮放入口。"""
import os
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("WP_TEST_ORIGIN", "http://127.0.0.1:5301/").rstrip("/") + "/"
SOURCE = "https://source.example.org/thread?sort=latest#post-3"
records = {
    album_id: {"id": album_id, "title": title, "free_status": "paid", "categories": [], "display_allowed": False,
               "links": [], "age_status": "confirmed_adult", "review_status": "visible", "url": SOURCE}
    for album_id, title in [(11, "一般相簿"), (12, "想置頂的相簿"), (99, "舊的收藏相簿")]
}
favorites = {99}
deleted = set()
deletions = []


def backend(route):
    path = urlparse(route.request.url).path
    action = path.rsplit("/", 1)[-1]
    data = route.request.post_data_json if route.request.method == "POST" else {}
    if action == "wp_owner_status":
        return route.fulfill(json={"is_owner": True, "has_owner": True})
    if action == "wp_search":
        # 既有收藏不在一般相簿的第一頁。
        items = [{**records[i], "fav": i in favorites} for i in (11, 12) if i not in deleted]
        return route.fulfill(json={"items": items, "total": len(items)})
    if action == "wp_favorites_list":
        items = [{"favorite": {"id": i}, "album": {**records[i], "fav": True, "missing": i in deleted}}
                 for i in sorted(favorites, reverse=True)]
        return route.fulfill(json={"items": items, "tags": []})
    if action == "wp_add_favorite":
        favorites.add(data["tid"])
        return route.fulfill(json={"favorited": True})
    if action == "wp_album_detail":
        return route.fulfill(json={**records[data["aid"]], "favorite": {} if data["aid"] in favorites else None})
    if action == "wp_folders_list":
        return route.fulfill(json={"items": [], "unfiled": len(favorites)})
    if route.request.method == "DELETE":
        album_id = int(route.request.url.rsplit("eq.", 1)[1])
        if action == "wp_albums":
            deleted.add(album_id)
        if action == "wp_favorites":
            favorites.discard(album_id)
        deletions.append((action, album_id))
        return route.fulfill(status=204)
    return route.fulfill(json=[])


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox", "--ignore-certificate-errors"])
    context = browser.new_context(viewport={"width": 420, "height": 933}, is_mobile=True, has_touch=True,
        service_workers="block", user_agent="Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36")
    context.add_init_script("""localStorage.setItem('wp-install-done','1');localStorage.setItem('wp-view','grid');
      localStorage.setItem('wp-auth',JSON.stringify({access_token:'test',refresh_token:'test',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'album-actions-test',email:'test@example.org'}}));""")
    context.route("https://*.supabase.co/**", backend)
    page = context.new_page()
    page.set_default_timeout(8000)
    page.goto(BASE + "#/browse")
    shelf = page.locator(".shelf").filter(has_text="已收藏寫真")
    expect(shelf.locator(".album-link").filter(has_text="舊的收藏相簿")).to_be_visible()
    expect(page.locator(".album-link").first).to_contain_text("舊的收藏相簿")
    expect(page.locator(".album-link").filter(has_text="舊的收藏相簿")).to_have_count(1)
    page.locator(".card").filter(has_text="想置頂的相簿").get_by_role("button", name="收藏").click()
    expect(shelf.locator(".album-link").filter(has_text="想置頂的相簿")).to_be_visible()
    expect(page.locator(".album-link").filter(has_text="想置頂的相簿")).to_have_count(1)
    page.reload()
    expect(shelf.locator(".album-link").filter(has_text="想置頂的相簿")).to_be_visible()
    print("相簿頂層顯示首批以外的收藏，新增後置頂且重整不重複")

    card = page.locator(".card").filter(has_text="想置頂的相簿")
    link = card.locator(".album-link")
    link.scroll_into_view_if_needed()
    cdp = context.new_cdp_session(page)
    box = link.bounding_box()
    x, y = box["x"] + 35, box["y"] + 50

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})

    touch("touchStart", [{"x": x, "y": y}])
    touch("touchMove", [{"x": x + 30, "y": y - 20}])
    page.wait_for_timeout(520)
    touch("touchCancel", [])
    expect(page.get_by_role("dialog")).to_have_count(0)
    link.scroll_into_view_if_needed()
    box = link.bounding_box()
    touch("touchStart", [{"x": box["x"] + 35, "y": box["y"] + 45}])
    expect(page.get_by_role("dialog", name="想置頂的相簿")).to_be_visible(timeout=2000)
    touch("touchEnd", [])
    expect(page).to_have_url(BASE + "#/browse")
    page.get_by_role("button", name="刪除相簿索引").click()
    expect(page.get_by_role("button", name="確認刪除")).to_be_visible()
    page.get_by_role("button", name="取消", exact=True).click()
    assert not deletions
    page.get_by_role("button", name="刪除相簿索引").click()
    page.get_by_role("button", name="確認刪除").click()
    expect(page.locator(".album-link").filter(has_text="想置頂的相簿")).to_have_count(0)
    assert deletions == [("wp_albums", 12)] and 12 in favorites
    print("長按觸發選單，滑動取消，刪除需確認並保留收藏快照")

    shelf.get_by_role("link", name="查看全部").click()
    expect(page.get_by_role("button", name="寫真集", exact=True)).to_have_class("on")
    missing = page.locator(".card").filter(has_text="想置頂的相簿")
    missing.locator(".album-link").click(button="right")
    expect(page.get_by_role("button", name="刪除相簿索引")).to_have_count(0)
    page.get_by_role("button", name="從收藏移除").click()
    expect(missing).to_have_count(0)
    assert deletions[-1] == ("wp_favorites", 12)
    print("右鍵選單可移除收藏，獨立寫真集頁顯示既有收藏")

    context.route("https://source.example.org/**", lambda route: route.fulfill(content_type="text/html; charset=utf-8",
        body='<meta name="viewport" content="width=device-width,initial-scale=1"><h1>縮放驗收原站</h1><div style="height:1500px">內容</div>'))
    page.goto(BASE + "#/album/11")
    expect(page.get_by_role("link", name="前往原始網站")).to_have_attribute("href", SOURCE)
    page.get_by_role("button", name="原站縮放").click()
    dialog = page.get_by_role("dialog", name="原站縮放")
    for browser_name, package in [("Brave", "com.brave.browser"), ("Chrome", "com.android.chrome")]:
        intent = dialog.get_by_role("link", name=f"用 {browser_name} 開啟").get_attribute("href")
        assert "package=" + package + ";" in intent and "#post-3#Intent;" in intent
    with page.expect_popup() as popup:
        dialog.get_by_role("link", name="在瀏覽器開啟原站").click()
    original = popup.value
    expect(original.get_by_role("heading", name="縮放驗收原站")).to_be_visible()
    expect(original).to_have_url(SOURCE)
    original.bring_to_front()
    pinch = context.new_cdp_session(original)
    def gesture(kind, spread):
        points = [] if kind == "touchEnd" else [{"x": 210 - spread, "y": 250, "id": 1},
                                                 {"x": 210 + spread, "y": 250, "id": 2}]
        pinch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    gesture("touchStart", 30)
    for distance in range(40, 115, 10):
        gesture("touchMove", distance)
    gesture("touchEnd", 0)
    original.wait_for_function("visualViewport.scale > 1.2", timeout=2500)
    print("原站縮放入口、Android 瀏覽器連結、保留原始網址與瀏覽器縮放均通過")
