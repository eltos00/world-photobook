import { ref } from 'vue'
import { sourceUrl } from '../image-analysis/sizes'
import { normalizeSearchImage, searchViewerPhoto } from '../photo-browsing/search-result'
import { resolvePhotoSource } from '../photo-browsing/photo-source'
import type { CatalogCover, CoverQueue } from './cover-types'
import type { CollectionRun } from './collection'
import { editablePersonFields, mergeSeedRows, seedManifest, seedPeople } from './seed'
import { normalizeName, personNames, type ImportPlan, type Issue, type Person } from './import'

const stores = ['persons','photos','person_photos','person_albums','photobook_photos','import_batches','pending_matches','person_field_history','catalog_meta','collection_runs','photo_favorites','favorite_albums','photo_associations','cover_queues'] as const
type Store = typeof stores[number]
export type Photo = { id:string; image_url:string; thumb_url:string; page_url:string; title:string; license:string; artist:string; display:true; source_id?:string; hash?:string; originalUrl?:string; previewUrl?:string; highResolutionUrl?:string; width?:number; height?:number; provider?:string; acquiredAt?:string }
type Link = {id:string; personId:string; photoId:string; removed?:boolean; favorite?:boolean}
export type Album = {id:string; personId:string; title:string; photoIds:string[]}
type BookLink = Link & {bookId:string}
export type Pending = {id:string; photo:Photo; personIds:string[]; reason:string}
export type Batch = {id:string; name:string; version:string; imported:string; rows:number; added:number; updated:number; issues:Issue[]; duplicateWorks:number}
export const catalogChanged = ref(0)
export const catalogOwner=ref('guest')
const connections=new Map<string,Promise<IDBDatabase>>()
let manifestRequest:ReturnType<typeof seedManifest>|undefined
const ownerKey = 'wp-catalog-owner'
export function allowLocalCatalog(verified = false, sessionOwner = '') {
  try {
    const stored = JSON.parse(localStorage.getItem('wp-auth') || '{}')
    const id = sessionOwner || (typeof stored.user?.id==='string' ? stored.user.id : '')
    if (verified && id) localStorage.setItem(ownerKey,id)
    return id && localStorage.getItem(ownerKey)===id ? id : ''
  } catch { return '' }
}
function open() {
  const owner=catalogOwner.value
  const existing=connections.get(owner)
  if (existing) return existing
  const request=indexedDB.open('wp-people-catalog-'+owner,5)
  request.onupgradeneeded=event=>{
    for (const name of stores) {
      if (request.result.objectStoreNames.contains(name)) continue
      const store=request.result.createObjectStore(name,{keyPath:'id'})
      if (['person_photos','person_albums','photobook_photos','person_field_history','collection_runs'].includes(name)) store.createIndex('person','personId')
    }
    const tx=request.transaction!
    const photos=tx.objectStore('photos')
    if (!photos.indexNames.contains('source')) photos.createIndex('source','source_id')
    if (!photos.indexNames.contains('hash')) photos.createIndex('hash','hash')
    const links=tx.objectStore('person_photos')
    if (!links.indexNames.contains('photo')) links.createIndex('photo','photoId')
    const people=tx.objectStore('persons')
    if (!people.indexNames.contains('seed')) people.createIndex('seed','seedId')
    if (event.oldVersion>0 && event.oldVersion<4) migrateSearchFavorites(tx)
  }
  const ready=result(request).then(async db=>{
    db.onversionchange=()=>{db.close();connections.delete(owner)}
    try { await initialize(db) }
    catch (error) { db.close();throw error }
    return db
  }).catch(error=>{connections.delete(owner);throw error})
  connections.set(owner,ready)
  return ready
}
async function initialize(db:IDBDatabase) {
  const meta=await execute(db,['catalog_meta'],'readonly',tx=>result(tx.objectStore('catalog_meta').get('seed'))) as {version:number}|undefined
  try {
    manifestRequest ||= seedManifest().catch(error=>{manifestRequest=undefined;throw error})
    const manifest=await manifestRequest
    if (meta && meta.version>=manifest.version) return
    const incoming=await seedPeople(manifest)
    await execute(db,['persons','catalog_meta'],'readwrite',async tx=>{
      const data=tx.objectStore('catalog_meta')
      const latest=await result(data.get('seed'))
      if (latest?.version>=manifest.version) return
      const people=tx.objectStore('persons')
      const merged=mergeSeedRows(incoming,await result(people.getAll()))
      for (const person of merged.records) people.put(person)
      data.put({id:'seed',version:manifest.version,conflicts:merged.conflicts})
    })
  } catch (error) {
    if (!meta) throw error
  }
}
function result<T>(request:IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
async function transaction<T>(names:Store[], mode:IDBTransactionMode, work:(tx:IDBTransaction)=>Promise<T>) {
  return execute(await open(),names,mode,work)
}
async function execute<T>(db:IDBDatabase,names:Store[],mode:IDBTransactionMode,work:(tx:IDBTransaction)=>Promise<T>) {
  const tx=db.transaction(names,mode)
  const completion=new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error || new Error('本機資料寫入已取消'))
    tx.onerror=()=>reject(tx.error)
  })
  try {
    const value=await work(tx)
    await completion
    if (mode==='readwrite' && !names.includes('catalog_meta') && !(names.length===1 && names[0]==='cover_queues')) catalogChanged.value++
    return value
  } catch (error) {
    try { tx.abort() } catch { /* 交易已結束 */ }
    await completion.catch(()=>{})
    throw error
  }
}
export function list<T>(name:Store) {
  return transaction([name],'readonly',tx=>result(tx.objectStore(name).getAll()) as Promise<T[]>)
}
export function listPeople() {return list<Person>('persons')}
export function catalogInitialization(){
  return transaction(['catalog_meta'],'readonly',tx=>result(tx.objectStore('catalog_meta').get('seed')) as Promise<{version:number;conflicts:string[]}|undefined>)
}
export function getPerson(id:string) {
  return transaction(['persons'],'readonly',async tx=>{const people=tx.objectStore('persons');return (await result(people.get(id)) || await result(people.index('seed').get(id))) as Person|undefined})
}
export async function setPeopleHidden(ids:string[], hidden:boolean) {
  await transaction(['persons'],'readwrite',async tx=>{
    const store=tx.objectStore('persons')
    const at=new Date().toISOString()
    for (const id of new Set(ids)) {
      const person=await result(store.get(id)) as Person|undefined
      if (person && !person.mergedInto) store.put({...person,isHidden:hidden,hiddenAt:hidden ? at : undefined})
    }
  })
}
export function setPeopleFavorite(ids:string[], favorite:boolean) {
  return transaction(['persons','person_field_history'],'readwrite',async tx=>{
    const store=tx.objectStore('persons')
    const history=tx.objectStore('person_field_history')
    const at=new Date().toISOString()
    for (const id of new Set(ids)) {
      const before=await result(store.get(id)) as Person|undefined
      if (!before || before.mergedInto) throw new Error('找不到人物')
      if (Boolean(before.favorite)===favorite) continue
      history.put({id:crypto.randomUUID(),personId:id,at,before})
      store.put({...before,favorite,updated:at})
    }
  })
}
export function readCoverQueue() {
  return transaction(['cover_queues'],'readonly',tx=>result(tx.objectStore('cover_queues').get('active')) as Promise<CoverQueue|undefined>)
}
export function editCoverQueue(edit:(current:CoverQueue|undefined)=>CoverQueue|undefined, candidate?:CatalogCover) {
  return transaction(candidate ? ['cover_queues','persons'] : ['cover_queues'],'readwrite',async tx=>{
    const store=tx.objectStore('cover_queues')
    const current=await result(store.get('active')) as CoverQueue|undefined
    const updated=edit(current)
    if (!updated) return current
    if (candidate) {
      const people=tx.objectStore('persons')
      const person=await result(people.get(candidate.personId)) as Person|undefined
      if (person && !person.mergedInto && !(updated.skipHidden && person.isHidden) &&
          !person.cover && !person.coverLocked && (updated.refreshAuto || !person.catalogCover || person.catalogCover.needsRepair) && !person.catalogCover?.coverLocked && person.catalogCover?.coverMode!=='manual') {
        await result(people.put({...person,catalogCover:candidate}))
        const saved=await result(people.get(candidate.personId)) as Person|undefined
        if (saved?.catalogCover?.coverUpdatedAt!==candidate.coverUpdatedAt || saved.catalogCover.coverThumbnail!==candidate.coverThumbnail) throw new Error('封面寫入後無法讀取')
        const task=updated.tasks.find(item=>item.personId===candidate.personId)
        if (task) Object.assign(task,{stored:true,card:'waiting',coverUpdatedAt:candidate.coverUpdatedAt})
      } else {
        const task=updated.tasks.find(item=>item.personId===candidate.personId)
        if (task) Object.assign(task,{status:'skipped',failure:person?.isHidden ? 'hidden' : 'existing',reason:'人物狀態或使用者設定已變更'})
      }
    }
    store.put(updated)
    return updated
  })
}
export function readCoverMiss(id:string,provider:string) {
  return transaction(['catalog_meta'],'readonly',tx=>result(tx.objectStore('catalog_meta').get('cover-miss-v2:'+provider+':'+id)) as Promise<{until:number}|undefined>)
}
export function rememberCoverMiss(id:string,provider:string) {
  return transaction(['catalog_meta'],'readwrite',async tx=>{
    await result(tx.objectStore('catalog_meta').put({id:'cover-miss-v2:'+provider+':'+id,until:Date.now()+3*60*60*1000}))
  })
}
export function recordCoverCard(cover:CatalogCover,displayed:boolean) {
  const tables:Store[]=displayed ? ['cover_queues'] : ['cover_queues','persons']
  return transaction(tables,'readwrite',async tx=>{
    if (!displayed) {
      const people=tx.objectStore('persons')
      const person=await result(people.get(cover.personId)) as Person|undefined
      if (!person?.catalogCover || person.catalogCover.needsRepair || person.catalogCover.coverUpdatedAt!==cover.coverUpdatedAt ||
          person.catalogCover.coverPhotoId!==cover.coverPhotoId) return
      people.put({...person,catalogCover:{...person.catalogCover,needsRepair:true}})
    }
    const queues=tx.objectStore('cover_queues')
    const queue=await result(queues.get('active')) as CoverQueue|undefined
    const task=queue?.tasks.find(item=>item.personId===cover.personId && item.coverUpdatedAt===cover.coverUpdatedAt)
    if (!queue || !task || task.status!=='completed' || task.card===(displayed ? 'displayed' : 'failed')) return
    task.card=displayed ? 'displayed' : 'failed'
    if (!displayed) Object.assign(task,{status:'failed',failure:'image',reason:'圖鑑封面載入失敗，待修復'})
    queues.put(queue)
    return queue
  })
}
export async function personCounts() {
  const [links,previews]=await Promise.all([list<Link>('person_photos'),linkedPreviewFavorites()])
  const counts=new Map<string,number>()
  function add(id:string){counts.set(id,(counts.get(id) || 0)+1)}
  for (const link of links) if (!link.removed) add(link.personId)
  for (const match of previews) for (const personId of match.personIds) add(personId)
  return counts
}
function comparePlans(plans:ImportPlan[], existing:Person[]) {
  const active=existing.filter(person=>!person.mergedInto)
  const external=new Map(active.flatMap(person=>person.externalIds.map(x=>[x.region+'|'+x.id,person] as const)))
  const names=new Map<string,Set<string>>()
  for (const person of active) for (const name of personNames(person)) {
    const key=normalizeName(name)
    const ids=names.get(key) || new Set<string>()
    ids.add(person.id)
    names.set(key,ids)
  }
  return plans.map(plan=>{
    const issues=[...plan.issues]
    const additions:Person[]=[]
    const updates:Person[]=[]
    for (const next of plan.entries) {
      const id=next.externalIds[0]
      const matched=external.get(id.region+'|'+id.id)
      const nameMatches = new Set(personNames(next).flatMap(name=>[...(names.get(normalizeName(name)) || [])]))
      const priorSourceName=(matched?.seedName || matched?.raw.split('|')[1]?.trim())
      const sameSourceName=!!priorSourceName && normalizeName(priorSourceName)===normalizeName(next.name)
      if ((matched && (!(nameMatches.has(matched.id) || sameSourceName) || matched.birth && next.birth && matched.birth!==next.birth)) ||
          [...nameMatches].some(personId=>personId!==matched?.id)) {
        issues.push({row:0,externalId:id.id,name:next.name,reasons:['外部 ID 或姓名與現有資料衝突'],raw:next.raw})
        continue
      }
      if (matched) {
        const externalIds=[...matched.externalIds.filter(x=>!(x.region===id.region && x.id===id.id && x.version===id.version)),id]
        const works=[...new Map([...matched.works,...next.works].map(work=>[work.id,work])).values()]
        updates.push({...matched,...(matched.locked ? {} : next),id:matched.id,externalIds,works,
          favorite:matched.favorite,cover:matched.cover,visited:matched.visited,cloudId:matched.cloudId})
      } else additions.push(next)
    }
    return {plan,issues,additions,updates}
  })
}
export async function preview(plans:ImportPlan[]) {return comparePlans(plans,await listPeople())}
export function commitImport(plans:ImportPlan[]) {
  return transaction(['persons','import_batches'],'readwrite',async tx=>{
    const persons=tx.objectStore('persons')
    const batches=tx.objectStore('import_batches')
    const changes=comparePlans(plans,await result(persons.getAll()))
    for (const {plan,issues,additions,updates} of changes) {
      for (const person of additions) persons.add({...person,id:crypto.randomUUID()})
      for (const person of updates) persons.put(person)
      batches.add({id:crypto.randomUUID(),name:plan.name,version:plan.version,imported:new Date().toISOString(),
        rows:plan.rows,added:additions.length,updated:updates.length,issues,duplicateWorks:plan.duplicateWorks} satisfies Batch)
    }
    return changes
  })
}
export function updatePerson(id:string, patch:Partial<Pick<Person,'name'|'original'|'english'|'aliases'|'birth'|'height'|'locked'|'cover'|'coverLocked'|'catalogCover'|'favorite'|'visited'|'cloudId'>>) {
  return transaction(['persons','person_field_history'],'readwrite',async tx=>{
    const store=tx.objectStore('persons')
    const before=await result(store.get(id)) as Person|undefined
    if (!before || before.mergedInto) throw new Error('找不到人物')
    const visitedOnly=Object.keys(patch).length===1 && patch.visited
    const edited=[...new Set([...(before.edited || []),...editablePersonFields.filter(key=>Object.prototype.hasOwnProperty.call(patch,key) && JSON.stringify(patch[key])!==JSON.stringify(before[key]))])]
    const after={...before,...(patch.cover ? {catalogCover:undefined} : {}),...patch,edited,updated:visitedOnly ? before.updated : new Date().toISOString()}
    if (!visitedOnly) tx.objectStore('person_field_history').put({id:crypto.randomUUID(),personId:id,at:after.updated,before})
    store.put(after)
    return after
  })
}
export function matchingPeople(people:Person[], texts:string[]) {
  const normalize=(value:string)=>normalizeName(value)
  const names=texts.filter(Boolean).map(normalize)
  return people.filter(person=>!person.mergedInto && personNames(person).some(name=>{
    const key=normalize(name)
    if (key.length<2) return false
    if (/\p{Script=Han}|[ぁ-ヿ]/u.test(key)) return names.some(text=>text.includes(key))
    const word = name.normalize('NFKC').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
    return texts.some(text=>new RegExp('(?:^|[^\\p{L}])'+word+'(?![\\p{L}])','u').test(text.normalize('NFKC').toLowerCase()))
  }))
}
export function eligiblePhoto(raw:Record<string,unknown>):Photo|undefined {
  if (raw.person_minor===true || raw.age_status==='minor') return
  const resolved=resolvePhotoSource(raw)
  const best=resolved.tiers.find(tier=>tier.kind==='original' || tier.kind==='high' || tier.kind==='preview')
  // The viewer permits provider thumbnails for source links. Catalog photos require explicit display permission.
  if (!(raw.display===true || raw.display_allowed===true || raw.display_allowed===1 || raw.access==='licensed') ||
      raw.display===false || raw.display_allowed===false || raw.display_allowed===0 ||
      raw.age_review==='pending' || raw.age_review==='rejected' || raw.access==='source' || raw.access==='thumbnail') return
  const image_url=sourceUrl(best?.url || resolved.thumbnailUrl)
  const page_url=sourceUrl(resolved.sourcePageUrl)
  const thumb_url=sourceUrl(resolved.thumbnailUrl) || image_url
  if (!image_url || !page_url || image_url===page_url) return
  const uri=new URL(image_url)
  uri.hash=''
  for (const q of [...uri.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid)$/i.test(q)) uri.searchParams.delete(q)
  uri.searchParams.sort()
  const hash=typeof raw.content_hash==='string' && /^[a-f0-9]{32,128}$/i.test(raw.content_hash) ? raw.content_hash.toLowerCase() : undefined
  const source_id=typeof raw.source_image_id==='string' ? new URL(page_url).hostname+'|'+raw.source_image_id : undefined
  return {id:uri.href,image_url,thumb_url,page_url,display:true,title:String(raw.title || ''),
    license:String(raw.license || raw.license_code || raw.license_name || ''),artist:String(raw.artist || raw.photographer || raw.author || ''),
    hash,source_id,originalUrl:resolved.originalUrl || undefined,previewUrl:resolved.previewUrl || undefined,
    highResolutionUrl:resolved.tiers.find(tier=>tier.kind==='high')?.url,width:resolved.imageWidth,height:resolved.imageHeight,
    provider:String(raw.provider || raw.engine || '')}
}
export function linkPhotos(personId:string,items:Photo[],automatic=false) {
  return transaction(['persons','photos','person_photos'],'readwrite',tx=>writePhotoLinks(tx,personId,items,automatic))
}
async function writePhotoLinks(tx:IDBTransaction,personId:string,items:Photo[],automatic:boolean) {
  const p=await result(tx.objectStore('persons').get(personId)) as Person|undefined
  if (!p || p.mergedInto) throw new Error('請選擇有效的人物')
  const photos=tx.objectStore('photos')
  const links=tx.objectStore('person_photos')
  for (const photo of items) {
    const existingKey=await result(photos.getKey(photo.id)) ||
      (photo.hash && await result(photos.index('hash').getKey(photo.hash))) ||
      (photo.source_id && await result(photos.index('source').getKey(photo.source_id)))
    const photoId=String(existingKey || photo.id)
    if (!existingKey) photos.add({...photo,acquiredAt:photo.acquiredAt || new Date().toISOString()})
    const id=JSON.stringify([personId,photoId])
    const prior=await result(links.get(id)) as Link|undefined
    if (!prior || (prior.removed && !automatic)) links.put({id,personId,photoId} satisfies Link)
  }
}
export function unlinkPhoto(personId:string,photoId:string) {
  return transaction(['person_photos','person_albums','photobook_photos','persons','photos','photo_associations'],'readwrite',async tx=>{
    const id=JSON.stringify([personId,photoId])
    const links=tx.objectStore('person_photos')
    const current=await result(links.get(id)) as Link|undefined
    if (current) links.put({...current,removed:true})
    const raw=await result(tx.objectStore('photos').get(photoId))
    const photo=raw && favoritePicture(raw)
    if (photo) {
      const associations=tx.objectStore('photo_associations')
      const manual=await result(associations.get(photo.id)) as {personIds:string[]}|undefined
      if (manual) associations.put({id:photo.id,personIds:manual.personIds.filter(id=>id!==personId)})
    }
    const albums=tx.objectStore('person_albums')
    for (const album of await result(albums.index('person').getAll(personId)) as Album[]) {
      if (album.photoIds.includes(photoId)) albums.put({...album,photoIds:album.photoIds.filter(x=>x!==photoId)})
    }
    const works=tx.objectStore('photobook_photos')
    for (const link of await result(works.index('person').getAll(personId)) as BookLink[]) if (link.photoId===photoId) works.delete(link.id)
    const people=tx.objectStore('persons')
    const person=await result(people.get(personId)) as Person|undefined
    if (person?.cover===photoId) people.put({...person,cover:undefined})
  })
}
export function getPhoto(id:string) {
  return transaction(['photos'],'readonly',tx=>result(tx.objectStore('photos').get(id)) as Promise<Photo|undefined>)
}
export function personPhotos(personId:string) {
  return transaction(['photos','person_photos'],'readonly',async tx=>{
    const links=await result(tx.objectStore('person_photos').index('person').getAll(personId)) as Link[]
    const photos=await Promise.all(links.filter(link=>!link.removed).map(link=>result(tx.objectStore('photos').get(link.photoId)) as Promise<Photo|undefined>))
    return photos.filter((photo):photo is Photo=>!!photo)
  })
}
export function byPerson<T>(name:'person_albums'|'photobook_photos'|'person_field_history'|'collection_runs',id:string) {
  return transaction([name],'readonly',tx=>result(tx.objectStore(name).index('person').getAll(id)) as Promise<T[]>)
}
export function saveAlbum(personId:string,title:string,photoIds:string[]) {
  return transaction(['person_albums'],'readwrite',async tx=>{
    tx.objectStore('person_albums').add({id:crypto.randomUUID(),personId,title,photoIds} satisfies Album)
  })
}
export function addBookPhotos(personId:string,bookId:string,photoIds:string[]) {
  return transaction(['photobook_photos'],'readwrite',async tx=>{
    for (const photoId of photoIds) tx.objectStore('photobook_photos').put({id:JSON.stringify([personId,bookId,photoId]),personId,bookId,photoId} satisfies BookLink)
  })
}

export type ResultDisposition={favorite?:boolean;excluded?:boolean;failure?:string}
export async function collectionDisposition(runId:string) {
  const record=await transaction(['catalog_meta'],'readonly',tx=>result(tx.objectStore('catalog_meta').get('results:'+runId))) as {items?:Record<string,ResultDisposition>}|undefined
  return record?.items || {}
}
export function saveCollectionDisposition(runId:string,resultId:string,patch:ResultDisposition) {
  return transaction(['catalog_meta'],'readwrite',async tx=>{
    const meta=tx.objectStore('catalog_meta')
    const id='results:'+runId
    const record=await result(meta.get(id))
    const items=record?.items || {}
    items[resultId]={...items[resultId],...patch}
    await result(meta.put({id,items}))
  })
}
export function saveCollection(run:CollectionRun) {
  return transaction(['collection_runs'],'readwrite',async tx=>{
    await result(tx.objectStore('collection_runs').put(run))
  })
}
export type FavoritePicture=ReturnType<typeof searchViewerPhoto> & {
  targetPersonId?:string;searchSessionId?:string;matchedPersonId?:string;matchStatus?:string;license?:string
}
export type PhotoFavorite={id:string;photo:FavoritePicture;at:string}
export type FavoriteAlbum={id:string;name:string;pictures:PhotoFavorite[]}
const text=(value:unknown)=>typeof value==='string' ? value : undefined
export function favoritePicture(raw:Record<string,unknown>):FavoritePicture|undefined {
  if (raw.temp_display) return
  const image=normalizeSearchImage(raw)
  if (!image) return
  const assetId=text(raw.assetId) || image.assetId
  return {...searchViewerPhoto(image),id:assetId,assetId,targetPersonId:text(raw.targetPersonId),
    searchSessionId:text(raw.searchSessionId),license:text(raw.license)}
}
function migrateSearchFavorites(tx:IDBTransaction) {
  const metadata=tx.objectStore('catalog_meta')
  const history=tx.objectStore('collection_runs')
  const favorites=tx.objectStore('photo_favorites')
  const scan=metadata.openCursor(IDBKeyRange.bound('results:','results:\uffff'))
  scan.onsuccess=()=>{
    const cursor=scan.result
    if (!cursor) return
    const flags=cursor.value.items as Record<string,ResultDisposition>|undefined
    if (flags && Object.values(flags).some(item=>item.favorite)) {
      const saved=history.get(String(cursor.primaryKey).slice('results:'.length))
      saved.onsuccess=()=>{
        const run=saved.result as CollectionRun|undefined
        for (const hit of run?.hits || []) {
          if (!flags[hit.id]?.favorite || hit.temporary) continue
          const old=hit.image ? searchViewerPhoto(hit.image) : hit.photo
          const photo=old && favoritePicture({...old,targetPersonId:run?.personId,searchSessionId:run?.id})
          if (photo) favorites.put({id:photo.id,photo,at:run?.updated || ''} satisfies PhotoFavorite)
        }
      }
    }
    cursor.continue()
  }
}
export async function confirmedPhotoPeople(raw:Record<string,unknown>) {
  const picture=favoritePicture(raw)
  const photo=eligiblePhoto(raw)
  if (!picture && !photo) return []
  return transaction(['persons','person_photos','photos','photo_associations'],'readonly',async tx=>{
    const manual=picture ? await result(tx.objectStore('photo_associations').get(picture.id)) as {personIds:string[]}|undefined : undefined
    const stored=tx.objectStore('photos')
    const photoId=photo && ((photo.hash && await result(stored.index('hash').getKey(photo.hash))) ||
      (photo.source_id && await result(stored.index('source').getKey(photo.source_id))) || photo.id)
    const links=photoId ? await result(tx.objectStore('person_photos').index('photo').getAll(photoId)) as Link[] : []
    const ids=new Set([...(manual?.personIds || []),...links.filter(link=>!link.removed).map(link=>link.personId)])
    if (raw.person_confirmed===true && Number(raw.person_id)>0) {
      const records=await result(tx.objectStore('persons').getAll()) as Person[]
      const matched=records.filter(person=>!person.mergedInto && person.cloudId===Number(raw.person_id))
      if (matched.length===1) ids.add(matched[0].id)
    }
    const records=await Promise.all([...ids].map(id=>result(tx.objectStore('persons').get(id)) as Promise<Person|undefined>))
    return records.filter((person):person is Person=>!!person && !person.mergedInto)
  })
}
export async function confirmPhotoPerson(raw:Record<string,unknown>,personId:string) {
  const picture=favoritePicture(raw)
  if (!picture || !await getPerson(personId)) throw new Error('照片或人物資料已失效')
  const photo=eligiblePhoto(raw)
  if (photo) await linkPhotos(personId,[photo])
  await transaction(['photo_associations'],'readwrite',async tx=>{
    const store=tx.objectStore('photo_associations')
    const previous=await result(store.get(picture.id)) as {personIds:string[]}|undefined
    await result(store.put({id:picture.id,personIds:[...new Set([...(previous?.personIds || []),personId])]}))
  })
}
export async function setPictureFavorite(raw:Record<string,unknown>,on:boolean) {
  const photo=favoritePicture(raw)
  if (!photo) throw new Error('這張照片的來源目前無法保存')
  const confirmed=on ? await confirmedPhotoPeople(raw) : []
  const candidate=eligiblePhoto(raw)
  if (on) {
    photo.matchedPersonId=confirmed[0]?.id
    photo.matchStatus=confirmed.length ? 'confirmed' : photo.targetPersonId ? 'pending' : undefined
  }
  await transaction(['photo_favorites','person_photos','persons','photos'],'readwrite',async tx=>{
    const store=tx.objectStore('photo_favorites')
    if (on) {
      if (candidate) for (const person of confirmed) await writePhotoLinks(tx,person.id,[candidate],true)
      await result(store.put({id:photo.id,photo,at:new Date().toISOString()} satisfies PhotoFavorite))
    } else {
      await result(store.delete(photo.id))
      if (candidate) {
        const links=tx.objectStore('person_photos')
        for (const link of await result(links.index('photo').getAll(candidate.id)) as Link[]) {
          if (link.favorite) links.put({...link,favorite:false})
        }
      }
    }
  })
}
export async function photoFavorites(){
  return transaction(['photo_favorites','person_photos','photos'],'readonly',async tx=>{
    const saved=await result(tx.objectStore('photo_favorites').getAll()) as PhotoFavorite[]
    const favorites=new Map(saved.map(item=>[item.id,item]))
    const photos=tx.objectStore('photos')
    for (const link of await result(tx.objectStore('person_photos').getAll()) as Link[]) {
      if (!link.favorite || link.removed) continue
      const raw=await result(photos.get(link.photoId))
      const photo=raw && favoritePicture(raw)
      if (photo && !favorites.has(photo.id)) favorites.set(photo.id,{id:photo.id,photo,at:raw.acquiredAt || ''})
    }
    return [...favorites.values()].sort((a,b)=>b.at.localeCompare(a.at))
  })
}
export async function favoritePhoto(personId:string,photoId:string,favorite:boolean) {
  const photo=await getPhoto(photoId)
  if (!photo) throw new Error('找不到相簿照片')
  await setPictureFavorite({...photo,matchedPersonId:personId,matchStatus:'confirmed'},favorite)
}
export async function favoritePhotoIds(personId:string) {
  const [photos,favorites]=await Promise.all([personPhotos(personId),photoFavorites()])
  const ids=new Set(favorites.map(item=>item.id))
  return photos.filter(photo=>{const favorite=favoritePicture(photo);return favorite && ids.has(favorite.id)}).map(photo=>photo.id)
}
async function linkedPreviewFavorites(){
  return transaction(['photo_favorites','photo_associations'],'readonly',async tx=>{
    const found=await result(tx.objectStore('photo_favorites').getAll()) as PhotoFavorite[]
    const associations=tx.objectStore('photo_associations')
    const previews=found.filter(item=>!item.photo.display)
    return Promise.all(previews.map(async item=>{
      const relation=await result(associations.get(item.id)) as {personIds:string[]}|undefined
      return {photo:item.photo,personIds:relation?.personIds || []}
    }))
  })
}
export async function personPreviewFavorites(personId:string) {
  return (await linkedPreviewFavorites()).filter(item=>item.personIds.includes(personId)).map(item=>item.photo)
}
export function favoriteAlbums(){return list<FavoriteAlbum>('favorite_albums')}
export async function addPictureToAlbum(raw:Record<string,unknown>,albumId:string,name:string){
  const photo=favoritePicture(raw)
  if (!photo || (!albumId && !name.trim())) throw new Error('請選擇相簿或輸入相簿名稱')
  await transaction(['favorite_albums'],'readwrite',async tx=>{
    const store=tx.objectStore('favorite_albums')
    const previous=albumId ? await result(store.get(albumId)) as FavoriteAlbum|undefined : undefined
    if (albumId && !previous) throw new Error('相簿已不存在')
    const item={id:photo.id,photo,at:new Date().toISOString()}
    const updated=previous ? {...previous,pictures:[...previous.pictures.filter(entry=>entry.id!==photo.id),item]} :
      {id:crypto.randomUUID(),name:name.trim(),pictures:[item]}
    await result(store.put(updated))
  })
}
export async function removePictureFromAlbum(albumId:string,photoId:string) {
  await transaction(['favorite_albums'],'readwrite',async tx=>{
    const store=tx.objectStore('favorite_albums')
    const album=await result(store.get(albumId)) as FavoriteAlbum|undefined
    if (album) await result(store.put({...album,pictures:album.pictures.filter(item=>item.id!==photoId)}))
  })
}
export function savePending(photo:Photo,personIds:string[],reason:string) {
  return transaction(['pending_matches'],'readwrite',async tx=>{tx.objectStore('pending_matches').put({id:photo.id,photo,personIds,reason} satisfies Pending)})
}
export function removePending(id:string) {
  return transaction(['pending_matches'],'readwrite',async tx=>{tx.objectStore('pending_matches').delete(id)})
}
export async function exportCatalog() {
  const rows=await Promise.all(stores.map(name=>name==='catalog_meta' || name==='cover_queues' ? Promise.resolve([]) : list<Record<string,unknown>>(name)))
  return {format:'wp-people-catalog',version:1,stores:Object.fromEntries(stores.map((name,i)=>[name,rows[i]]))}
}
export function validateBackup(value:unknown) {
  if (!value || typeof value!=='object') throw new Error('備份格式無效')
  const input=value as Awaited<ReturnType<typeof exportCatalog>>
  const backup:Awaited<ReturnType<typeof exportCatalog>>={...input,stores:{catalog_meta:[],collection_runs:[],photo_favorites:[],favorite_albums:[],photo_associations:[],cover_queues:[],...input.stores}}
  if (backup.format!=='wp-people-catalog' || backup.version!==1 || !backup.stores ||
      stores.some(name=>!Array.isArray(backup.stores[name]) || backup.stores[name].some(row=>!row || typeof row.id!=='string')))
    throw new Error('請選擇由人物資料庫匯出的完整 JSON 備份')
  for (const row of backup.stores.persons) {
    if (typeof row.name!=='string' || !/^[A-Z]{2}$/.test(String(row.region)) ||
        !Array.isArray(row.aliases) || !row.aliases.every(alias=>typeof alias==='string') ||
        !Array.isArray(row.works) || !Array.isArray(row.externalIds) || !Array.isArray(row.categories))
      throw new Error('備份包含無效人物資料')
  }
  if (backup.stores.photos.some(photo=>!eligiblePhoto(photo))) throw new Error('備份包含沒有展示許可或缺少原始來源的照片')
  return backup
}
export function restoreCatalog(backup:Awaited<ReturnType<typeof exportCatalog>>) {
  return transaction(stores.filter(name=>name!=='catalog_meta'),'readwrite',async tx=>{
    const stored=new Map<string,Set<IDBValidKey>>()
    for (const name of stores.filter(name=>name!=='catalog_meta')) stored.set(name,new Set(await result(tx.objectStore(name).getAllKeys())))
    const people=await result(tx.objectStore('persons').getAll()) as Person[]
    const byExternal=new Map(people.flatMap(p=>p.externalIds.map(key=>[key.region+'|'+key.id,p] as const)))
    const rejected=new Set<string>()
    const remapped=new Map<string,string>()
    const persons=tx.objectStore('persons')
    for (const p of backup.stores.persons as Person[]) {
      const prior=people.find(item=>item.id===p.id)
      const candidates=new Set(p.externalIds.map(key=>byExternal.get(key.region+'|'+key.id)).filter(Boolean))
      const match=prior || (candidates.size===1 ? [...candidates][0] : undefined)
      if (!match) { if (candidates.size) rejected.add(p.id);continue }
      const sourceName=p.seedName || p.raw?.split('|')[1]?.trim() || p.name
      if (!prior && normalizeName(sourceName)!==normalizeName(match.seedName || match.name)) {rejected.add(p.id);continue}
      remapped.set(p.id,match.id)
      if (match.id===match.seedId && match.created===match.updated && !match.favorite && !match.locked && !match.cover) {
        persons.put({...match,...p,id:match.id,seedId:match.seedId,seedName:match.seedName,
          isHidden:match.isHidden ?? p.isHidden,hiddenAt:match.isHidden ? match.hiddenAt : p.hiddenAt,
          catalogCover:match.catalogCover || p.catalogCover})
      }
    }
    for (const name of stores.filter(name=>name!=='catalog_meta')) for (const entry of backup.stores[name]) {
      const personId=String(entry.personId || '')
      if (rejected.has(String(entry.id)) || rejected.has(personId) || name==='persons' && remapped.has(String(entry.id))) continue
      const row={...entry}
      if (remapped.has(personId)) row.personId=remapped.get(personId)
      if (Array.isArray(row.personIds)) row.personIds=row.personIds.filter(id=>!rejected.has(id)).map(id=>remapped.get(id) || id)
      if (name==='person_photos') row.id=JSON.stringify([row.personId,row.photoId])
      if (name==='photobook_photos') row.id=JSON.stringify([row.personId,row.bookId,row.photoId])
      if (stored.get(name)!.has(row.id as string)) continue
      tx.objectStore(name).put(row)
      stored.get(name)!.add(row.id as string)
    }
    return rejected.size
  })
}
export function mergePeople(keepId:string, oldId:string) {
  if (keepId===oldId) return Promise.reject(new Error('請選擇兩筆不同的人物'))
  return transaction(['persons','person_photos','person_albums','photobook_photos','person_field_history'],'readwrite',async tx=>{
    const people=tx.objectStore('persons')
    const [keep,old]=await Promise.all([result(people.get(keepId)),result(people.get(oldId))]) as (Person|undefined)[]
    if (!keep || !old || keep.mergedInto || old.mergedInto) throw new Error('找不到兩筆有效人物')
    if (keep.cloudId && old.cloudId && keep.cloudId!==old.cloudId) throw new Error('兩筆已分別關聯雲端人物，請先在雲端校正關聯')
    const ext=[...new Map([...keep.externalIds,...old.externalIds].map(x=>[JSON.stringify(x),x])).values()]
    const work=[...new Map([...old.works,...keep.works].map(x=>[x.id,x])).values()]
    const at=new Date().toISOString()
    tx.objectStore('person_field_history').put({id:crypto.randomUUID(),personId:keepId,at,before:keep,merged:old})
    people.put({...keep,externalIds:ext,works:work,favorite:keep.favorite||old.favorite,cover:keep.cover||old.cover,
      cloudId:keep.cloudId||old.cloudId,aliases:[...new Set([...keep.aliases,...personNames(old)])],updated:at})
    people.put({...old,mergedInto:keepId})
    for (const name of ['person_photos','person_albums','photobook_photos'] as const) {
      const store=tx.objectStore(name)
      for (const row of await result(store.index('person').getAll(oldId))) {
        store.delete(row.id)
        const id=name==='person_photos' ? JSON.stringify([keepId,row.photoId]) :
          name==='photobook_photos' ? JSON.stringify([keepId,row.bookId,row.photoId]) : row.id
        store.put({...row,id,personId:keepId})
      }
    }
  })
}
