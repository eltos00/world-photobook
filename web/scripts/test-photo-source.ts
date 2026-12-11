import assert from 'node:assert/strict'
import { resolvePhotoSource, resolutionLabel } from '../src/photo-browsing/photo-source'

import { normKey } from '../src/srstore'
import { canonicalSource, sourceAlbums, sourceCaption } from '../src/photo-browsing/source-album'

const root='https://photos.example.org/'
const original=root+'original.jpg'
const thumb=root+'thumbnail.jpg'
const preview=root+'preview.jpg'
const high=root+'large.jpg'
const row={image_url:original,thumb_url:thumb,preview_url:preview,large_url:high,page_url:root+'photo',width:4800,height:3200,display:true}
assert.deepEqual(resolvePhotoSource(row).tiers.map(x=>x.kind),['original','high','preview','thumb'])
assert.deepEqual(resolvePhotoSource({...row,display:false}).tiers,[{url:thumb,kind:'thumb'}])
assert.deepEqual(resolvePhotoSource({image_url:thumb,thumb_url:thumb,display:true}).tiers,[{url:thumb,kind:'thumb'}])
assert.equal(resolvePhotoSource({...row,image_url:'',engine:'pixabay',original_url:original}).tiers[0].kind,'original')
assert.equal(resolvePhotoSource({...row,engine:'pixabay'}).tiers[0].kind,'high')
assert.equal(resolvePhotoSource({...row,image_url:original+'?w=2560',engine:'unsplash'}).tiers[0].kind,'high')
const commons='https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Test.jpg/400px-Test.jpg'
assert.equal(resolvePhotoSource({thumb_url:commons,display:true}).tiers[0].url,'https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg')
assert.deepEqual(resolvePhotoSource({thumb_url:commons,display:false}).tiers,[{url:commons,kind:'thumb'}])
assert.equal(resolutionLabel(480,320),'')
assert.equal(resolutionLabel(3840,2560),'4K')
console.log('舊資料、來源授權、尺寸角色與解析度短測通過')

assert.notEqual(normKey(root+'image.jpg?id=1'),normKey(root+'image.jpg?id=2'))
assert.equal(normKey(root+'image.jpg?id=1&utm_source=test'),normKey(root+'image.jpg?id=1'))
assert.equal(canonicalSource('https://www.threads.net/@studio/post/demo?x=2'),canonicalSource('https://threads.com/@studio/post/demo'))
const photos = [{...row,id:'1'}, {...row,id:'2',page_url:root+'other'}, {...row,id:'3',page_url:root+'photo?utm_source=test'}]
assert.deepEqual(sourceAlbums(photos).list.map(group=>group.indices),[[0,2],[1]])
assert.equal(sourceCaption({source_text_type:'post',source_text:'原始內容 🌊\n#光線',description:'摘要'})?.text,'原始內容 🌊\n#光線')
console.log('來源分組、原始文字及 AI 快取的照片身分隔離通過')
