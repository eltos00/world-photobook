// 僅檢查目前可見正文，不讀取站方內部變數或猜測圖片路徑。
(() => {
  const visible = el => {
    const r=el.getBoundingClientRect(),s=getComputedStyle(el)
    return r.width>0 && r.height>0 && r.top<innerHeight && r.bottom>0 && r.right>0 && r.left<innerWidth &&
      s.visibility==='visible' && Number(s.opacity)>0
  }
  const text=document.body?.innerText||''
  if (/noarchive|nosnippet|noindex/i.test(document.querySelector('meta[name="robots" i]')?.content || '') ||
      document.querySelector('meta[name="world-photobook-import"][content="deny"],meta[itemprop="isAccessibleForFree"][content="false"]') ||
      [...document.querySelectorAll('input[type=password],.captcha,.paywall,[data-paywall],#challenge-form,[aria-modal=true],dialog[open]')].some(visible) ||
      /登入後閱讀|登录后阅读|付費閱讀|付费阅读|購買本章|购买本章|請先登入|请先登录|人機驗證|人机验证|unlock this chapter/i.test(text)) return {state:'restricted'}

  const number=Number(location.hash.match(/^#p=([1-9]\d*)$/)?.[1]||1)
  const counters=[...text.matchAll(/(?:^|[^\d/])(\d{1,4})\s*[\/／]\s*(\d{1,4})\s*(?:[Pp頁页]|(?=\s|$))/g)]
    .filter(m=>+m[1]>0 && +m[1]<=+m[2])
  const counter=counters.find(m=>+m[1]===number)
  if(counters.length&&!counter)return {state:'waiting'}
  const total=counter?+counter[2]:0
  const reader='#mangaFile,#cp_img,#comicContain,#comicContent,#readerarea,#chapter-content,.readForm,.reading-content,.chapter-content,.comic-reader,.manga-reader,.comic-content,.chapter-reader,.chapter-images,.reader-main,[data-reader]'
  const candidates=[...document.images].filter(i=>{
    if(!i.complete||i.naturalWidth<220||i.naturalHeight<160||!visible(i))return false
    const r=i.getBoundingClientRect()
    return r.width>140&&r.height>120&&!i.closest('aside,header,footer,nav,.ad,.ads,.advertisement,.recommend,.guide,.banner,.related,.cover,[id^="google_ads_"]')
  })
  let pages=candidates.filter(i=>i.closest(reader))
  if(!pages.length&&counter&&/第\s*\d+\s*[卷話话回章]|chapter\s*\d/i.test(document.title+' '+text)){
    pages=candidates.filter(i=>i.getBoundingClientRect().width>=innerWidth*.65 && i.naturalHeight>=220)
  }
  if(pages.length!==1)return {state:pages.length?'ambiguous':'uncertain'}
  const image=pages[0].currentSrc
  if(!image.startsWith('https://')&&!image.startsWith('blob:'+location.origin+'/'))return {state:'unavailable'}
  const next=[...document.links].find(a=>a.getClientRects().length && a.origin===location.origin &&
    a.pathname===location.pathname && a.search===location.search && /^#p=[1-9]\d*$/.test(a.hash) &&
    Number(a.hash.slice(3))===number+1)
  const gui=location.hostname==='m.manhuagui.com' && /^\/comic\/\d+\/\d+\.html$/.test(location.pathname)
  // 已確認的同文件分頁格式。每次仍須等原站頁碼及圖片皆切換才採納。
  const fragment=gui && number<total ? location.href.split('#')[0]+'#p='+(number+1) : undefined
  return {state:'ready',page:location.href,image,total,next:number===total?undefined:next?.href||fragment}
})()
