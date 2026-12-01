import { publicBirth, publicCm } from './public-units'
import { pageInfo } from '../persona'
import { diagnostic, requestHost } from './diagnostics'
import { sourceUrl } from './sizes'

export type PhotoEvidence = Record<string, unknown>
const text = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
const staff = /(?:攝影|摄影|写真撮影|촬영|記者|记者|編輯|编辑|執筆|執笔|文案|作者|文／|photo(?:graphy|grapher)? by|written by|author|editor|©)\b|攝影|摄影|記者|记者|編輯|编辑|執筆|執笔|作者|撮影|촬영|©/iu
const personRole = /模特[兒儿]?|偶像|女星|藝人|艺人|啦啦隊|写真集|寫真集|グラビアアイドル|モデル|女優|모델|배우|\bmodel\b/iu

export function evidenceText(photo: PhotoEvidence) {
  return [photo.title, photo.article_title, photo.og_title, photo.alt, photo.alt_text, photo.desc, photo.description, photo.search_excerpt, photo.og_description, photo.article_excerpt, photo.album_title]
    .map(text).filter(Boolean).map((line) => line.split(staff)[0].trim()).filter(Boolean)
}

export function mergePhotoEvidence(photo: PhotoEvidence, origin: PhotoEvidence) {
  const present = Object.entries(origin).filter(([, value]) =>
    value != null && value !== '' && (!Array.isArray(value) || value.length > 0))
  return { ...photo, ...Object.fromEntries(present) }
}

export function namesFromPhoto(photo: PhotoEvidence) {
  const lines = evidenceText(photo)
  const named = pageInfo({ title: lines.join(' ｜ ') }).names
  for (const line of lines) {
    const topical = line.match(/(?:^|[「『\s｜])([一-龯ぁ-んァ-ヶー・]{2,12}?)(?:の|さんの)(?:写真集|新作写真集|グラビア)/u)?.[1]
      || line.match(/(?:모델|배우)\s+([가-힣]{2,4})(?=\s|$|[,（(])/u)?.[1]
      || line.match(/(?:^|\b)(?:[Mm]odel|[Ff]eaturing)\s*[:：]?\s+([A-Z][\p{L}’'-]+(?: [A-Z][\p{L}’'-]+){1,2})/u)?.[1]
      || line.match(/(?:模特兒|模特儿|艺人|藝人|偶像)\s*[「『]([一-龯]{2,5})[」』]/u)?.[1]
    if (topical) named.push(topical)
  }
  const leading = lines.slice(0, 4).flatMap((line) => {
    const name = line.match(/^(?:【|「)?([\p{L}\p{M}・· .'-]{2,55})(?:】|」|\s*[｜|:：]|\s+[–—-]\s)/u)?.[1]?.trim()
    if (!name || personRole.test(name) || /寫真|写真|攝影|攝影師|官方|首頁|新聞|ニュース|뉴스|gallery|studio/i.test(name)) return []
    return /^[가-힣]{2,4}$|^[一-龯]{2,4}$|^[一-龯ぁ-んァ-ヶー・]{3,10}$|^(?:[A-Z][\p{L}'’-]+ ){1,3}[A-Z][\p{L}'’-]+$/u.test(name) ? [name] : []
  })
  // 搜尋標題前綴只產生候選，附攝影或品牌資訊也不會直接綁定人物。
  for (const line of lines) {
    const candidate = line.match(/^([A-Z][\p{L}’'-]+(?: [A-Z][\p{L}’'-]+){1,3}?)(?=\s+(?:vogue|chanel|dior|gucci|by|photoshoot|fashion|cover|photobook|editorial|for)\b)/iu)?.[1]
    if (candidate && /^(?:[A-Z][\p{L}’'-]+ ){1,3}[A-Z][\p{L}’'-]+$/u.test(candidate) &&
        !/\b(?:cover|fashion|studio|vogue|editorial|collection|portrait|photoshoot|featuring)\b/i.test(candidate)) leading.push(candidate)
  }
  for (const line of lines) {
    const quoted = line.match(/(?:啦啦隊(?:成員|女孩|女神)?|寫真女星|模特兒)\s*[「『]([\p{L}・·]{2,10})[」』]/u)?.[1]
    if (quoted && !personRole.test(quoted) && !/台灣|臺灣|日本|韓國|寫真|女神|美照|女孩|隊員|球隊/u.test(quoted)) leading.push(quoted)
  }
  const structured = Array.isArray(photo.subject_names) ? photo.subject_names.map(text).filter(Boolean) : []
  const firm = [...new Set([...structured, ...named])]
  return { name: firm.length === 1 ? firm[0] : '', candidates: [...new Set([...firm, ...leading])].slice(0, 8) }
}

export function checkedCandidate(raw: string, evidence: string[]) {
  const name = raw.trim().replace(/^[「"'\[]+|[」"'\]]+$/g, '')
  return /^[\p{L}\p{M}\p{N}・· .'-]{2,60}$/u.test(name) && evidence.some((line) => line.includes(name)) ? name : ''
}

export async function readOrigin(photo: PhotoEvidence, signal: AbortSignal): Promise<PhotoEvidence | null> {
  const url = sourceUrl(text(photo.page_url))
  if (!url) return null
  const response = await fetch(url, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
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
  return {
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
