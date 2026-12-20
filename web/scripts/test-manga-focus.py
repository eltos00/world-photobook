"""使用自行產生的畫布驗收原站閱讀排版，不讀取第三方漫畫。"""
from pathlib import Path
from playwright.sync_api import sync_playwright

script = (Path(__file__).resolve().parents[1] / "android/app/src/main/assets/manga-focus.js").read_text()
with sync_playwright() as runner:
    browser = runner.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width":390,"height":800})
    page.set_content("""<header>選單</header><div class="ad-popup">廣告</div>
    <main><div id="readerarea"><canvas width="350" height="600"></canvas></div>
    <a href="#next">下一頁</a></main><footer>其他作品</footer>""")
    assert page.evaluate(script, True)
    assert page.is_visible("canvas") and page.is_visible("a")
    assert not any(page.is_visible(s) for s in ["header","footer",".ad-popup"])
    page.evaluate("""document.body.insertAdjacentHTML('beforeend','<aside>動態推薦</aside>')""")
    page.wait_for_selector("aside",state="hidden",timeout=2000)
    page.evaluate(script, False)
    assert page.is_visible("header") and page.is_visible("aside")
    page.evaluate("""document.body.insertAdjacentHTML('beforeend','<section class="paywall">請先登入</section>')""")
    assert not page.evaluate(script, True)
    assert page.is_visible("header") and page.is_visible(".paywall")
    page.set_content('<h1>作品目錄</h1><a href="#chapter">第1話</a>')
    assert not page.evaluate(script,True)
    assert page.is_visible("h1") and page.is_visible("a")
    print("漫畫正文、翻頁、動態推薦、恢復排版、限制畫面與目錄驗收通過")
