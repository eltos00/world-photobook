// 只調整已顯示的閱讀頁排版。保留原始圖片、翻頁事件與延遲載入。
(enabled => {
  const root = document.documentElement
  if (!root) return false
  const stop = 'wp-manga-layout-stop'
  window.dispatchEvent(new Event(stop))
  const ad = '.adsbygoogle,.ad-banner,.ad-container,.ad-popup,.popup-ad,.adsbox,[id^="google_ads_"],iframe[src*="doubleclick.net/"],iframe[src*="googlesyndication.com/"]'
  const protection = 'input[type=password],.paywall,.captcha,#challenge-form,[class*="paywall"],[class*="captcha"],[id*="captcha"],[aria-modal=true],dialog[open],iframe[src*="challenges.cloudflare.com"]'
  const reader = '#comicContain,#comicContent,#cp_img,#mangaFile,#readerarea,#chapter-content,.chapter-content,.reading-content,.comic-reader,.manga-reader,.comic-content,.chapter-reader,.chapter-images,.reader-main,.webtoon-reader,[data-reader]'
  const hidden = new Map()
  const visible = el => {
    const r = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && style.visibility === 'visible' && Number(style.opacity) > 0
  }
  function restore(el, old) {
    if (el.style.display === 'none') {
      if (old[0]) el.style.setProperty('display', ...old)
      else el.style.removeProperty('display')
    }
    hidden.delete(el)
  }
  function update() {
    const body = document.body
    if (!body) return false
    const hide = new Set(document.querySelectorAll(ad))
    const gated = [...document.querySelectorAll(protection)].some(visible) ||
      /登入後閱讀|登录后阅读|付費閱讀|付费阅读|購買本章|购买本章|請先登入|请先登录|人機驗證|人机验证|unlock this chapter/i.test(body.innerText)
    let focused = false
    if (enabled && !gated) {
      const pages = [...body.querySelectorAll('img,canvas')].filter(el => {
        if (el.closest(ad + ',header,footer,aside,nav,.recommend,.related,.cover,.book-cover')) return false
        const r = el.getBoundingClientRect()
        return visible(el) && r.width >= Math.min(220,innerWidth*.6) && r.height >= 180 &&
          (el.tagName === 'CANVAS' || (el.complete && el.naturalWidth >= 260))
      })
      const match = pages.find(el=>el.closest(reader))
      const group = match?.closest(reader) || pages[0]?.closest('article,main')
      const inside = group && pages.filter(el=>group.contains(el))
      if (group && (match || (inside.length >= 2 && /第\s*\d+(?:\.\d+)?\s*[話话回章]|chapter\s*\d/i.test(document.title)))) {
        focused = true
        // 保留每一頁的外框與原站翻頁按鈕，不移動或重建 DOM。
        const keep = new Set([group,...pages])
        for (const node of body.querySelectorAll('button,a,select,[role=button],.prev,.next')) {
          if (node.matches('.prev,.next,select') || /^(?:上|下|前|後|后)一?[章頁页話话回]|^(?:next|prev(?:ious)?)(?: page| chapter)?$/i.test((node.innerText || node.title || '').trim()))
            keep.add(node)
        }
        for (const el of [...keep]) {
          for (let p=el.parentElement;p && p!==body;p=p.parentElement) keep.add(p)
        }
        for (const p of [body,...keep]) {
          if (p.matches('a,button,select,[role=button],.prev,.next') || (p !== body && group.contains(p) && !p.matches(reader))) continue
          for (const child of p.children) {
            if (keep.has(child) || child.matches('script,style,link,noscript') ||
                child.querySelector('img,canvas') && group.contains(child)) continue
            if (child.matches(reader) || child.querySelector(reader) || child.matches(protection) || child.querySelector(protection)) continue
            hide.add(child)
          }
        }
        for (const el of group.querySelectorAll('header,footer,aside,.related,.recommend,.comments,h1,h2'))
          if(!keep.has(el)) hide.add(el)
      }
    }
    for (const [el,old] of hidden) if (!hide.has(el)) restore(el,old)
    for (const el of hide) {
      if (!el.style || el.matches(protection) || el.querySelector(protection)) continue
      if (!hidden.has(el)) hidden.set(el,[el.style.display,el.style.getPropertyPriority('display')])
      el.style.setProperty('display','none','important')
    }
    return focused
  }
  let timer
  const schedule = () => { if (!timer) timer = setTimeout(()=>{timer=0;update()},250) }
  const observer = new MutationObserver(schedule)
  observer.observe(root,{childList:true,subtree:true})
  document.addEventListener('load',schedule,true)
  function link(event) {
    const a = event.target.closest?.('a[href]')
    if (a?.target === '_blank' && a.origin === location.origin) a.target='_self'
  }
  document.addEventListener('click',link,true)
  window.addEventListener(stop,()=>{
    observer.disconnect()
    clearTimeout(timer)
    document.removeEventListener('load',schedule,true)
    document.removeEventListener('click',link,true)
    hidden.forEach((old,el)=>restore(el,old))
  },{once:true})
  return update()
})
