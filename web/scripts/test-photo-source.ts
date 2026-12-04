import assert from 'node:assert/strict'
import { resolvePhotoSource, resolutionLabel } from '../src/photo-browsing/photo-source'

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
