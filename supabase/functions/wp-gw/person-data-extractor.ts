import type { HTMLElement } from 'npm:node-html-parser@7.0.1'

const noise='nav,footer,aside,script,style,form,iframe,[role="navigation"],[hidden],[aria-hidden="true"],[data-nosnippet],.related,.recommend,.recommendation,.advertisement,.advert,.ad,.share,.breadcrumb'
const profileHeading=/^(?:小[檔档]案|個人資料|个人资料|人物[檔档]案|人物資料|基本資料|profile|bio(?:graphy)?)\s*[:：!！]?$/iu
const namedRow=/^(?:姓名|本名|真名|中[文國国]名|全名|英文名|full name|birth name)\s*[:：]\s*(.*)$/iu
const fieldRow=/^(?:出生日期|出生|生日|身高|身長|三[圍围]|上胸[圍围]|下胸[圍围]|腰[圍围]|臀[圍围]|內衣尺碼|罩杯|weight|height|date of birth|birth date|measurements?|bust|waist|hips?)\s*[:：]/iu
const clean=(value:string)=>value.replace(/\s+/g,' ').trim()

export function exactPerson(value:string,names:string[]) {
  const normalized=(name:string)=>name.normalize('NFKC').replace(/淩/g,'凌').toLowerCase().trim()
  return names.some(name=>normalized(name)===normalized(value))
}

// 收集獨立的文字區塊，HTML 表格及 <br> 的欄位界線仍然保留。
export function extractPersonBody(root:HTMLElement, named:(value:string)=>boolean, exact:(value:string)=>boolean,
  options:{ titleMatches:boolean; unique:boolean; structured:boolean; official:boolean },
  push:(text:string,layer:'table'|'article'|'caption')=>void,
  profile:Record<string,string|undefined>) {
  for (const el of root.querySelectorAll(noise)) el.remove()
  const candidates=root.querySelectorAll('[itemprop="articleBody"], article, main, [role="main"], .article-body, .article-content, #articleContent, .content-article, .story-content')
  const usable=candidates.filter(el=>el.text.trim().length>15)
  const scope=usable.find(el=>el.getAttribute('itemprop')==='articleBody') ||
    usable.find(el=>el.tagName==='ARTICLE' && named(el.text.slice(0,9000))) ||
    usable.find(el=>el.tagName==='ARTICLE') || usable[0] || (options.titleMatches || options.structured ? root.querySelector('body') : undefined)
  if (!scope) return
  const selector='h1,h2,h3,h4,figcaption,p,li,tr,dt,dd,div,section'
  let bound=0
  let activeName=false
  for (const node of scope.querySelectorAll(selector).slice(0,500)) {
    if ((node.tagName==='DIV' || node.tagName==='SECTION' || node.tagName==='LI') && node.querySelector(selector)) continue
    if (node.tagName==='DD' && node.previousElementSibling?.tagName==='DT') continue
    if (node.tagName==='DT' && node.nextElementSibling?.tagName!=='DD') continue
    const raw=node.tagName==='TR' ? node.querySelectorAll('th,td').map(cell=>clean(cell.text)).join('：') :
      node.tagName==='DT' ? clean(node.text)+'：'+clean(node.nextElementSibling!.text) : node.structuredText
    if (!raw || raw.length>6500) continue
    const heading=/^H[1-4]$/.test(node.tagName)
    if (heading) {
      const label=clean(raw)
      const startsProfile=options.titleMatches && options.unique && profileHeading.test(label)
      if (startsProfile || exact(label)) { activeName=true; bound=10 }
      else { activeName=false; bound=0 }
      continue
    }
    const layer=node.tagName==='TR'||node.tagName==='DT' ? 'table' : node.tagName==='FIGCAPTION' ? 'caption' : 'article'
    for (const line of raw.split(/\n|[。！？]/u).map(clean).filter(Boolean)) {
      const explicit=namedRow.exec(line)
      if (explicit && !/^(?:英文名)/u.test(line)) {
        activeName=exact(explicit[1]); bound=activeName ? 12 : 0
        if (activeName) profile.name ||= explicit[1]
        continue
      }
      const linked=options.unique && (bound>0 || options.structured || options.official) && options.titleMatches && fieldRow.test(line)
      if (named(line) || linked) push(line,layer)
      if ((activeName && bound>0 || options.official && options.unique) && /^(?:英文名|別名|艺名|藝名|alias|English name)\s*[:：]/iu.test(line)) {
        const alias=line.split(/[:：]/u).slice(1).join(':').trim().slice(0,80)
        if (/^[\p{L}\p{M}・· 、,'’-]+$/u.test(alias)) profile.aliases ||= alias
      }
      if (bound>0) bound--
    }
  }
}
