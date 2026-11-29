// 多語言字典查詢解析（規則式，不需大型語言模型）＋繁簡轉換
import base from './dictionary.json'

let dict: any = base
let conv: { t2s: (s: string) => string; s2t: (s: string) => string } | null = null

export function setUserDictionary(user: any) {
  const d: any = structuredClone(base)
  for (const sec of ['categories', 'countries']) for (const [k, v] of Object.entries<any>(user?.[sec] || {})) {
    if (d[sec][k]) d[sec][k].terms = [...new Set([...d[sec][k].terms, ...(v.terms || [])])]
    else d[sec][k] = { zh: v.zh || k, terms: v.terms || [], sensitive: !!v.sensitive, group: v.group || 'other' }
  }
  for (const [k, v] of Object.entries<any>(user?.concepts || {})) d.concepts[k] = [...new Set([...(d.concepts[k] || []), ...v])]
  dict = d
}
export const getDictionary = () => dict

export async function loadConverter() {
  if (conv) return conv
  try {
    const OpenCC: any = await import('opencc-js')
    const t2s = OpenCC.Converter({ from: 'tw', to: 'cn' })
    const s2t = OpenCC.Converter({ from: 'cn', to: 'tw' })
    conv = { t2s, s2t }
  } catch { conv = { t2s: (s) => s, s2t: (s) => s } }
  return conv
}

export const norm = (s: string) => (s || '').normalize('NFKC').toLowerCase().replace(/[\s　]+/g, ' ').trim()

function index() {
  const out: [string, string, string][] = []
  for (const [sec, kind] of [['categories', 'category'], ['countries', 'country']] as const)
    for (const [k, v] of Object.entries<any>(dict[sec])) for (const t of [...v.terms, v.zh]) if (t) out.push([norm(t), kind, k])
  for (const [k, ts] of Object.entries<any>(dict.concepts)) for (const t of ts) out.push([norm(t), 'concept', k])
  for (const [k, ts] of Object.entries<any>(dict.modifiers)) for (const t of ts) out.push([norm(t), 'modifier', k])
  return out.sort((a, b) => b[0].length - a[0].length)
}
const contains = (text: string, term: string) =>
  /^[a-z0-9 .'\-]+$/.test(term) ? new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(text) : text.includes(term)

export interface Parsed { categories: string[]; countries: string[]; concepts: string[]; modifiers: string[]; keywords: string[]; raw: string }

export async function parseQuery(q: string): Promise<Parsed> {
  const c = await loadConverter()
  let work = ' ' + norm(c.s2t(q)) + ' '
  const r: Parsed = { categories: [], countries: [], concepts: [], modifiers: [], keywords: [], raw: q }
  const bucket: any = { category: 'categories', country: 'countries', concept: 'concepts', modifier: 'modifiers' }
  for (const [term, kind, key] of index()) {
    if (term && contains(work, term)) { if (!r[bucket[kind] as keyof Parsed].includes(key as any)) (r[bucket[kind] as keyof Parsed] as string[]).push(key); work = work.split(term).join(' ') }
  }
  for (const sw of dict.stopwords) work = work.split(norm(sw)).join(' ')
  work = work.replace(/[，,。.!！?？、/]+/g, ' ')
  for (const t of work.split(' ')) if (t && !r.keywords.includes(t)) r.keywords.push(t)
  return r
}

export async function expandTerm(term: string): Promise<string[]> {
  const c = await loadConverter()
  const n = norm(term)
  const variants = new Set([n, norm(c.t2s(n)), norm(c.s2t(n))])
  const out = new Set(variants)
  for (const [t, kind, key] of index()) {
    if (!variants.has(t)) continue
    const list = kind === 'category' ? dict.categories[key].terms : kind === 'country' ? dict.countries[key].terms : kind === 'concept' ? dict.concepts[key] : []
    list.forEach((x: string) => out.add(norm(x)))
  }
  return [...out].filter(Boolean)
}

export async function multilingualQueries(q: string): Promise<string[]> {
  const p = await parseQuery(q)
  const kw = p.keywords.join(' ')
  let terms: string[] = []
  for (const c of p.categories) terms.push(...dict.categories[c].terms.slice(0, 6))
  if (!terms.length) for (const c of p.concepts) terms.push(...dict.concepts[c].slice(0, 4))
  const countryEn = p.countries.map((c) => (dict.countries[c]?.terms || []).find((t: string) => /^[a-z ]+$/.test(t) && t.length > 3)).filter(Boolean).join(' ')
  if (!terms.length) terms = ['']
  const out = [...new Set(terms.map((t) => `${kw} ${t} ${countryEn}`.replace(/\s+/g, ' ').trim()).filter(Boolean))]
  return out.length ? out.slice(0, 10) : [q.trim()]
}

export async function searchGroups(q: string) {
  const p = await parseQuery(q)
  const groups: string[][] = []
  for (const k of p.keywords) groups.push(await expandTerm(k))
  return { parsed: p, groups }
}
