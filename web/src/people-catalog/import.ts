import type { CatalogCover } from './cover-types'
import { ageFromBirth } from '../image-analysis/profile-fields'

export const occupations = ['寫真偶像','模特兒','女演員','女歌手','偶像團體','啦啦隊','主持人','網紅','Cosplayer','成人演藝工作者','其他']
const categoryRules: [RegExp,string][] = [
  [/寫真偶像|グラビア/u,occupations[0]], [/模特|モデル/u,occupations[1]], [/演員|女優/u,occupations[2]],
  [/歌手|歌姫/u,occupations[3]], [/偶像|アイドル/u,occupations[4]], [/啦啦隊/u,occupations[5]],
  [/主持|主播/u,occupations[6]], [/網紅|創作者|實況主/u,occupations[7]], [/cosplayer|cosplay/iu,occupations[8]],
  [/\bAV|成人演藝/u,occupations[9]],
]
export type Region = string
export type ExternalId = { region:Region; id:string; version:string }
export type Work = { id:string; title:string; original:string|null; year:number|null; publisher:string|null; type:string; isbn:string|null; verification:string }
export type Person = {
  id:string; externalIds:ExternalId[]; region:Region; name:string; original:string|null; english:string|null;
  aliases:string[]; categories:string[]; birth:string|null; height:number|null; verification:string; reference:Record<string,string|null>;
  raw:string; works:Work[]; updated:string; visited?:string; favorite?:boolean; cover?:string|null; coverLocked?:boolean; catalogCover?:CatalogCover; isHidden?:boolean; hiddenAt?:string; created?:string; seedId?:string; seedName?:string; edited?:string[]; cloudId?:number;
  locked?:boolean; mergedInto?:string
}
export type Issue = { row:number; externalId:string; name:string; reasons:string[]; raw:string }
export type ImportPlan = { region:Region; version:string; name:string; rows:number; issues:Issue[]; entries:Person[]; duplicateWorks:number }
const headers = {
 TW:'ID | 姓名 | 英文名/藝名 | 職業類別 | 出生日期 | 身高(cm) | 三圍(公開/二手參考) | 罩杯(公開/二手參考) | 資料來源 | 資料性質備註 | 出版寫真集書目 | 出版社/書目來源 | 書目查證狀態 | 備註 | 資料處理狀態',
 JP:'ID | 中文/常用名 | 外文/日文名 | 職業類別 | 出生日期 | 身高(cm) | 三圍 | 罩杯 | 寫真集/寫真書名',
} as const
export const normalizeName = (value:string) => value.normalize('NFKC').toLowerCase().replace(/[\s・·・･'’_-]+/gu,'')
const split = (value:string) => value.split(/[；;、]/u).map(x=>x.trim()).filter(Boolean)
const present = (value:string|undefined) => value && !/^(?:[-—]+|未知|待查|不詳|無資料|N\/A)$/iu.test(value) ? value : null
const aliasList = (value:string|undefined) => [...new Set(split(value || '').flatMap(item=>item.split(/\s*[/／]\s*/u)).filter(Boolean))]
const words = (value:string|undefined) => [...new Set(split(value || '').flatMap(job=>{
  const names = categoryRules.filter(([rule])=>rule.test(job)).map(([,label])=>label)
  return names.length ? names : ['其他']
}))]
export function personNames(person:Person) { return [person.name,person.original,person.english,...person.aliases].filter((v):v is string=>!!v) }
function worksFrom(text:string|undefined, publisher:string|undefined, verification:string|undefined) {
  const works = new Map<string,Work>()
  let duplicates=0
  for (const entry of (text || '').split(/[；;]/u).map(x=>x.trim()).filter(Boolean)) {
    if (/^(?:待查|未查證|未知|無公開|尚未查證)/u.test(entry)) continue
    const meta=entry.match(/[（(]([^）)]+)[）)]\s*$/u)
    const year=meta?.[1].match(/\b(19\d{2}|20\d{2})\b/u)?.[1]
    const isbn=entry.match(/\bISBN\s*[:：]?\s*([\d-]{9,19}[\dX])/i)?.[1]?.replace(/-/g,'') || null
    const title=(meta ? entry.slice(0,meta.index) : entry).trim()
    if (!title) continue
    const type=/團體|グループ/u.test(entry) ? '團體寫真' : /電影|映画/u.test(entry) ? '電影寫真' : /圖文|散文|小說|自傳/u.test(entry) ? '圖文書' : /寫真|写真/u.test(entry) ? '個人寫真' : '其他出版作品'
    const key=(isbn || normalizeName(title))+'|'+(year || '')
    if (works.has(key)) { duplicates++; continue }
    works.set(key,{id:key,title,original:null,year:year ? Number(year) : null,publisher:present(publisher),
      type,isbn,verification:present(verification) || '待查證'})
  }
  return {works:[...works.values()],duplicates}
}
function taiwan(c:string[]) {
  const [,name,aka,job,birth,height,bwh,cup,source,nature,books,publisher,verified,note,status]=c
  const aliases=aliasList(aka)
  return {name,original:null,english:aliases.find(x=>/^[\p{Script=Latin}\p{M} .’'-]+$/u.test(x)) || null,aliases,job,birth,height,
    bibliography:worksFrom(books,publisher,verified), reference:{三圍:present(bwh),罩杯:present(cup),來源:present(source),資料性質:present(nature),備註:present(note),原檔狀態:present(status)}}
}
function japan(c:string[]) {
  const [,name,original,job,birth,height,bwh,cup,books]=c
  const aliases=aliasList(original)
  return {name,original:aliases[0] || null,english:aliases.find(x=>/^[\p{Script=Latin}\p{M} .’'-]+$/u.test(x)) || null,aliases,job,birth,height,
    bibliography:worksFrom(books,undefined,undefined), reference:{三圍:present(bwh),罩杯:present(cup),來源:null,資料性質:'附件未提供個別來源，待查證'}}
}
export function parseCatalog(text:string, name:string, version:string, now=new Date()):ImportPlan {
  const lines = text.replace(/^\uFEFF/u,'').split(/\r?\n/u)
  const key = (s:string) => s.split('|').map(x=>x.trim()).join('|')
  const region=(Object.keys(headers) as (keyof typeof headers)[]).find(region=>key(headers[region])===key(lines[0] || ''))
  if (!region) throw new Error('標題與台灣或日本 TXT 欄位不相符')
  const plan:ImportPlan={region,version,name,rows:0,issues:[],entries:[],duplicateWorks:0}
  const input = lines.slice(1).flatMap((raw,i)=>raw.trim() ? [{raw,row:i+2,c:raw.split('|').map(x=>x.trim())}] : [])
  const counts=new Map<string,number>()
  const names=new Map<string,number>()
  for (const {c} of input) {
    counts.set(c[0],(counts.get(c[0]) || 0)+1)
    for (const n of new Set([c[1],...aliasList(c[2])].filter(Boolean).map(normalizeName))) names.set(n,(names.get(n) || 0)+1)
  }
  for (const {raw,row,c} of input) {
    plan.rows++
    const reasons:string[]=[]
    const externalId=c[0]
    const name=c[1] || ''
    if (c.length !== (region==='TW' ? 15 : 9)) reasons.push('欄位數錯誤')
    if (!new RegExp('^'+region.toLowerCase()+'-\\d+$').test(externalId) || counts.get(externalId)!>1) reasons.push('外部 ID 無效或重複')
    if (!name || /待補姓名|姓名未公開|^未命名|占位|佔位|^待確認/u.test(name)) reasons.push('占位紀錄')
    if ([name,...aliasList(c[2])].some(n=>(names.get(normalizeName(n)) || 0)>1)) reasons.push('同名或別名重複')
    const data = (region==='TW' ? taiwan : japan)(c)
    const birth=present(data.birth)
    const age=birth ? ageFromBirth(birth,now) : null
    if (age===null) reasons.push(birth ? '出生日期無效' : '年齡未確認')
    else if (age<18) reasons.push('未成年')
    if (/已故|逝世|過世|去世|\(故\)|飯島愛|紅音螢|紅音ほたる/u.test(raw)) reasons.push('已故或待確認生卒')
    const height=Number(data.height)
    if (present(data.height) && (!Number.isFinite(height) || height<100 || height>240)) reasons.push('身高欄位格式錯誤')
    if (!data.job || /^品牌$/u.test(data.job)) reasons.push('職業待確認')
    plan.duplicateWorks+=data.bibliography.duplicates
    if (reasons.length) { plan.issues.push({row,externalId,name,reasons,raw}); continue }
    plan.entries.push({id:'',externalIds:[{region,version,id:externalId}],region,name,original:data.original,english:data.english,
      aliases:data.aliases,categories:words(data.job),birth,height:height||null,verification:'匯入參考，待查證',reference:data.reference,
      raw,works:data.bibliography.works.map(work=>({...work,original:region==='JP' ? work.title : null})),updated:now.toISOString()})
  }
  return plan
}
