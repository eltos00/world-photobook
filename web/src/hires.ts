// 高清化（一）：原站大圖。依常見 CMS／CDN 的網址規則推測同一張照片在原站上的較大版本，
// 由瀏覽器實際載入並比較像素寬度，確實更大才替換。圖片仍直接從原站載入，不經過任何代理，也不修改內容。

const BIG = 2400

function setParam(u: URL, keys: string[], v: string | null) {
  let hit = false
  for (const k of keys) if (u.searchParams.has(k)) { hit = true; if (v === null) u.searchParams.delete(k); else u.searchParams.set(k, v) }
  return hit
}

export function hiresCandidates(raw: string): string[] {
  const out: string[] = []
  const add = (s: string) => { if (s && s !== raw && !out.includes(s)) out.push(s) }
  let u: URL
  try { u = new URL(raw) } catch { return out }

  // Next.js／Nuxt 圖片最佳化端點：取出原始圖片網址
  if (/\/_next\/image|\/_ipx\//.test(u.pathname)) {
    const inner = u.searchParams.get('url')
    if (inner) add(new URL(inner, u.origin).href)
    const v = new URL(u.href); setParam(v, ['w'], '3840'); add(v.href)
  }
  // Wikimedia 縮圖 → 原檔
  const wm = /^(.*\/commons)\/thumb(\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+)\/[^/]+$/.exec(u.origin + u.pathname)
  if (wm) add(wm[1] + wm[2])
  // Cloudinary：移除轉換參數
  if (/\/image\/upload\//.test(u.pathname)) add(u.href.replace(/\/image\/upload\/(?:[a-z]{1,3}_[^/]+\/)+/, '/image/upload/'))
  // Blogger／Google 相簿：s0 = 原尺寸
  if (/blogger\.googleusercontent|bp\.blogspot|googleusercontent\.com/.test(u.hostname)) {
    add(u.href.replace(/\/s\d{2,4}(-[a-z0-9-]+)?\//, '/s0/').replace(/=[swh]\d{2,4}(-[a-z0-9-]+)*$/, '=s0'))
  }
  // Flickr 尺寸代碼：小圖 → 大圖（b = 1024，不需要私密碼）
  // Flickr：不改寫尺寸代碼（尊重攝影者設定的尺寸與存取限制）
  if (/staticflickr\.com|flickr\.com/.test(u.hostname)) return []
  // Shopify：_600x、_600x800、_small 等尺寸後綴
  if (/cdn\.shopify\.com|\/cdn\/shop\//.test(u.href)) {
    const v = new URL(u.href.replace(/_(\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande)(@\dx)?(?=\.\w+(\?|$))/i, ''))
    setParam(v, ['width', 'height', 'crop'], null); add(v.href)
  }
  // WordPress 等：檔名裡的尺寸（-800x1200、-scaled 保留）
  const noSize = u.href.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp)(\?|$))/i, '')
  add(noSize)
  // 常見的縮圖資料夾或後綴
  add(u.href.replace(/\/(thumbs?|thumbnails?|small|medium|resized?|preview|w\d{2,4}|\d{2,4}x\d{0,4})\//i, '/'))
  add(u.href.replace(/[-_](thumb|small|medium|s|m|sm|md)(?=\.(jpe?g|png|webp)(\?|$))/i, ''))
  add(u.href.replace(/(@1x|_1x)(?=\.)/i, '@2x'))
  // 寬度／品質參數（imgix、Contentful、Sanity、WordPress Photon 等）
  {
    const v = new URL(u.href)
    const a = setParam(v, ['w', 'width', 'mw', 'maxwidth', 'imwidth'], String(BIG))
    const b = setParam(v, ['h', 'height', 'mh', 'maxheight'], null)
    setParam(v, ['q', 'quality'], '95')
    if (setParam(v, ['resize', 'fit', 'crop'], null) || a || b) add(v.href)
  }
  return out.slice(0, 6)
}

/** 依序嘗試候選網址，回傳第一個「真的比目前大」的版本 */
export async function findLarger(raw: string, curW: number, signal?: { stop: boolean }): Promise<{ url: string; w: number; h: number } | null> {
  for (const c of hiresCandidates(raw)) {
    if (signal?.stop) return null
    const r = await probe(c)
    if (r && r.w > curW * 1.15 && r.w >= 400) return { url: c, ...r }
  }
  return null
}

function probe(src: string): Promise<{ w: number; h: number } | null> {
  return new Promise((res) => {
    const im = new Image()
    im.referrerPolicy = 'no-referrer'
    im.decoding = 'async'
    const t = setTimeout(() => { im.src = ''; res(null) }, 12000)
    im.onload = () => { clearTimeout(t); res({ w: im.naturalWidth, h: im.naturalHeight }) }
    im.onerror = () => { clearTimeout(t); res(null) }
    im.src = src
  })
}
