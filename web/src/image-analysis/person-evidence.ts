import { publicBirth, publicCm } from './public-units'
import { pageInfo } from '../persona'
import { diagnostic, requestHost } from './diagnostics'
import { sourceUrl } from './sizes'

export type PhotoEvidence = Record<string, unknown>
const text = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
const staff = /(?:攝影師?|摄影师?|写真撮影|촬영|記者|记者|編輯|编辑|執筆|作者|文／|写真提供|photo(?:graphy|grapher)? by|written by|reporter|author|editor|ภาพโดย|ảnh:|©)\s*[:：／/]|\b(?:photo(?:graphy)? by|written by)\b|©/iu
const nonPerson = /^(?:台灣|臺灣|台湾|日本|韓國|韩国|中國|中国|香港|泰國|泰国|越南|模特|女神|封面|名人|藝人|艺人)$|品牌|媒體|媒体|新聞|新闻|娛樂星聞|娛樂圖輯|新聞網|ニュース|뉴스|官方|工作室|寫真|写真|攝影|摄影|提供|代言|聯名|發表|出席|專訪|最新|全新|女星|藝人|艺人|小姐|太太|模特|攝影師|\b(?:vogue|elle|reuters|chanel|dior|fashion|media|studio|magazine|collection|gallery|photobook|portrait|cover|for|wears)\b/iu
const relation = /擔任|担任|受邀|出席|代言|(?:最新|官方)?[寫写]真(?:集|公開|发布)|写真集|(?:拍攝|拍摄|登上)(?:雜誌|杂志|封面)|接受專訪|出演|初の写真集|の(?:新作)?写真集|(?:가|이)(?=\s+(?:화보|참석))|\s+화보|\s+(?:attends|stars in|models for|poses for|on the cover|fronts|đảm nhận|tham dự|ra mắt|ขึ้นปก|ร่วมงาน)(?=$|[\s,，。:：])|(?<=\p{Script=Thai})(?:ขึ้นปก|ร่วมงาน|ถ่ายแบบ)/iu
const credit = /^(?:\s*[（(【\[])?\s*(?:攝影師?|摄影师?|記者|记者|作者|編輯|编辑|文[：:／/]|photograph(?:y|er)?|photo(?:s)? by|reporter|written by|editor|画像提供|撮影[:：]|ภาพโดย|ảnh:|©)/iu
const role = /^(?:主角|人物|台灣女星|臺灣女星|女星|藝人|艺人|演員|演员|模特兒|模特儿|姓名|本名|出演|モデル|모델|배우|model|featuring|starring|in this photo|người mẫu|chân dung|นางแบบ|นักแสดง)\s*[:：]?\s*/iu
const normalized = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()
export function evidenceText(photo: PhotoEvidence) {
  return [photo.caption, photo.image_caption, photo.alt, photo.alt_text, photo.title, photo.article_title, photo.og_title,
    photo.desc, photo.description, photo.search_excerpt, photo.og_description, photo.article_excerpt, photo.album_title, photo.file_name]
    .map(text).filter(Boolean).map(line => line.split(staff)[0].trim()).filter(Boolean)
}

export function mergePhotoEvidence(photo: PhotoEvidence, origin: PhotoEvidence) {
  const present = Object.entries(origin).filter(([, value]) =>
    value != null && value !== '' && (!Array.isArray(value) || value.length > 0))
  return { ...photo, ...Object.fromEntries(present) }
}

function validName(value: string, blocked: Set<string>) {
  const name = value.trim().replace(/^[\s[【（(「『“"']+|[\s\]】）)」』”"']+$/gu, '').trim()
  if (name.length < 2 || name.length > 65 || nonPerson.test(name) || blocked.has(normalized(name))) return ''
  if (!/^[\p{L}\p{M}・· .’'-]+$/u.test(name)) return ''
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}・]{2,12}$/u.test(name) ||
    /^[가-힣]{2,5}$/u.test(name) || /^[\p{Script=Thai}\p{M} ]{3,65}$/u.test(name)) return name
  return /^(?:\p{Lu}[\p{L}\p{M}.'’-]* ){1,5}\p{Lu}[\p{L}\p{M}.'’-]*$/u.test(name) ? name : ''
}

export function namesFromPhoto(photo: PhotoEvidence) {
  const blocked = new Set([photo.author, photo.photographer, photo.site_name, photo.brand, photo.publisher].map(text).filter(Boolean).map(normalized))
  const found = new Map<string, { name: string; method: string; score: number }>()
  function add(value: string, method: string, score: number) {
    const name = validName(value, blocked)
    if (!name) return
    const key = normalized(name)
    const old = found.get(key)
    if (!old || old.score < score) found.set(key, { name, method, score })
  }
  const sources = [
    ['圖片說明', photo.caption, 5], ['相符圖片說明', photo.image_caption, 5], ['圖片替代文字', photo.alt_text || photo.alt, 4],
    ['搜尋標題', photo.title, 3], ['文章標題', photo.article_title, 3], ['Open Graph 標題', photo.og_title, 3],
    ['相簿名稱', photo.album_title, 2], ['來源摘要', photo.desc || photo.description || photo.search_excerpt, 1],
    ['文章正文', photo.article_excerpt, 1], ['原始檔名', photo.file_name || photo.filename, 1],
  ] as const
  if (photo.album_identity_status!=='mixed') add(text(photo.album_person_name), '相簿人物資料', 2)
  const structured = Array.isArray(photo.subject_names) ? photo.subject_names.map(text).filter(Boolean) : []
  for (const name of structured) add(name, 'JSON-LD 主角', 4)
  for (const [method, input, score] of sources) {
    const line = text(input).split(staff)[0].trim().replace(/[\s，,–—/・－-]+$/u,'')
    if (!line || credit.test(line)) continue
    for (const fragment of line.split(/[｜|]/).slice(0, 1)) {
      const subject = fragment.split(relation)[0].trim().replace(/^[【「『]|[】」』]$/g, '')
      const labeled = role.test(fragment)
      const explicit = relation.test(fragment) || labeled
      const value = (explicit ? subject.replace(role, '') : method === '原始檔名' ? fragment.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ') : fragment)
        .split(/\s+[–—]\s+|[（(]|\s+(?:for|wearing|with makeup by)\s+/iu)[0].trim()
      const segments = value.split(/\s*(?:、|，|／|＆|&|和(?=[\p{L}])|與|与|\band\b|\bvà\b|\s+และ\s+)\s*/iu)
      if (explicit) {
        const names = segments.filter(piece => validName(piece, blocked))
        for (const name of names) add(name, method, names.length === segments.length ? score : 1)
      } else if (method === '相簿名稱' || method === '原始檔名' || /[｜|]/.test(line)) {
        if (segments.length > 1 && segments.every(piece => validName(piece, blocked)))
          for (const piece of segments) add(piece, method, score)
        // 單獨媒體標籤及檔名只供手動確認。
        else if (method === '原始檔名' || /\s/.test(value)) add(value, method, 1)
      }
      if (score >= 2 && !explicit) for (const name of pageInfo({ title: fragment }).names) add(name, method, 2)
    }
  }
  const ranked = [...found.values()].sort((a, b) => b.score - a.score).slice(0, 8)
  const leader = ranked[0]
  const clear = !!leader && !ranked.some(item => item !== leader && item.score >= Math.min(3, leader.score) && (leader.score < 5 || item.score >= 4))
  return { name: clear && leader.score >= 3 ? leader.name : '', candidates: ranked.map(item => item.name),
    method: clear ? leader?.method || '' : '', reliable: clear && leader.score >= 3,
    reason: !leader ? '來源文字未標示照片主角' : !clear ? '來源有多位候選，請確認照片主角' : leader.score < 3 ? '來源文字的關聯不足' : '' }
}

export async function readOrigin(photo: PhotoEvidence, signal: AbortSignal): Promise<PhotoEvidence | null> {
  const url = sourceUrl(text(photo.page_url))
  if (!url) return null
  const response = await fetch(url, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (/nosnippet|noarchive/i.test(response.headers.get('x-robots-tag') || '')) { await response.body?.cancel(); return null }
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/html')) {
    diagnostic('來源文字', '原頁回應無法解析為公開文章', { host: requestHost(url), http: response.status })
    return null
  }
  const reader = response.body.getReader()
  let markup = '', size = 0
  const decoder = new TextDecoder()
  try {
    while (size < 320_000) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      markup += decoder.decode(part.value.subarray(0, Math.max(0, 320_000 - size + part.value.byteLength)), { stream: true })
    }
    markup += decoder.decode()
  } finally { await reader.cancel().catch(() => undefined) }
  // template 文件不插入頁面，以免載入原文的圖片、腳本或嵌入物。
  const fragment = document.createElement('template')
  fragment.innerHTML = markup
  const meta = (key: string) => text(fragment.content.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content'))
  if (/nosnippet|noarchive/i.test(meta('robots')) || /cf-challenge|paywall-overlay|登入後即可閱讀|subscribe to continue reading/i.test(markup)) return null
  const subject = new Map<string, { birth?: string; height?: number }>()
  const person = (value: any) => {
    for (const p of Array.isArray(value) ? value : [value]) {
      if ([p?.['@type']].flat().some((type) => type === 'Person' || type === 'https://schema.org/Person')) {
        const name = text(p.name)
        if (name && !staff.test(name)) {
          const birth = publicBirth(String(p.birthDate || ''))
          const heightValue = typeof p.height === 'object'
            ? String(p.height?.value || '')+' '+({CMT:'cm',MTR:'m',INH:'in'}[String(p.height?.unitCode) as 'CMT'|'MTR'|'INH'] || p.height?.unitText || '')
            : text(p.height)
          const rawHeight = publicCm(heightValue,100,240)
          subject.set(name, { ...subject.get(name), ...(birth ? { birth } : {}), ...(rawHeight != null ? { height: rawHeight } : {}) })
        }
      }
    }
  }
  for (const script of Array.from(fragment.content.querySelectorAll('script[type="application/ld+json"]')).slice(0, 16)) {
    try {
      const data = JSON.parse(script.textContent || '')
      const nodes = [data, data?.['@graph'] || []].flat()
      const resolve = (entry: any) => (Array.isArray(entry) ? entry : [entry]).map((value) =>
        value?.['@id'] && !value?.['@type'] ? nodes.find((n) => n?.['@id'] === value['@id'] && n?.['@type']) : value)
      for (const node of nodes) {
        const types = [node?.['@type']].flat()
        if (types.some((type) => /(?:^|\/)ProfilePage$/.test(type))) person(resolve(node.mainEntity))
        if (types.some((type) => /(?:^|\/)(?:Article|NewsArticle|ImageObject)$/.test(type))) person(resolve(node.about))
      }
    } catch { /* 頁面結構資料不完整 */ }
  }
  const urls = new Set([photo.image_url, photo.thumb_url, photo.preview_url].map(text).filter(Boolean).map(value => value.split('?')[0]))
  const matchingImage = Array.from(fragment.content.querySelectorAll('figure img, article img')).find(img => {
    try {
      const src = img.getAttribute('data-src') || img.getAttribute('src') || ''
      return !!src && urls.has(new URL(src, response.url || url).href.split('?')[0])
    } catch { return false }
  })
  const original = text(photo.image_url)
  let filename = ''
  try { filename = decodeURIComponent(new URL(original).pathname.split('/').pop() || '') } catch { /* 原圖無檔名 */ }
  return {
    file_name: filename,
    image_caption: text(matchingImage?.closest('figure')?.querySelector('figcaption')?.textContent),
    alt_text: text(matchingImage?.getAttribute('alt')),
    article_excerpt: text(fragment.content.querySelector('article p, main article, [itemprop=articleBody]')?.textContent),
    page_language: meta('og:locale') || text(fragment.content.querySelector('[lang]')?.getAttribute('lang')) || text(markup.match(/<html[^>]*\blang=["']([^"']+)/i)?.[1]),
    site_name: meta('og:site_name') || undefined,
    article_title: text(fragment.content.querySelector('title')?.textContent),
    og_title: meta('og:title'), og_description: meta('og:description') || meta('description'),
    subject_names: [...subject.keys()],
    subject_birth: subject.size === 1 ? [...subject.values()][0].birth : undefined,
    subject_height: subject.size === 1 ? [...subject.values()][0].height : undefined,
  }
}
