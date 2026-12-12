import { BlobReader, BlobWriter, TextReader, TextWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'
import { saveFile } from './platform'

type Index = {name:string;keyPath:string|string[];unique:boolean;multiEntry:boolean}
type Store = {name:string;keyPath:string|string[]|null;autoIncrement:boolean;indexes:Index[];rows:{key:IDBValidKey;value:unknown}[]}
type Snapshot = {name:string;version:number;stores:Store[]}
type Manifest = {format:'wp-local-backup';version:1;createdAt:string;databases:Snapshot[];settings:Record<string,string>}
const stores:Record<string,string[]>={
  'wp-manga-library':['books','sources','pages','sync-diagnostics'],
  'wp-device-albums':['albums','photos','documents','covers'],
  'wp-sr':['items'],'wp-search-history':['runs'],'wp-global-search-memory':['records'],
  people:['persons','photos','person_photos','person_albums','photobook_photos','import_batches','pending_matches','person_field_history',
    'catalog_meta','collection_runs','photo_favorites','favorite_albums','photo_associations','cover_queues'],
}
const storeNames=(name:string)=>Object.hasOwnProperty.call(stores,name)&&name!=='people'?stores[name]:
  /^wp-people-catalog-(?:guest|[\da-f-]{36})$/i.test(name)?stores.people:undefined
const versions:Record<string,number>={'wp-manga-library':2,'wp-device-albums':2,'wp-sr':1,'wp-search-history':1,'wp-global-search-memory':1}
const secret=/password|credential|authorization|cookie|session|access.?token|refresh.?token|api.?key|client.?secret|^__proto__$|^constructor$|^prototype$/i
const settingsPattern=/^wp-(?:theme$|view$|manga-prefs$|photo-browsing$|people-columns$|person-gallery-v1:|person-research-|ms-(?:orient$|draft|years|seen|mode2|pick:|target|minedge|hist|gseen:|max:)|model-(?:device|idle|classifier|segment)$|ai-model$|vlm(?:-auto)?$|slide$|book-layout$|persona(?:$|[-:]height$)|people-(?:shortcuts|templates|recent):)/i
const isSetting=(key:string)=>settingsPattern.test(key)&&!secret.test(key)
const formatSize=32_000_000
const archiveLimit=1_500_000_000
async function idb<T>(request:IDBRequest<T>) {
  return new Promise<T>((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
function cleanText(value:string){
  if(!/^https?:\/\//i.test(value))return value
  try {
    const url=new URL(value)
    url.username='';url.password=''
    for(const name of Array.from(url.searchParams.keys()))if(secret.test(name)||/^(?:sig|signature|token)$/i.test(name))url.searchParams.delete(name)
    return url.href
  }catch{return value}
}

export async function exportLocalData(owner:string){
  if(owner==='guest'&&localStorage.getItem('wp-catalog-owner'))
    throw new Error('請先登入原帳號，再匯出這個瀏覽器的備份。')
  const zip=new ZipWriter(new BlobWriter('application/zip'))
  const manifest:Manifest={format:'wp-local-backup',version:1,createdAt:new Date().toISOString(),databases:[],settings:{}}
  let count=0,bytes=0
  async function encode(value:unknown):Promise<unknown>{
    if(typeof value==='string')return cleanText(value)
    if(value instanceof Blob){
      const name=`data/${++count}`
      bytes+=value.size
      if(bytes>archiveLimit)throw new Error('本機資料超過單一備份檔容量')
      await zip.add(name,new BlobReader(value))
      return {wpBinary:name,type:value.type, ...(value instanceof File?{name:value.name,modified:value.lastModified}:{})}
    }
    if(value instanceof Date)return {wpDate:value.toISOString()}
    if(Array.isArray(value)){
      const output:unknown[]=[]
      for(const item of value)output.push(await encode(item))
      return output
    }
    if(value&&typeof value==='object'){
      const output:Record<string,unknown>={}
      for(const [key,item] of Object.entries(value))if(!secret.test(key))output[key]=await encode(item)
      return output
    }
    return value
  }
  for(const meta of await indexedDB.databases()){
    const names=meta.name?storeNames(meta.name):undefined
    if(!meta.name||!names||meta.name.startsWith('wp-people-catalog-')&&meta.name!=='wp-people-catalog-'+owner)continue
    const db=await idb(indexedDB.open(meta.name))
    try {
      const database:Snapshot={name:db.name,version:db.version,stores:[]}
      // 同一瀏覽器可能切換帳號。相簿資料及圖片索引僅匯出目前帳號的範圍。
      const albumIds=db.name==='wp-device-albums'&&db.objectStoreNames.contains('albums')
        ?new Set((await idb(db.transaction('albums').objectStore('albums').getAll()) as {id:string;owner:string}[])
          .filter(album=>album.owner===owner).map(album=>album.id)):undefined
      for(const name of names.filter(name=>db.objectStoreNames.contains(name))){
        const store=db.transaction(name).objectStore(name)
        const indexes=Array.from(store.indexNames).map(name=>{
          const index=store.index(name)
          return {name,keyPath:index.keyPath,unique:index.unique,multiEntry:index.multiEntry}
        })
        const [keys,values]=await Promise.all([idb(store.getAllKeys()),idb(store.getAll())])
        const serialized:Store={name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes,rows:[]}
        for(const [index,value] of values.entries()){
          const key=keys[index]
          if(albumIds&&(name==='covers'?(!Array.isArray(key)||key[0]!==owner):
            !albumIds.has(String(Array.isArray(key)?key[0]:key))))continue
          if(db.name==='wp-global-search-memory'&&key!==owner&&
            !(typeof key==='string'&&key.startsWith(`explore-preview:${owner}:`)))continue
          serialized.rows.push({key,value:await encode(value)})
        }
        database.stores.push(serialized)
      }
      manifest.databases.push(database)
    } finally {db.close()}
  }
  for(const key of Object.keys(localStorage).filter(isSetting)){
    if(key.startsWith('wp-person-gallery-v1:')&&key!=='wp-person-gallery-v1:'+owner)continue
    const value=localStorage.getItem(key)
    if(value!==null)manifest.settings[key]=value
  }
  await zip.add('manifest.json',new TextReader(JSON.stringify(manifest)))
  const blob=await zip.close()
  await saveFile(blob,`world-photobook-backup-${manifest.createdAt.slice(0,10)}.zip`)
}

function supportedStore(name:string,store:Store) {
  return storeNames(name)?.includes(store.name)&&Array.isArray(store.rows)&&Array.isArray(store.indexes)&&store.indexes.length<12
    && (store.keyPath===null||typeof store.keyPath==='string'||Array.isArray(store.keyPath)&&store.keyPath.every(key=>typeof key==='string'))
    && store.indexes.every(index=>/^[a-z_-]{1,40}$/i.test(index.name))
}

export async function previewLocalBackup(file:File){
  if(file.size>archiveLimit)throw new Error('備份檔過大')
  const zip=new ZipReader(new BlobReader(file))
  try {
    const entries=await zip.getEntries()
    const byName=new Map(entries.map(entry=>[entry.filename,entry]))
    const header=byName.get('manifest.json')
    if(!header||header.directory||header.uncompressedSize>formatSize||entries.length>20000||entries.length!==byName.size
      ||entries.some(entry=>!(/^(?:manifest\.json|data\/\d+)$/.test(entry.filename)))
      ||entries.reduce((sum,entry)=>sum+entry.uncompressedSize,0)>archiveLimit)throw new Error('備份檔格式或容量不受支援')
    const manifest=JSON.parse(await header.getData(new TextWriter())) as Manifest
    if(manifest.format!=='wp-local-backup'||manifest.version!==1||!Array.isArray(manifest.databases)||manifest.databases.length>50||
      !manifest.databases.every(db=>Array.isArray(db.stores)&&db.stores.length<=30&&storeNames(db.name)&&Number.isInteger(db.version)
        &&db.version>0&&db.version<=(versions[db.name]||5)&&db.stores.every(store=>supportedStore(db.name,store))))
      throw new Error('無法辨識備份資料版本')
    const databases=manifest.databases
    const settings=Object.entries(manifest.settings||{}).filter(([key,value])=>isSetting(key)&&typeof value==='string')
    let count=0
    for(const database of databases){
      for(const store of database.stores)count+=store.rows.length
    }
    async function decode(value:unknown,depth=0):Promise<unknown>{
      if(depth>64)throw new Error('備份資料結構過深')
      if(typeof value==='string')return cleanText(value)
      if(Array.isArray(value))return Promise.all(value.map(item=>decode(item,depth+1)))
      if(value&&typeof value==='object'){
        const row=value as Record<string,unknown>
        if(typeof row.wpBinary==='string'){
          const entry=byName.get(row.wpBinary)
          if(!entry||entry.directory||!/^data\/\d+$/.test(row.wpBinary))throw new Error('備份中的圖片檔案缺失')
          const blob=await entry.getData(new BlobWriter(typeof row.type==='string'?row.type:'application/octet-stream'),{checkSignature:true})
          return typeof row.name==='string'?new File([blob],row.name,{type:blob.type,lastModified:Number(row.modified)||0}):blob
        }
        if(typeof row.wpDate==='string')return new Date(row.wpDate)
        const decoded=await Promise.all(Object.entries(row).filter(([key])=>!secret.test(key)).map(async ([key,entry])=>[key,await decode(entry,depth+1)]))
        return Object.fromEntries(decoded)
      }
      return value
    }
    return {
      version:manifest.version,createdAt:manifest.createdAt,count,settings:settings.length,databases:databases.length,
      cancel:()=>zip.close(),
      async merge(){
        let added=0,conflicts=0
        try {
          const existing=new Map((await indexedDB.databases()).map(db=>[db.name,db.version||1]))
          for(const snapshot of databases){
            const request=indexedDB.open(snapshot.name,Math.max(existing.get(snapshot.name)||1,snapshot.version))
            request.onupgradeneeded=()=>{
              for(const store of snapshot.stores)if(!request.result.objectStoreNames.contains(store.name)){
                const target=request.result.createObjectStore(store.name,{keyPath:store.keyPath,autoIncrement:store.autoIncrement})
                for(const index of store.indexes)target.createIndex(index.name,index.keyPath,{unique:index.unique,multiEntry:index.multiEntry})
              }
            }
            const db=await idb(request)
            try{
              for(const store of snapshot.stores){
                if(!db.objectStoreNames.contains(store.name)){conflicts+=store.rows.length;continue}
                for(let offset=0;offset<store.rows.length;offset+=20){
                  const input:Store['rows']=[]
                  for(const row of store.rows.slice(offset,offset+20))input.push({key:row.key,value:await decode(row.value)})
                  await new Promise<void>((resolve,reject)=>{
                    const tx=db.transaction(store.name,'readwrite'),target=tx.objectStore(store.name)
                    tx.oncomplete=()=>resolve()
                    tx.onabort=()=>reject(tx.error||new Error('無法還原部分資料'))
                    for(const row of input){
                      const lookup=target.getKey(row.key)
                      lookup.onsuccess=()=>{
                        if(lookup.result!==undefined){conflicts++;return}
                        const write=target.keyPath===null?target.add(row.value,row.key):target.add(row.value)
                        write.onsuccess=()=>{added++}
                      }
                    }
                  })
                }
              }
            }finally{db.close()}
          }
          for(const [key,value] of settings){
            if(localStorage.getItem(key)===null){localStorage.setItem(key,value);added++}
            else conflicts++
          }
          return {added,conflicts}
        }finally{await zip.close()}
      },
    }
  }catch(error){await zip.close();throw error}
}
