"""人物圖鑑觸控多選及本機資料短測，使用全新的訪客瀏覽器。"""
import os
import re

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get('WP_TEST_ORIGIN', 'http://127.0.0.1:5292/').rstrip('/') + '/'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.environ.get('WP_TEST_CHROMIUM', '/usr/bin/chromium'),
        args=['--no-sandbox'],
    )
    context = browser.new_context(
        viewport={'width': 412, 'height': 840}, is_mobile=True, has_touch=True,
        ignore_https_errors=True, service_workers='block',
    )
    context.add_init_script("localStorage.setItem('wp-install-done','1')")
    page = context.new_page()
    page.goto(BASE + '#/people')
    grid = page.locator('.catalog-grid')
    search = page.get_by_role('textbox', name='搜尋姓名或別名')
    toolbar = page.get_by_role('region', name='批次人物操作')
    modal = page.get_by_role('dialog')
    touch = context.new_cdp_session(page)

    def cover(card):
        return card.locator('.cover')

    def start_touch(card):
        element = cover(card)
        element.scroll_into_view_if_needed()
        box = element.bounding_box()
        position = {'x': box['x'] + box['width']/2, 'y': box['y'] + box['height']/2}
        touch.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [position]})
        return position

    def release(event='touchEnd'):
        touch.send('Input.dispatchTouchEvent', {'type': event, 'touchPoints': []})

    def hold(card):
        start_touch(card)
        page.wait_for_timeout(530)
        release()

    expect(grid).to_be_visible()
    search.fill('林')
    first, second = [grid.locator('.person-card').nth(i) for i in range(2)]
    expect(second).to_be_visible()
    ids = [card.get_attribute('data-person-id') for card in (first, second)]
    cards = [grid.locator(f'[data-person-id="{person_id}"]') for person_id in ids]
    hold(cards[0])
    expect(toolbar).to_contain_text('已選 1 名')
    expect(modal).to_have_count(0)
    expect(page).to_have_url(BASE + '#/people')
    cover(cards[1]).tap()
    expect(toolbar).to_contain_text('已選 2 名')
    expect(cards[0].get_by_role('button')).to_have_attribute('aria-pressed', 'true')
    expect(cards[1].get_by_role('button')).to_have_attribute('aria-pressed', 'true')
    print('1 手機長按選取占位封面，放手未跳頁，點擊第二張卡後為兩名')

    toolbar.get_by_role('button', name='更新封面', exact=True).click()
    expect(modal.get_by_label('更新範圍')).to_have_value('manual')
    expect(modal.get_by_role('button', name='開始更新 2 名人物封面')).to_be_visible()
    assert set(modal.locator('input:checked').evaluate_all(
        "(items)=>items.filter(item=>item.closest('.choices')).map(item=>item.value)"
    )) == set(ids)
    modal.get_by_role('button', name='關閉', exact=True).click()
    toolbar.get_by_role('button', name='全選目前篩選').click()
    count = int(page.locator('.advanced summary').inner_text().split()[1])
    assert count > grid.locator('.person-card').count()
    expect(toolbar).to_contain_text(f'已選 {count} 名')
    toolbar.get_by_role('button', name='取消全選').click()
    expect(toolbar).to_contain_text('已選 0 名')
    print('2 封面更新帶入兩名選取對象，全選包含虛擬列表未渲染的資料')

    for card in cards:
        cover(card).tap()
    toolbar.get_by_role('button', name='收藏', exact=True).click()
    expect(toolbar).to_have_count(0)
    page.reload()
    for card in cards:
        expect(card.get_by_label('已收藏')).to_be_visible()
    hold(cards[0])
    cover(cards[1]).tap()
    toolbar.get_by_role('button', name='隱藏', exact=True).click()
    for card in cards:
        expect(card).to_have_count(0)
    page.get_by_role('button', name='復原', exact=True).click()
    for card in cards:
        expect(card.get_by_label('已收藏')).to_be_visible()
    hold(cards[0])
    cover(cards[1]).tap()
    toolbar.get_by_role('button', name='隱藏', exact=True).click()
    expect(page.get_by_text('已隱藏 2 名人物')).to_be_visible()
    page.reload()
    expect(grid).to_be_visible()
    for card in cards:
        expect(card).to_have_count(0)
    page.get_by_role('link', name='人物資料庫管理').click()
    expect(page.get_by_role('heading', name='已隱藏人物（2）')).to_be_visible()
    print('3 批次收藏與隱藏持久保存，復原可同時恢復兩人')

    page.goto(BASE + '#/people')
    expect(grid).to_be_visible()
    visible = grid.locator('.person-card').first
    position = start_touch(visible)
    touch.send('Input.dispatchTouchEvent', {
        'type': 'touchMove', 'touchPoints': [{'x': position['x'], 'y': position['y']+35}],
    })
    page.wait_for_timeout(530)
    release()
    expect(toolbar).to_have_count(0)
    start_touch(visible)
    release('touchCancel')
    page.wait_for_timeout(530)
    expect(toolbar).to_have_count(0)
    expect(visible).to_have_css('user-select', 'none')
    cover(visible).click(button='right')
    expect(modal.get_by_role('button', name='批次選取')).to_be_visible()
    expect(modal.get_by_role('heading')).to_have_css('user-select', 'none')
    assert modal.get_by_role('heading').evaluate("""element => !element.dispatchEvent(
      new Event('selectstart',{bubbles:true,cancelable:true}))""")
    assert page.evaluate("window.getSelection().toString()") == ''
    modal.get_by_role('button', name='批次選取').click()
    expect(toolbar).to_contain_text('已選 1 名')
    toolbar.get_by_role('button', name='結束人物選取').click()
    search.fill('林')
    search.evaluate('(input) => input.select()')
    assert search.evaluate('(input) => input.selectionEnd - input.selectionStart') == 1
    cover(visible).tap()
    expect(page).to_have_url(re.compile(r'#/people/[^/]+$'))
    print('4 滑動及取消不誤觸，右鍵仍可批次選取，卡片與選單停用文字選取，搜尋及普通點擊正常')
    browser.close()
