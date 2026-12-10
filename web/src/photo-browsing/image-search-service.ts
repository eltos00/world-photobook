import { gwCall } from '../api'

export const BRAVE_IMAGE_ENDPOINT='https://api.search.brave.com/res/v1/images/search'
export const imageCounts=[20,50,100,200] as const
const endpoints:Record<string,string>={
  brave:BRAVE_IMAGE_ENDPOINT,serper:'https://google.serper.dev/images',
  serpapi:'https://serpapi.com/search.json',commons:'https://commons.wikimedia.org/w/api.php',
}
type Options={q:string;provider:string;lang?:string;country?:string;region?:string;page?:number;cursor?:number;count?:number}
type Failure={message?:string;reason?:string;http_status?:number}
export const imageEndpoint=(provider:string)=>endpoints[provider] || ''

/** 固定呼叫單一圖片來源並保留爬取限制。網頁查詢有獨立入口。 */
export async function requestImages({provider,q,region,country,lang,page,cursor,count}:Options,signal?:AbortSignal) {
  const result=provider==='commons' ? await gwCall('commons_search',{q,cursor},signal) :
    await gwCall('search',{kind:'images',q,lang,country:country || (region && region!=='global' ? region.toUpperCase() : 'ALL'),
      prefer:provider,exclude:['brave','serper','serpapi','gemini'].filter(name=>name!==provider),count:count || 50,
      maxCalls:1,...(provider!=='brave' ? {page} : {})},signal)
  const failure=(Array.isArray(result?.switched) ? result.switched.at(-1) : undefined) as Failure|undefined
  const items=(Array.isArray(result?.items) ? result.items : []).flatMap((item:unknown)=>{
    if (!item || typeof item!=='object' || Array.isArray(item)) return []
    const row=item as Record<string,unknown>
    return [{...row,thumb_url:row.thumb_url || row.thumb,engine:provider==='brave' ? 'brave_images' : provider==='serper' || provider==='serpapi' ? 'google_images' : provider,
      display:provider==='commons' ? row.display_allowed!==false : false}]
  })
  return {...result,items,endpoint:imageEndpoint(provider),http_status:result?.http_status ?? failure?.http_status,
    response_type:result?.ok ? Array.isArray(result.items) ? 'images' : 'invalid' : 'error',
    error:result?.ok && !Array.isArray(result.items) ? '圖片 API 回應缺少圖片陣列' : failure?.message || result?.error,
    ok:!!result?.ok && Array.isArray(result.items)}
}

/** 保持多引擎照片牆的批次統計格式。 */
export async function braveImageBatch(options:Omit<Options,'provider'>,signal?:AbortSignal) {
  const result=await requestImages({...options,provider:'brave'},signal)
  const calls=Number(result.api_calls || 0)
  const raw=Number(result.raw ?? result.items.length)
  const status=result.ok ? 'used' : 'failed'
  return {...result,totals:{api_calls:calls,candidates:raw,deduped:result.items.length},
    per_engine:{brave_images:{name:'Brave 圖片',status,raw,calls,valid:result.items.length,ok:Number(result.ok),note:result.error}},
    errors:result.ok ? [] : [{engine:'brave_images',message:result.error || 'Brave 圖片搜尋暫不可用'}]}
}
