"""原站防彈窗排版測試：不連線至實際廣告網路。"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

assets = Path(__file__).resolve().parents[1] / "android/app/src/main/assets"
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    for manga in [False, True]:
        page = browser.new_page(viewport={"width":390,"height":810})
        page.add_init_script(path=assets / "reader-policy.js")
        page.route("**/*", lambda r: r.fulfill(content_type="text/html; charset=utf-8",body="""
          <div id="readerarea"><canvas width="360" height="600"></canvas></div>
          <a id="next" target="_blank" href="/chapter/2">下一頁</a>
          <a id="other" href="https://other.example/">外部網站</a>
          <div class="ad-banner">廣告</div>"""))
        page.goto("https://reader.example/chapter/1")
        if manga:
            assert page.evaluate((assets / 'manga-focus.js').read_text(),True)
        page.evaluate("""document.body.insertAdjacentHTML('beforeend',`
          <aside class="floating-ad">動態廣告</aside>
          <a id="mask" style="position:fixed;inset:0;opacity:0" href="https://other.example/"></a>
          <div class="paywall" style="position:fixed;top:0">請先登入</div>`)""")
        for selector in ['.ad-banner','.floating-ad','#mask']:
            expect(page.locator(selector)).to_be_hidden()
        expect(page.locator('canvas')).to_be_visible()
        expect(page.locator('.paywall')).to_be_visible()
        page.locator('#other').evaluate('a=>a.click()')
        expect(page).to_have_url("https://reader.example/chapter/1")
        page.click('#next')
        expect(page).to_have_url("https://reader.example/chapter/2")
        assert len(page.context.pages)==1
        page.close()
    page=browser.new_page(viewport={"width":390,"height":810})
    page.add_init_script(path=assets / "reader-policy.js")
    page.route("**/*",lambda r:r.fulfill(content_type="text/html",body="<body></body>"))
    page.goto("https://www.manhuaren.com/fixture")
    page.evaluate("""document.body.style.overflow='hidden'
      document.body.innerHTML='<div id="tc-cover-wrap"><a class="a-cross"></a><img class="mask-img"><a href="/download/h5_manhuaren_read/">app</a></div><div class="guide"><img src="/manhuaren/images/mobile/guide-2.png"></div>'""")
    expect(page.locator("#tc-cover-wrap")).to_be_hidden()
    expect(page.locator("body")).to_have_css("overflow","auto")
    page.evaluate("document.querySelector('#tc-cover-wrap').style.display='block'")
    expect(page.locator("#tc-cover-wrap")).to_be_hidden()
    print("相簿及漫畫固定廣告、動態廣告、透明遮罩、跨站點擊、驗證提示與站內翻頁通過")
