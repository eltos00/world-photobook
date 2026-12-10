import { sb } from '../sb'
type Row = { item_key:string; revision:number; payload:unknown; dirty?:boolean }
let database: Promise<IDBDatabase> | undefined
const open = () => database ||= new Promise((resolve,reject)=>{
  const request=indexedDB.open('wp-global-search-memory',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('records')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>{ database=undefined; reject(request.error) }
})
async function transact<T>(owner: string, mode: IDBTransactionMode, cb: (store:IDBObjectStore, name:string)=>IDBRequest<T>) {
  const tx=(await open()).transaction('records',mode)
  return new Promise<T>((resolve,reject)=>{
    const request=cb(tx.objectStore('records'),owner)
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=tx.onerror=()=>reject(tx.error || request.error)
  })
}
const load=(id:string)=>transact<Record<string,Row>|undefined>(id,'readonly',(s,k)=>s.get(k))
let writes=Promise.resolve()
function update(id: string, changes: (bag: Record<string,Row>)=>void) {
  const next=writes.catch(()=>undefined).then(async ()=>{
    const tx=(await open()).transaction('records','readwrite')
    const store=tx.objectStore('records')
    return new Promise<Record<string,Row>>((resolve,reject)=>{
      const request=store.get(id)
      let bag:Record<string,Row>={}
      request.onsuccess=()=>{
        try { bag=request.result||{}; changes(bag); store.put(bag,id) }
        catch { tx.abort() }
      }
      tx.oncomplete=()=>resolve(bag)
      tx.onabort=tx.onerror=()=>reject(tx.error || request.error || new Error('本機儲存失敗'))
    })
  })
  writes=next.then(()=>undefined,()=>undefined)
  return next
}
const clean=(value:unknown)=>JSON.parse(JSON.stringify(value))
export async function readSearchMemory(owner: string) {
  return (await load(owner)) || {}
}
export async function writeSearchMemory(owner: string, values: Record<string,unknown>) {
  return update(owner,bag=>{
    for (const [key,payload] of Object.entries(values)) {
      const revision=Math.max(Date.now(),(bag[key]?.revision || 0)+1)
      bag[key]={item_key:key,revision,payload:clean(payload),dirty:true}
    }
  })
}
let syncs=new Map<string,Promise<Record<string,Row>>>()
export function syncSearchMemory(owner: string) {
  const existing=syncs.get(owner)
  if (existing) return existing
  const sync=(async()=>{
    const signed=async()=>{
      const {data}=await sb.auth.getSession()
      if (data.session?.user.id!==owner) throw new Error('使用者工作階段已變更')
    }
    await signed()
    const remote:Row[]=[]
    for (let i=0;;i+=500) {
      const next=await sb.from('wp_search_memory').select('item_key,revision,payload').eq('owner_id',owner).order('item_key').range(i,i+499)
      if (next.error) throw new Error(next.error.message)
      remote.push(...next.data)
      if (next.data.length<500) break
    }
    const bag=await update(owner,rows=>{
      for (const row of remote) if (!rows[row.item_key] || rows[row.item_key].revision<=row.revision) rows[row.item_key]=row
    })
    const pending=Object.values(bag).filter(row=>row.dirty)
    for (let i=0;i<pending.length;i+=100) {
      await signed()
      const batch=pending.slice(i,i+100)
      const {error}=await sb.rpc('wp_write_search_memory',{expected_owner:owner,records:batch.map(({item_key,revision,payload})=>({item_key,revision,payload}))})
      if (error) throw new Error(error.message)
      await update(owner,rows=>{
        for (const row of batch) if (rows[row.item_key]?.revision===row.revision) delete rows[row.item_key].dirty
      })
    }
    return readSearchMemory(owner)
  })().finally(()=>syncs.delete(owner))
  syncs.set(owner,sync)
  return sync
}

// 搜尋縮圖參考和雲端同步紀錄使用不同的鍵值。
const previewKey=(owner:string,runId:string)=>'explore-preview:'+owner+':'+runId
export function readLocalSearchPreviews<T>(owner:string,runId:string) {
  return transact<T[]|undefined>(previewKey(owner,runId),'readonly',(store,key)=>store.get(key))
}
export function writeLocalSearchPreviews<T>(owner:string,runId:string,items:T[]) {
  return transact(previewKey(owner,runId),'readwrite',(store,key)=>store.put(clean(items),key))
}
export function deleteLocalSearchPreviews(owner:string,runId:string) {
  return transact(previewKey(owner,runId),'readwrite',(store,key)=>store.delete(key))
}
