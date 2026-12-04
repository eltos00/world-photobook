export type EvidenceHit = {
  url:string; title:string; desc:string; age?:string; thumb?:string; snippets?:string[];
  leads?: {layer:string; text:string}[]; aiCitation?: boolean
}
export type SearchShape = Record<string,number>
export type ProviderHits = EvidenceHit[] & { shape?:SearchShape }
const clip = (value:unknown) => typeof value==='string' ? value.replace(/<[^>]+>/g,'').trim().slice(0,500) : ''
const list = (value:unknown): Record<string,unknown>[] => Array.isArray(value) ? value.filter(item=>item && typeof item==='object') : []
const object = (value:unknown):Record<string,unknown> => value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {}
const urlFor = (item:Record<string,unknown>) => clip(item.link || item.url || item.sourceUrl)
const source = (value:string) => {
  try { const url=new URL(value); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '' } catch { return '' }
}

export function providerWebEvidence(response:unknown,provider:'serper'|'brave',details:boolean):ProviderHits {
  const payload=object(response)
  const organic=list(provider==='serper' ? payload.organic : object(payload.web).results)
  const hits:ProviderHits=organic.map(row=>({
    url:urlFor(row),title:clip(row.title),desc:clip(row.snippet || row.description),age:clip(row.date || row.page_age || row.age),
    thumb:clip(object(row.thumbnail).src),snippets:Array.isArray(row.extra_snippets) ? row.extra_snippets.map(clip).filter(Boolean).slice(0,5) : undefined,
  }))
  if (!details) return hits
  hits.shape=Object.fromEntries(Object.entries(payload).filter(([key])=>/^[a-zA-Z][\w-]{0,44}$/.test(key))
    .map(([key,value])=>[key,Array.isArray(value) ? value.length : value==null ? 0 : 1]))
  hits.shape.organicResults=organic.length
  hits.shape.extraSnippets=hits.reduce((n,hit)=>n+(hit.snippets?.length || 0),0)
  const attach=(layer:string,row:Record<string,unknown>,text:string) => {
    const url=source(urlFor(row))
    if (!url) return
    let hit=hits.find(item=>source(item.url)===url)
    if (!hit) {
      hit={url,title:clip(row.title || row.question || row.sourceTitle),desc:''}
      hits.push(hit)
    }
    if (layer==='ai_citation') hit.aiCitation=true
    else if (text) (hit.leads ||= []).push({layer,text:clip(text)})
  }
  const graph=object(payload.knowledgeGraph)
  const graphText=Object.entries(object(graph.attributes)).filter(([key])=>/^(?:出生(?:日期)?|生日|身高|born|birth date|height)$/i.test(key))
    .map(([key,value])=>key+': '+clip(value)).join('。')
  // 摘要模組只有帶來源網址時才送去核對原頁。
  attach('knowledge_graph',{...graph,url:graph.website || graph.descriptionLink,title:graph.title}, graphText)
  if (graph.descriptionLink && graph.descriptionLink!==graph.website) attach('knowledge_graph',{...graph,url:graph.descriptionLink},clip(graph.description))
  const answer=object(payload.answerBox)
  attach('answer_box',answer,clip(answer.answer || answer.snippet || answer.content))
  for (const row of [...list(payload.peopleAlsoAsk),...list(object(payload.faq).results)].slice(0,8))
    attach('related_answer',row,clip(row.answer || row.snippet || row.description))
  for (const row of list(object(payload.infobox).results).slice(0,5))
    attach('infobox',row,clip(row.description))
  const collectCitations = (module:unknown,depth=0) => {
    if (depth>=3) return
    const entry=object(module)
    if (entry.pageToken || entry.page_token) hits.shape!.aiSummaryDeferred=1
    for (const row of [...list(entry.sources),...list(entry.references),...list(entry.citations)].slice(0,8)) {
      if (hits.filter(hit=>hit.aiCitation).length>=8) break
      attach('ai_citation',row,'')
    }
    for (const block of [...list(entry.sections),...list(entry.textBlocks),...list(entry.text_blocks)].slice(0,8))
      collectCitations(block,depth+1)
  }
  for (const module of [payload.aiOverview,payload.ai_overview,payload.aiSummary,payload.ai_summary,payload.summary]) collectCitations(module)
  hits.shape.aiCitations=hits.filter(hit=>hit.aiCitation).length
  hits.shape.citedLeads=hits.reduce((n,hit)=>n+(hit.leads?.length || 0),0)
  return hits
}
