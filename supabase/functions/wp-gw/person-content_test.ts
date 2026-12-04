import { deepStrictEqual, equal, throws } from 'node:assert/strict'
import { extractArticle, articleAllowed, articleFacts, identityText } from './profile-article.ts'
import { articleObservation, measurementSnippetObservations, mergeObservations } from './person-profile.ts'
import { providerWebEvidence } from './web-search-evidence.ts'
import { parseMeasurements } from './measurement-parser.ts'
import { researchPerson, taskQuery } from './person-research.ts'
import { setTestDb } from './db.ts'

Deno.test('供應商保留搜尋結構與公開來源線索',()=>{
  const url='https://www.nownews.com/news/1'
  const lead='https://www.elle.com/profile'
  const google=providerWebEvidence({organic:[{title:'Jane Roe',link:url,snippet:'Height: 170 cm'}],
    answerBox:{title:'Jane Roe',link:url,answer:'170 cm'},knowledgeGraph:{title:'Jane Roe',website:url,attributes:{height:'170 cm'}},
    peopleAlsoAsk:[{question:'Jane Roe date of birth?',link:url,snippet:'2000-01-02'}],
    ai_overview:{page_token:'deferred-token',text_blocks:[{citations:[{title:'未寫姓名的原頁',link:lead}]}]}},'serper',true)
  equal(google.shape?.organicResults,1)
  deepStrictEqual(google[0].leads?.map(entry=>entry.layer),['knowledge_graph','answer_box','related_answer'])
  equal(google[1].url,lead)
  equal(google[1].aiCitation,true)
  equal(google[1].leads,undefined)
  equal(google.shape?.aiCitations,1)
  equal(google.shape?.aiSummaryDeferred,1)
  const brave=providerWebEvidence({web:{results:[{title:'Jane Roe',url,description:'Profile',extra_snippets:['Height: 170 cm']}]},
    infobox:{results:[{title:'Jane Roe',url,description:'Profile'}]},faq:{results:[{title:'Jane Roe',url,answer:'2000'}]}},'brave',true)
  equal(brave.shape?.extraSnippets,1)
  equal(brave[0].leads?.length,2)
})

const source='https://www.nownews.com/news/9020'
const article=(date:string,body:string)=>'<html><head><title>林予安 人物檔案</title><meta property="article:published_time" content="'+date+'"></head><body><main><article>'+body+'</article></main></body></html>'

Deno.test('來源姓名比對只讀取公開正文段落',()=>{
  const content=identityText(article('2025-11-11','<h1>品牌發表</h1><aside><p>推薦影片</p></aside><p>林予安代言新系列。</p><div class="related"><p>推薦文章</p></div>'))
  deepStrictEqual(content.article_body_lines,['林予安代言新系列。'])
  equal(content.article_title,'品牌發表')
  equal(articleAllowed('https://www.momoshop.com.tw/blog/fashion/123/'),true)
  equal(articleAllowed('https://www.momoshop.com.tw/goods/GoodsDetail.jsp'),false)
  throws(()=>identityText(article('2025-11-11','<div class="paywall-overlay">登入後即可閱讀</div>')))
})

Deno.test('同頁擷取獨立欄位及有主詞的人物表格，略過推薦區與存取限制',()=>{
  const parsed=extractArticle(source,article('2025-11-11',`<nav>林予安身高188cm</nav><h1>林予安</h1><div>出生日期：1993年5月12日<br/>身高：168 cm</div>
    <dl><dt>英文名</dt><dd>Jane Roe</dd></dl><figure><figcaption>林予安分享拍攝心得</figcaption></figure>
    <section class="recommend"><p>林予安身高177cm</p></section>`),['林予安'])
  deepStrictEqual(Object.fromEntries(articleFacts(parsed).map(f=>[f.key,f.value])),{birth:'1993-05-12',height:168})
  equal(parsed.profile?.aliases,'Jane Roe')
  const untitled = article('2025-11-11','<h1>品牌活動</h1><p>林予安出席活動。</p><p>林予安身高：168 cm。</p>')
    .replace('<title>林予安 人物檔案</title>','<title>品牌活動</title>')
  const fromBody = extractArticle(source,untitled,['林予安'])
  equal(fromBody.profile?.name,'林予安')
  equal(articleFacts(fromBody).some(fact=>fact.key==='height' && fact.value===168),true)
  throws(()=>extractArticle(source,untitled,['陳小平']))
  throws(()=>extractArticle(source,article('2025-11-11','<div class="paywall-overlay">登入後即可閱讀</div>'),['林予安']))
})

Deno.test('尺寸制度與發布版本分開保存',()=>{
  const facts=(line:string)=>Object.fromEntries(parseMeasurements(line).facts.map(f=>[f.key,f.value]))
  deepStrictEqual(facts('三圍：32B、24、34'),{braLabel:'32B',waist:60.96,hip:86.36})
  deepStrictEqual(facts('B86/W61/H89'),{bust:86,waist:61,hip:89})
  equal(facts('日規尺碼：B70').braLabel,'B70')
  equal(facts('內衣尺碼：34C').braLabel,'34C')
  equal(facts('E罩杯').braLabel,'E')
  equal(facts('E CUP').braLabel,'E')
  const hit = {url:'https://style.udn.com/style/story/8000/12345',title:'林予安專訪',
    desc:'關於林予安。生日：1993.05.12，三圍：32B‧25‧34. 星座：雙魚座。',age:'Sep 5, 2024'}
  const snippets = measurementSnippetObservations([hit],['林予安'],'1993-05-12','2026-12-04T00:00:00Z')
  equal(snippets[0].disclosure,'search-snippet')
  equal(snippets[0].updated,'2024-09-05')
  deepStrictEqual(snippets[0].fields,{braLabel:'32B',waist:63.5,hip:86.36})
  equal(measurementSnippetObservations([{...hit,desc:'林予安高中時，三圍：32B‧25‧34. 星座：雙魚座。'}],['林予安'],'1993-05-12','2026-12-04T00:00:00Z').length,0)
  equal(measurementSnippetObservations([{...hit,url:'https://unknown.example/story',desc:hit.desc}],['林予安'],'1993-05-12','2026-12-04T00:00:00Z').length,0)
  deepStrictEqual(parseMeasurements('胸部從32E躍升至34G').facts.filter(fact=>fact.key==='braLabel').map(fact=>fact.value),['32E','34G'])
  const date='2026-12-04T00:00:00Z'
  const one=articleObservation(extractArticle(source,article('2020-01-01','<h1>林予安</h1><p>三圍：32B、24、34</p>'),['林予安'],true),'nownews.com/news/9020',date,'1993-05-12',true,new Map(),true)
  const two=articleObservation(extractArticle(source,article('2024-01-01','<h1>林予安</h1><p>三圍：88、64、90 cm</p>'),['林予安'],true),'nownews.com/news/9020',date,'1993-05-12',true,new Map(),true)
  equal(mergeObservations([one,two]).length,2)
  equal(one.fields.bust,undefined)
  equal(two.fields.braLabel,undefined)
  const ref=articleObservation(extractArticle(source,article('2024-01-01','<h1>林予安</h1><p>三圍：88、64、90 cm</p>'),['林予安']), '',date,'1993-05-12',true,new Map(),true)
  equal(ref.fields.bust,undefined)
  const dated = articleObservation(extractArticle(source,article('2024-01-01',
    '<p>林予安高中時為 C CUP。</p><p>林予安產後報導記載 E罩杯。</p>'),['林予安']), '',date,'1993-05-12',false,new Map(),true)
  equal(dated.disclosure,'historical-report')
  equal(dated.updated,'2024-01-01')
  equal(dated.fields.braLabel,'E')
  equal(dated.facts?.some(fact=>fact.value==='C'),false)
})

Deno.test('僅來源人名的罩杯補查使用已核對的成人日期及可信原頁',async ()=>{
  const checkedAt = '2026-12-04T00:00:00Z'
  const reference = {url:'https://www.wikidata.org/entity/Q98765', official:false, checkedAt,
    fields:{birth:'1993-05-12',encyclopediaUrl:'https://zh.wikipedia.org/wiki/林予安',officialUrl:source}}
  const evidence = extractArticle(source,article('2024-01-01','<h1>林予安</h1><p>三圍：34C、24、34</p>'),['林予安'],true)
  const birthRecord = {field:'birth',state:'found',attempted:1,result:{observations:[reference]}}
  let history = [birthRecord]
  let savedArticles = [{evidence,status:'ok',url_key:'nownews.com/news/9020'}]
  let saved: {result:{observations:{fields:Record<string,unknown>}[]}} | undefined
  const stub = {
    from(table:string) {
      const rows = table==='wp_person_research_tasks' ? history : table==='wp_person_research_articles' ?
        (savedArticles.length ? savedArticles : [{url_key:'nownews.com/news/9020'}]) : []
      const chain = { select:()=>chain, eq:()=>chain, limit:()=>chain, upsert:()=>chain,
        update:(value:NonNullable<typeof saved>)=>{ if (table==='wp_person_research_tasks') saved=value; return chain },
        then: (resolve:(value:{data:unknown;error:null})=>unknown) => resolve({data:rows,error:null}) }
      return chain
    },
    rpc:()=>Promise.resolve({ data:'claim',error:null }),
  }
  setTestDb(stub as unknown as Parameters<typeof setTestDb>[0])
  try {
    const request = {field:'measurements',name:'林予安',source,language:'zh-TW',readArticles:false}
    const unexpectedSearch = () => { throw new Error('已保存原頁不應再查詢') }
    const result = await researchPerson(request,unexpectedSearch)
    equal(result.state,'found')
    equal(result.apiCalls,0)
    equal(saved?.result.observations[0].fields.braLabel,'34C')
    equal(saved?.result.observations[0].fields.waist,60.96)
    equal(taskQuery('cup',['林予安'],0,'zh-TW'),'"林予安" 三圍')
    equal(taskQuery('cup',['林予安'],0,'zh-TW'),taskQuery('bust',['林予安'],0,'zh-TW'))
    equal(taskQuery('braLabel',['林予安'],0,'zh-TW'),'"林予安" 內衣尺碼')
    history=[]
    saved=undefined
    const unverified = await researchPerson(request,unexpectedSearch)
    equal(unverified.state,'missing')
    equal(unverified.apiCalls,0)
    equal(saved,undefined)
    // 即使摘要引用的標題沒有姓名，也應先讀取引用原頁。第三方文章尺寸維持待核實。
    history=[{...birthRecord,result:{observations:[{...reference,fields:{...reference.fields,officialUrl:''}}]}}]
    savedArticles=[]
    const oldFetch=globalThis.fetch
    try {
      globalThis.fetch = (input) => Promise.resolve(new Response(String(input).endsWith('/robots.txt') ? 'User-agent: *' :
        article('2024-01-01','<p>林予安出席發表會。</p><p>林予安身高168 cm，三圍：34C、24、34。</p>')
          .replace('<title>林予安 人物檔案</title>','<title>品牌活動</title>'),{ headers:{'Content-Type':String(input).endsWith('/robots.txt')?'text/plain':'text/html'} }))
      const cited = await researchPerson({...request,source:'https://example.org/photo',readArticles:true},async search=>{
        equal(search.q,'"林予安" 三圍')
        return {ok:true,api_calls:1,results:[{url:source,title:'品牌活動',desc:'',aiCitation:true}]}
      })
      equal(cited.state,'missing')
      equal(cited.apiCalls,1)
      equal(cited.result?.articleReads?.[0]?.status,'ok')
      equal(cited.result?.observations?.[0]?.fields.height,168)
      equal(cited.result?.observations?.[0]?.fields.braLabel,undefined)
      const snippet = await researchPerson({...request,source:'https://example.org/photo'},async ()=>({
        ok:true,api_calls:1,results:[{url:'https://style.udn.com/style/story/8000/12345',title:'林予安專訪',
          desc:'關於林予安。生日：1993.05.12，三圍：32B‧25‧34. 星座：雙魚座。',age:'2024-09-05'}],
      }))
      equal(snippet.state,'found')
      equal(snippet.result?.articleReads?.length,0)
      equal(snippet.result?.observations?.[0]?.disclosure,'search-snippet')
      equal(snippet.result?.observations?.[0]?.fields.braLabel,'32B')
      const cupOnly = await researchPerson({...request,field:'braLabel',source:'https://example.org/photo'},async search=>{
        equal(search.q,'"林予安" 內衣尺碼')
        return {ok:true,api_calls:1,results:[{url:'https://style.udn.com/style/story/8000/12345',title:'林予安專訪',
          desc:'林予安出席活動談 B 罩杯。',age:'2024-09-05'}]}
      })
      equal(cupOnly.state,'missing')
      equal(cupOnly.result?.braSizeChecked,true)
    } finally { globalThis.fetch=oldFetch }
  } finally {
    setTestDb(null)
  }
})
