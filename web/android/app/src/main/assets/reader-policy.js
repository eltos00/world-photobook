// 原站頁內的顯示規則。新視窗與跨站跳轉另由 Android 阻擋。
(() => {
  if (window !== window.top || window.__wpReaderPolicy) return
  window.__wpReaderPolicy = true
  const site = host => host.toLowerCase().replace(/^www\./,'').replace(/^m\./,'')
  const same = url => url.protocol === 'https:' && site(url.hostname) === site(location.hostname)
  const protectedUI = 'input,form,[class*="captcha"],[id*="captcha"],[class*="paywall"],[class*="login"],[id*="login"],[class*="verify"],[class*="consent"],iframe[src*="captcha"],iframe[src*="challenges.cloudflare.com"]'
  const ad = [
    '.adsbygoogle','.adsbox','.ad-banner','.ad-container','.popup-ad','.ad-popup','.ad-overlay',
    '.ads-popup','.popup-ads','.floating-ad','.sticky-ad','.advertisement','.ad-modal',
    '#ad-overlay','#ad-popup','#popup-ad','[id^="google_ads_"]','[id^="div-gpt-ad-"]',
    '[data-ad-slot]','[data-ad-client]','[aria-label="Advertisement"]','[aria-label="廣告"]',
    '[aria-label="广告"]','iframe[src*="doubleclick.net/"]','iframe[src*="googlesyndication.com/"]',
    'iframe[src*="exoclick.com/"]','iframe[src*="juicyads.com/"]'
  ].join(',')
  const style = document.createElement('style')
  style.textContent = ad + ',[data-wp-ad-hidden]{display:none!important;pointer-events:none!important}'
  function inspect(node) {
    if (!node.isConnected || node === document.body || node === document.documentElement) return
    if (node.matches(protectedUI) || node.querySelector(protectedUI) ||
        /登入|登录|驗證|验证|付費|付费|購買|购买|訂閱|订阅|VIP|sign in|unlock|consent/i.test(node.textContent.slice(0,500))) {
      node.removeAttribute('data-wp-ad-hidden')
      return
    }
    const css = getComputedStyle(node)
    if (!['fixed','sticky','absolute'].includes(css.position) || node.hasAttribute('data-wp-ad-hidden')) return
    const r = node.getBoundingClientRect()
    const large = r.width >= innerWidth*.5 && r.height >= 32
    if (!large) return
    const link = node.matches('a[href]') ? node : node.querySelector('a[href]')
    const outbound = link && /^https?:$/.test(link.protocol) && !same(link)
    const advert = /(^|[-_\s])(ad[s]?|advert|popunder|popads|adslot|adbox|adwrap|adlayer|adfloat|adfixed|adbanner)([-_\s\d]|$)/i.test(node.id+' '+node.className)
    const transparent = Number(css.opacity)<.15 || (!node.innerText?.trim() && !node.querySelector('img,video,canvas') && css.backgroundImage==='none')
    const appPromo = css.position === 'fixed' && node.querySelector('a[href^="https://play.google.com/store/apps/"],a[href^="https://apps.apple.com/"]') &&
      node.querySelector('.close,.a-cross,[aria-label="關閉"],[aria-label="Close"]')
    if (appPromo || advert || (outbound && (transparent || css.position !== 'absolute' && node.querySelector('img'))) ||
        (css.position === 'fixed' && node.querySelector(ad))) node.setAttribute('data-wp-ad-hidden','')
  }
  // 漫畫人的可關閉 App 推廣來自原站本身，伴隨 body 捲動鎖。
  // 只匹配具備關閉鍵與官方下載按鈕的版型，保留登入、驗證和付費提示。
  const manhuaren = site(location.hostname) === 'manhuaren.com'
  function dismissPromo() {
    if (!manhuaren || !document.body) return
    const wrap = document.getElementById('tc-cover-wrap')
    if (wrap && wrap.querySelector('.a-cross') && wrap.querySelector('a[href^="/download/h5_manhuaren_read/"]') &&
        wrap.querySelector('.mask-img') && !wrap.querySelector(protectedUI) &&
        !document.querySelector('.paywall,dialog[open],[aria-modal=true]')) {
      if (getComputedStyle(wrap).display !== 'none') {
        wrap.style.display = 'none'
        if (document.body.style.overflow === 'hidden') document.body.style.overflow = 'auto'
      }
    }
    for (const img of document.querySelectorAll('.guide > img[src*="/manhuaren/images/mobile/guide-"]')) {
      if (img.parentElement.childElementCount === 1) img.parentElement.setAttribute('data-wp-ad-hidden','')
    }
  }
  const pending = new Set()
  let scheduled = false
  function queue(el) {
    if (!(el instanceof HTMLElement)) return
    pending.add(el)
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      dismissPromo()
      for (const item of pending) inspect(item)
      pending.clear()
    })
  }
  function start() {
    if (!style.isConnected) document.documentElement.append(style)
    const candidates = 'a[href],iframe,[style*="position"],[class],[id]'
    document.querySelectorAll(candidates).forEach(queue)
    new MutationObserver(changes => {
      for (const change of changes) {
        queue(change.target)
        for (const node of change.addedNodes) {
          queue(node)
          node.querySelectorAll?.(candidates).forEach(queue)
        }
      }
    }).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','href','src']})
  }
  if (document.documentElement) start()
  else document.addEventListener('DOMContentLoaded',start,{once:true})
  document.addEventListener('click', e => {
    const link = e.target.closest?.('a[href]')
    if (!link) return
    if (same(link)) {
      if (link.target || document.querySelector('base[target]')) link.target='_self'
    } else if (/^(https?|intent|market):$/.test(link.protocol)) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },true)
})()
