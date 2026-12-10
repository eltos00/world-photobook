import { parseBraveImages } from '../../supabase/functions/_shared/brave-image-response'
import { normalizeResult,emptyPreferences,ResultQualityRanker } from '../src/exploration/quality'
import { parseIntent } from '../src/exploration/intent'
import assert from 'node:assert/strict'
import { defaultPreference, defaultSettings, learn, plan, suggestDirection } from '../src/global-search/plan'
import { collect, rank, canKeepPhoto } from '../src/global-search/results'
import { createRound, recoveredRound, schedule } from '../src/global-search/scheduler'
import { publicBirth, publicCm } from '../src/image-analysis/public-units'

const pref=defaultPreference()
const settings={...defaultSettings(),providers:['commons','brave'] as const,topics:[0,1,2],target:5,maxCalls:2}
const config={...settings, providers:[...settings.providers]}
assert.equal(plan(config,pref)[0].topic,0)
learn(pref,'dislike','topic:0','fixture',1000)
learn(pref,'favorite','topic:2','fixture',1000)
learn(pref,'favorite','topic:2','fixture',1100)
assert.equal(pref.scores['topic:2'],10)
assert.equal(plan(config,pref)[0].topic,2)
assert.equal(new Set(plan(config,pref).map(task=>task.locale)).size,4)
assert.deepEqual(suggestDirection('日本自然光高畫質'),{topics:[7,9],languages:['ja'],region:'JP',minEdge:2048})
const t=plan(config,pref)[0]
const first={page_url:'https://commons.wikimedia.org/wiki/File:X.jpg',image_url:'https://upload.wikimedia.org/a/X.jpg',thumb:'https://upload.wikimedia.org/a/X.jpg',title:t.query,display_allowed:true,license:'CC BY 4.0',alt_text:'公開圖片替代文字',article_title:'來源文章標題'}
const raw={items:[first,{...first,image_url:first.image_url+'?utm_source=y'},{...first,image_url:''}],hidden:{minor:1},raw:4,ok:true,api_calls:1,next_cursor:30}
const results=collect(raw,t,new Set(),0,pref)
assert.equal(results.photos.length,1)
assert.deepEqual(results.rejected,{minor:1,'重複圖片':2})
assert.equal(canKeepPhoto(results.photos[0]),true)
assert.equal(canKeepPhoto({...results.photos[0],source:'brave'}),false)
assert.equal(results.photos[0].alt_text,'公開圖片替代文字')
assert.equal(results.photos[0].article_title,'來源文章標題')
const proxy='https://imgs.search.brave.com/example.png', source='https://example.org/article'
assert.equal(parseBraveImages({web:{results:[]}}),null)
const parsed=parseBraveImages({results:[{url:source,thumbnail:{src:proxy},properties:{url:source},title:'Official portrait'}, {url:proxy}]})!
assert.equal(parsed.raw,2)
assert.equal(parsed.items.length,1)
assert.equal(parsed.items[0].image_url,'')
const intent=parseIntent('官方人物風景照片', {person:'待確認的名字',brand:'',country:'',language:''},'images')
const image=normalizeResult(parsed.items[0],'brave','images',intent)!
assert.equal(image.kind,'image')
assert.equal(image.access,'thumbnail')
assert.equal(image.thumb_url,proxy)
assert.equal(image.image_url,'')
assert.equal(image.width,0)
assert.equal(new ResultQualityRanker(intent,emptyPreferences()).rank([image]).length,1)
assert.equal(normalizeResult({url:source,thumb:proxy,title:'新聞來源'},'brave','web',intent)?.kind,'source')
const a=results.photos[0]
assert.equal(rank([a,{...a,key:'b',topic:0}], 'personal',pref)[0].topic,2)
const round=createRound(config,pref), ctl=new AbortController()
let requested=0, snapshots=0
const io={active:()=>!ctl.signal.aborted,signal:ctl.signal,
  working:()=>undefined,publish:()=>undefined,checkpoint:async()=>{ snapshots++;ctl.abort() },
  fetch:async()=>{requested++;return raw}}
assert.equal(requested,0)
await schedule(round,pref,new Set(),io)
assert.equal(requested,1)
assert.equal(snapshots,1)
assert.equal(round.index,1)
assert.equal(round.tasks[2].cursor,30)
const restored=recoveredRound({...JSON.parse(JSON.stringify(round)),status:'running'})
assert.equal(restored.status,'paused')
assert.equal(restored.index,1)
assert.equal(requested,1)
assert.equal(publicBirth('1995年2月3日'),'1995-02-03')
assert.equal(publicBirth('1995-02-30'),'')
assert.equal(publicCm('1.72 m',100,240),172)
assert.equal(publicCm('5′ 7″',100,240),170.2)
assert.equal(publicCm('32 inches',35,220),81.3)
console.log(JSON.stringify({requests:requested,raw:raw.raw,accepted:results.photos.length,duplicates:1,restoredCursor:restored.index,
  previousPreference:0,nextPreference:plan(config,pref)[0].topic}))
