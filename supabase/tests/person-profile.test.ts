import { parseMeasurements } from '../functions/wp-gw/measurement-parser.ts'
import { extractArticle, articleFacts } from '../functions/wp-gw/profile-article.ts'
const values=(raw:string)=>Object.fromEntries(parseMeasurements(raw).facts.map(f=>[f.key,f.value]))
Deno.test('解析實際圍度、記事日期、底圍與罩杯標記', () => {
for(const [input,expected] of [
  ['34-24-35',{bust:86.36,waist:60.96,hip:88.9}],['34/24/35',{bust:86.36,waist:60.96,hip:88.9}],
  ['B86/W61/H89',{bust:86,waist:61,hip:89}],['86、61、89 cm',{bust:86,waist:61,hip:89}],
  ['胸圍86公分、腰圍61公分、臀圍89公分',{bust:86,waist:61,hip:89}],
  ['32B',{braLabel:'32B'}],['34C',{braLabel:'34C'}],['B70',{braLabel:'B70'}],['C75',{braLabel:'C75'}],
  ['US 32B',{braLabel:'32B'}],['日規 C75',{braLabel:'C75',cup:'C75'}],
  ['上胸圍86cm 下胸圍70cm',{bust:86,under:70}],['Under-bust: 70 cm',{under:70}],
  ['三圍：32C 24 33',{braLabel:'32C',waist:60.96,hip:83.82}],
  ['身高約 1.63 m，生日 1993年8月12日',{height:163,birth:'1993-08-12'}],
  ['身高：162',{}],['1993-08-12',{}],
] as const) {
  const actual=values(input)
  if(Object.keys(actual).length!==Object.keys(expected).length||Object.entries(expected).some(([key,v])=>actual[key]!==v)) throw new Error(input+' : '+JSON.stringify(actual))
}
})
Deno.test('只擷取目標人物的正文與資料表', () => {
const article=extractArticle('https://hk.on.cc/20180505/',`<html><title>測試女星 陳小希個人檔案</title><article>
    <h1>陳小希個人檔案</h1><p>陳小希公開活動時提到身高163cm，比過去的官方身高162cm高。</p>
    <h2>小檔案</h2><p>中文名：陳小希</p><table><tr><td>三圍</td><td>32C 24 33</td></tr><tr><td>下胸圍</td><td>70 cm</td></tr></table>
    <p>姓名：王某</p><p>胸圍99cm</p><p>陳小希的生日：1993年8月12日</p>
    </article><script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2018-05-05"}</script></html>`,['陳小希'])
const facts=articleFacts(article)
if(facts.some(f=>f.key==='bust')||!facts.some(f=>f.key==='braLabel'&&f.value==='32C')||facts.filter(f=>f.key==='height').length!==2)
  throw new Error(JSON.stringify(facts))
})
