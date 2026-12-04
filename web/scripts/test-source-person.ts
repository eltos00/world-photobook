import assert from 'node:assert/strict'
import { checkedCandidate, namesFromPhoto, preservedPhotoText, NAME_PARSER_VERSION } from '../src/image-analysis/person-evidence'
import { enrichAlbumPhotos } from '../src/image-analysis/album-photo-metadata'

const headline='「內衣女神」周曉涵被要求再瘦點公開私訊為難：情何以堪－娛樂－中時新聞網'
const legacy={title:'照片',sourceTitle:headline,alt:'',snippet:'公開報導'}
const result=namesFromPhoto({...legacy,...preservedPhotoText(legacy)})
assert.equal(result.name,'周曉涵')
assert.deepEqual(result.candidates,['周曉涵'])
assert.equal(result.association,'article')
assert.equal(result.version,NAME_PARSER_VERSION)
const coolStyleHeadline='連續9年代言內衣！周曉涵成神級代言人，性感寫真花絮照讓粉絲敲碗：「想看更多！」 - COOL-STYLE 潮流生活網'
const compoundHeadline=namesFromPhoto({source_title:coolStyleHeadline})
assert.equal(compoundHeadline.name,'周曉涵')
assert.deepEqual(compoundHeadline.candidates,['周曉涵'])
assert.equal(compoundHeadline.association,'article')
assert.deepEqual(namesFromPhoto({source_title:coolStyleHeadline},['周曉涵']).candidates,['周曉涵'])
assert.equal(namesFromPhoto({title:'周曉涵分享拍攝心得！林依晨成為品牌代言人'}).association,'ambiguous')
assert.equal(namesFromPhoto({title:'品牌週年慶！周邊商品限量販售'}).name,'')
assert.equal(namesFromPhoto({title:'「内衣女神」周晓涵被要求再瘦点'}).name,'周晓涵')
assert.equal(namesFromPhoto({caption:'Pictured: Jane Doe | Photography by John Smith'}).association,'image')
assert.equal(namesFromPhoto({title:'田中美久の写真集'}).name,'田中美久')
assert.equal(namesFromPhoto({alt_text:'모델 김민수 프로필'}).name,'김민수')
assert.equal(namesFromPhoto({title:'周曉涵與林依晨同框',alt_text:'兩人合照'},['周曉涵']).association,'ambiguous')
assert.equal(namesFromPhoto({title:'時尚展',author:'周曉涵'},['周曉涵']).name,'')
assert.equal(namesFromPhoto({title:'林依晨與周曉涵同框',image_caption:'圖中人物：林依晨'},['周曉涵']).name,'林依晨')
assert.equal(checkedCandidate('John Smith',['Photography by John Smith']),'')
assert.equal(checkedCandidate('Jane Doe',['Jane Doel performed']),'')
assert.equal(checkedCandidate('Jane Doe',['Jane Doe performed']),'Jane Doe')
const person={id:7,name_zh:'周曉涵',name_original:'周曉涵',name_en:'Amanda Chou',aliases:['周晓涵']}
const batch=enrichAlbumPhotos([{image_url:'https://photos.example.org/one',title:'周曉涵與林依晨同框'}],[],[person],
  {id:20,title:'周曉涵',person_id:7,trustedPersonId:7})
assert.equal('person_confirmed' in batch[0],false)
const momoTitle = '自戀上癮女神款!柯以柔代言LaQueen內衣– momo好物開箱部落格'
assert.equal(namesFromPhoto({source_title:momoTitle}).name,'柯以柔')
assert.equal(namesFromPhoto({source_title:momoTitle,article_body_lines:['這款新品已經上市。','柯以柔代言LaQueen內衣。']}).method,'標題與文章正文')
assert.equal(namesFromPhoto({source_title:momoTitle,article_body_lines:['這次品牌邀請柯以柔代言新系列。']}).method,'標題與文章正文')
assert.equal(namesFromPhoto({source_title:'商品開箱',article_body_lines:['柯以柔代言LaQueen內衣。']}).method,'文章正文')
assert.equal(namesFromPhoto({source_title:momoTitle,article_body_lines:['林依晨代言另一品牌。']}).association,'ambiguous')
assert.equal(namesFromPhoto({source_title:'品牌活動',article_body_lines:['攝影：柯以柔']}).name,'')
console.log('來源標題、文章正文、跨語言、圖片署名、多人來源、舊欄位及相簿短測通過')
