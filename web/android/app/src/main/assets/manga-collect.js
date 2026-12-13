// 只讀已載入的主文件。此腳本沒有原生橋接、下載、重新請求或點擊行為。
((mode, imageUrl) => {
  const result = { state: 'ok', total: 0, links: [], covers: [], excluded: {} }
  const exclude = reason => result.excluded[reason] = (result.excluded[reason] || 0) + 1
  const hidden = node => !node.getClientRects().length || !node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) && typeof node.checkVisibility === 'function'
  const text = (value, max) => (value || '').trim().replace(/\s+/g, ' ').slice(0, max)
  const safe = (value, sameOrigin) => {
    if (!value) return ''
    try {
      const url = new URL(value, location.href)
      if (url.protocol !== 'https:' || url.username || url.password ||
          sameOrigin && url.origin !== location.origin || url.href.length > 2048 ||
          /(?:token|secret|password|credential|signature|session|auth|api.?key|cookie|expires)/i.test(decodeURIComponent(url.pathname + url.search + url.hash))) return ''
      return url.href
    } catch { return '' }
  }
  result.page = safe(location.href, true)
  const robots = document.querySelector('meta[name="robots" i]')?.content || ''
  const restricted = [...document.querySelectorAll('input[type="password"], [data-paywall], .paywall-overlay, #challenge-form, [data-access="private"]')].some(node => !hidden(node))
  const denied = /noarchive|nosnippet|noai|noindex/i.test(robots) ||
    document.querySelector('meta[property="og:restrictions:age"], meta[name="world-photobook-import"][content="deny"]') ||
    restricted || document.querySelector('meta[itemprop="isAccessibleForFree"][content="false"]')
  if (!result.page || denied) {
    result.state = 'restricted-page'
    return result
  }
  const titleNode = document.querySelector('.detail-main-info-title, .book-title, [itemprop="name"], main h1, h1')
  result.title = text(titleNode && !hidden(titleNode) ? titleNode.textContent : '', 150)
  const license = document.querySelector('link[rel~="license"], a[rel~="license"]')?.href || ''
  const permitted = value => /^https:\/\/creativecommons\.org\/(?:publicdomain\/(?:zero|mark)\/1\.0|licenses\/(?:by|by-sa)\/4\.0)\/?$/i.test(value)
  if (mode !== 'chapters') {
    const coverSelector = '[itemprop="image"], .detail-main-cover img, .book-cover img, .cover img, img[data-work-cover]'
    const previews = Array.from(document.querySelectorAll('meta[property="og:image"]')).map(node => safe(node.content, false))
    const images = [...document.images].filter(img => img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 && !hidden(img))
    for (const img of images) {
      const url = safe(img.currentSrc || img.src, false)
      const inNavigation = img.closest('nav, footer, aside, [role="navigation"], .advertisement, .recommend, .related')
      if (!url || inNavigation) continue
      const selected = mode === 'cover' && url === imageUrl
      if (mode === 'cover' ? !selected : !img.matches(coverSelector) && !previews.includes(url)) continue
      if (!selected && (img.naturalWidth < 80 || img.naturalHeight < 110 || img.naturalWidth >= img.naturalHeight)) continue
      const rights = img.getAttribute('data-license') || license
      const credit = text(img.getAttribute('data-credit') || document.querySelector('meta[name="author"]')?.content, 120)
      if (!selected && (!permitted(rights) || /\/licenses\//.test(rights) && !credit)) {
        exclude('cover-permission-unconfirmed')
        continue
      }
      const kind = previews.includes(url) && !img.matches(coverSelector) ? 'preview' :
        img.naturalWidth >= 400 ? 'original' : 'thumbnail'
      if (!result.covers.some(cover => cover.url === url)) result.covers.push({ url, kind,
        license: permitted(rights) && (!/\/licenses\//.test(rights) || credit) ? rights : '', credit, width: img.naturalWidth })
      if (result.covers.length >= 8) break
    }
    const priority = { original: 0, thumbnail: 1, preview: 2 }
    result.covers.sort((a, b) => priority[a.kind] - priority[b.kind] || b.width - a.width)
  }
  if (mode === 'cover' || mode === 'auto') return result
  const chapters = /^(?:第\s*\d+(?:\.\d+)?\s*[話话回章卷集]|chapter\s*\d+(?:\.\d+)?\b|(?:番外|特別|特别|前|後|后)篇)(?:$|\s|[：:（(－—-])/i
  const catalog = '#chapter, #chapter-list, [id^="detail-list-select-"], .chapter-list, .chapterlist, [data-chapter-list], [aria-label*="章節"]'
  const seen = new Set()
  for (const a of document.querySelectorAll('a[href]')) {
    result.total++
    if (hidden(a) || a.closest('nav, header, footer, aside, [role="navigation"], .advertisement, .recommend, .related')) {
      exclude('outside-visible-catalog')
      continue
    }
    if (a.closest('[data-restricted], [data-locked="true"], [aria-disabled="true"], .chapter-locked, .locked, .vip')) {
      exclude('restricted-link')
      continue
    }
    const scope = a.closest(catalog)
    const title = text(a.innerText || a.title || a.getAttribute('aria-label'), 120)
    const matched = chapters.test(title.normalize('NFKC'))
    const url = safe(a.getAttribute('href'), true)
    if (!url || !title || /^(?:首頁|首页|上一頁|下一頁|上一页|下一页|展開|收合|登入|登录|廣告|註冊|注册|更多|home|login)$/i.test(title) ||
        /\/(?:login|signup|register|account|ad|ads|search)(?:\/|$)/i.test(new URL(url).pathname)) {
      exclude('invalid-or-navigation')
      continue
    }
    const link = new URL(url)
    const work = new URL(result.page)
    if (link.pathname === '/' || link.pathname === work.pathname && link.search === work.search &&
        (!matched || !/^#(?:chapter|read|episode)[-_/]?\d/i.test(link.hash))) { exclude('same-page'); continue }
    const mangaGui = /^\/(?:comic)\/(\d+)\/?$/.exec(work.pathname)
    if (mangaGui && !link.pathname.startsWith('/comic/' + mangaGui[1] + '/')) { exclude('other-work'); continue }
    if (/\/manhua-/.test(work.pathname) && !/^\/m\d+\/?$/.test(link.pathname) && /^\/manhua-/.test(link.pathname)) { exclude('other-work'); continue }
    if (!matched && !scope) { exclude('unrecognized-label'); continue }
    const key = new URL(url)
    for (const name of [...key.searchParams.keys()]) if (/^(?:utm_|fbclid$)/i.test(name)) key.searchParams.delete(name)
    if (seen.has(key.href)) { exclude('duplicate'); continue }
    seen.add(key.href)
    if (result.links.length >= 1500) { exclude('limit'); continue }
    result.links.push({ title, url, suggested: Boolean(matched && scope) })
  }
  return result
})
