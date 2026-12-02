import assert from 'node:assert/strict'
import { isSearchPersonName, namesFromPhoto } from '../src/image-analysis/person-evidence'

const headline = '邵雨薇性感美胸大放送粉絲被事業線迷倒幸福喊：女神降臨｜鏡週刊Mirror Media'
assert.equal(namesFromPhoto({source_title:headline}).name,'邵雨薇')
assert.equal(namesFromPhoto({article_title:headline,author:'王小明'}).reliable,true)
assert.deepEqual(namesFromPhoto({title:'邵雨薇與林依晨現身活動｜攝影：鄭小明'}).candidates,['邵雨薇','林依晨'])
assert.equal(namesFromPhoto({title:'邵雨薇與林依晨現身活動'}).reliable,false)
assert.equal(namesFromPhoto({title:headline,image_caption:'林依晨'}).name,'林依晨')
assert.equal(namesFromPhoto({article_excerpt:'邵雨薇分享拍片心得'}).reliable,false)
assert.equal(namesFromPhoto({subject_names:['Ivy Chen']}).name,'Ivy Chen')
assert.equal(namesFromPhoto({title:'攝影：邵雨薇｜寫真集精選'}).candidates.length,0)
assert.equal(isSearchPersonName('邵雨薇'),true)
assert.equal(isSearchPersonName('Ivy Chen'),true)
assert.equal(isSearchPersonName('重甲'),false)
assert.equal(isSearchPersonName('台灣啦啦隊寫真'),false)
console.log('人物查詢短測通過')
