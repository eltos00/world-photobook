// 僅觀察目前主文件中實際載入的漫畫頁，不讀取網站內部資料。
(() => {
  const denied = /noarchive|nosnippet|noindex/i.test(document.querySelector('meta[name="robots" i]')?.content || '') ||
    document.querySelector('meta[name="world-photobook-import"][content="deny"],meta[itemprop="isAccessibleForFree"][content="false"]') ||
    [...document.querySelectorAll('input[type=password],.captcha,.paywall,[data-paywall],#challenge-form,[aria-modal=true]')].some(n=>n.getClientRects().length)
  if (denied) return {state:'restricted'}
  const selector = '#mangaFile,#cp_img img,#readerarea img,.readForm img,.reading-content img,.chapter-content img,.comic-reader img,[data-reader] img'
  const pages = [...document.querySelectorAll(selector)].filter(i=>{
    if (!(i instanceof HTMLImageElement) || !i.complete || i.naturalWidth<220 || i.naturalHeight<160) return false
    const r=i.getBoundingClientRect(), s=getComputedStyle(i)
    return r.width>140 && r.height>120 && r.top<innerHeight && r.bottom>0 && r.right>0 && r.left<innerWidth &&
      s.visibility==='visible' && Number(s.opacity)>0 && !i.closest('aside,header,footer,.ad,.advertisement,.recommend,.guide')
  })
  if(pages.length!==1)return {state:'uncertain'}
  const image = pages[0].currentSrc
  if(!image.startsWith('https://'))return {state:'unavailable'}
  const number=Number(location.hash.match(/^#p=([1-9]\d*)$/)?.[1]||1)
  const next=[...document.links].find(a=>a.getClientRects().length && a.origin===location.origin &&
    a.pathname===location.pathname && a.search===location.search && /^#p=[1-9]\d*$/.test(a.hash) &&
    Number(a.hash.slice(3))===number+1)
  return {state:'ready',page:location.href,image,next:next?.href}
})()
