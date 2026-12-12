import { ref } from 'vue'

export type DeviceAlbum = { id: string; owner: string; title: string; count: number; cover: Blob; created: number }
export type DevicePhoto = { albumId: string; index: number; name: string; original: File; thumbnail: Blob; width: number; height: number }
export type DeviceDocument = { albumId: string; index: number; file: File }
export const deviceAlbumsChanged = ref(0)
export const webAlbumCoversChanged = ref(0)
const photoTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/heic', 'image/heif']
export const acceptedPhotoFiles = [...photoTypes, '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.heic', '.heif'].join(',')
export const acceptedAlbumFiles = [acceptedPhotoFiles, 'application/pdf', 'application/zip', 'application/vnd.rar', 'application/x-rar-compressed', 'application/x-rar', '.pdf', '.zip', '.cbz', '.rar', '.cbr'].join(',')
const photoName = /\.(?:jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i
const pdfName = /\.pdf$/i
const zipName = /\.(?:zip|cbz)$/i
const rarName = /\.(?:rar|cbr)$/i

let database: Promise<IDBDatabase> | undefined
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('wp-device-albums', 2)
    request.onupgradeneeded = event => {
      const db = request.result
      if (event.oldVersion < 1) {
        db.createObjectStore('albums', { keyPath: 'id' }).createIndex('owner', 'owner')
        db.createObjectStore('photos', { keyPath: ['albumId', 'index'] })
        db.createObjectStore('covers')
      }
      db.createObjectStore('documents', { keyPath: ['albumId', 'index'] })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); database = undefined }
      resolve(db)
    }
    request.onerror = () => { database = undefined; reject(request.error) }
  })
}
function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function write(stores: string[], operation: (tx: IDBTransaction) => void) {
  const db = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('無法保存到此裝置'))
    try { operation(tx) } catch (error) { tx.abort(); reject(error) }
  })
}
const photoRange = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])

export async function deviceAlbums(owner: string): Promise<DeviceAlbum[]> {
  const db = await open()
  const rows = await result(db.transaction('albums').objectStore('albums').index('owner').getAll(owner))
  return rows.sort((a, b) => b.created - a.created)
}

export async function loadDeviceAlbum(owner: string, id: string): Promise<{ album: DeviceAlbum; photos: DevicePhoto[]; documents: DeviceDocument[] } | undefined> {
  const db = await open()
  const tx = db.transaction(['albums', 'photos', 'documents'])
  const album = await result(tx.objectStore('albums').get(id)) as DeviceAlbum | undefined
  if (album?.owner !== owner) return
  const [photos, documents] = await Promise.all([
    result<DevicePhoto[]>(tx.objectStore('photos').getAll(photoRange(id))),
    result<DeviceDocument[]>(tx.objectStore('documents').getAll(photoRange(id))),
  ])
  return { album, photos, documents }
}

export async function previewDevicePhoto(file: File) {
  const genericType = !file.type || file.type === 'application/octet-stream'
  const supported = genericType ? photoName.test(file.name) : photoTypes.includes(file.type)
  if (!file.size || !supported) {
    throw new Error('不支援的照片格式')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = image.naturalWidth, height = image.naturalHeight
    const scale = Math.min(1, 480 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('無法建立縮圖')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const thumbnail = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('無法建立縮圖')), 'image/webp', .84)
    })
    return { thumbnail, width, height }
  } finally { URL.revokeObjectURL(url) }
}

export async function decodeAlbumFiles(id: string, files: File[], progress: (done: number, detail?: string) => void) {
  const photos: DevicePhoto[] = []
  const documents: DeviceDocument[] = []
  const skipped: string[] = []
  let processed = 0

  async function addPhoto(file: File) {
    photos.push({ albumId: id, index: photos.length, name: file.name, original: file, ...await previewDevicePhoto(file) })
  }
  async function addFile(file: File, label: string) {
    if (file.type === 'application/pdf' || pdfName.test(file.name)) {
      const start = photos.length
      try {
        const { pdfPages } = await import('./device-album-pdf')
        for await (const page of pdfPages(file, text => progress(processed, text))) await addPhoto(page)
        if (photos.length === start) { skipped.push(`${label} · PDF 沒有頁面`); return }
        documents.push({ albumId: id, index: documents.length, file })
      } catch (error) {
        photos.length = start
        const reason = error instanceof Error && error.message.includes('密碼') ? 'PDF 需要密碼' : '無法開啟 PDF'
        skipped.push(`${label} · ${reason}`)
      }
      return
    }
    try { await addPhoto(file) }
    catch { skipped.push(`${label} · 無法開啟照片或檔案格式不支援`) }
  }

  for (const file of files) {
    progress(processed, file.name)
    if (zipName.test(file.name)) {
      try {
        const { zipFiles } = await import('./device-album-zip')
        for await (const entry of zipFiles(file, name => photoName.test(name) || pdfName.test(name), notice => skipped.push(notice))) {
          progress(processed, `${file.name} › ${entry.name}`)
          await addFile(entry, `${file.name} › ${entry.name}`)
        }
      } catch { skipped.push(`${file.name} · 無法讀取壓縮檔`) }
    } else if (rarName.test(file.name) || /application\/(?:vnd\.rar|x-rar(?:-compressed)?)$/i.test(file.type)) {
      try {
        const { rarFiles } = await import('./device-album-rar')
        for (const entry of await rarFiles(file, notice => skipped.push(notice))) {
          progress(processed, `${file.name} › ${entry.name}`)
          await addFile(entry, `${file.name} › ${entry.name}`)
        }
      } catch { skipped.push(`${file.name} · 無法讀取 RAR`) }
    } else await addFile(file, file.name)
    progress(++processed)
  }

  return { photos, documents, skipped }
}

export async function importDeviceAlbum(owner: string, title: string, files: File[], progress: (done: number, detail?: string) => void) {
  const id = crypto.randomUUID()
  const { photos, documents, skipped } = await decodeAlbumFiles(id, files, progress)
  if (!photos.length) return { skipped }
  const album: DeviceAlbum = { id, owner, title, count: photos.length, created: Date.now(), cover: photos[0].thumbnail }
  await write(['albums', 'photos', 'documents'], tx => {
    tx.objectStore('albums').add(album)
    for (const photo of photos) tx.objectStore('photos').add(photo)
    for (const document of documents) tx.objectStore('documents').add(document)
  })
  deviceAlbumsChanged.value++
  return { album, skipped }
}

export async function changeDeviceCover(album: DeviceAlbum, cover: Blob | File) {
  const image = cover instanceof File ? (await previewDevicePhoto(cover)).thumbnail : cover
  await write(['albums'], tx => {
    const store = tx.objectStore('albums')
    const request = store.get(album.id)
    request.onsuccess = () => {
      if (request.result?.owner === album.owner) store.put({ ...request.result, cover: image })
      else tx.abort()
    }
  })
  deviceAlbumsChanged.value++
  return image
}

export async function removeDeviceAlbum(album: DeviceAlbum) {
  await write(['albums', 'photos', 'documents'], tx => {
    tx.objectStore('albums').delete(album.id)
    tx.objectStore('photos').delete(photoRange(album.id))
    tx.objectStore('documents').delete(photoRange(album.id))
  })
  deviceAlbumsChanged.value++
}

export async function webAlbumCover(owner: string, id: number): Promise<Blob | undefined> {
  const db = await open()
  return result(db.transaction('covers').objectStore('covers').get([owner, id]))
}

export async function changeWebAlbumCover(owner: string, id: number, file?: File) {
  const cover = file && (await previewDevicePhoto(file)).thumbnail
  await write(['covers'], tx => {
    const store = tx.objectStore('covers')
    if (cover) store.put(cover, [owner, id])
    else store.delete([owner, id])
  })
  webAlbumCoversChanged.value++
}
