import { ref } from 'vue'

export type DeviceAlbum = { id: string; owner: string; title: string; count: number; cover: Blob; created: number }
export type DevicePhoto = { albumId: string; index: number; name: string; original: File; thumbnail: Blob; width: number; height: number }
export const deviceAlbumsChanged = ref(0)
export const webAlbumCoversChanged = ref(0)
const photoTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/heic', 'image/heif']
export const acceptedPhotoFiles = [...photoTypes, '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.heic', '.heif'].join(',')

let database: Promise<IDBDatabase> | undefined
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('wp-device-albums', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('albums', { keyPath: 'id' }).createIndex('owner', 'owner')
      db.createObjectStore('photos', { keyPath: ['albumId', 'index'] })
      db.createObjectStore('covers')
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

export async function loadDeviceAlbum(owner: string, id: string): Promise<{ album: DeviceAlbum; photos: DevicePhoto[] } | undefined> {
  const db = await open()
  const tx = db.transaction(['albums', 'photos'])
  const album = await result(tx.objectStore('albums').get(id)) as DeviceAlbum | undefined
  if (album?.owner !== owner) return
  const photos = await result(tx.objectStore('photos').getAll(photoRange(id))) as DevicePhoto[]
  return { album, photos }
}

async function preview(file: File) {
  const genericType = !file.type || file.type === 'application/octet-stream'
  const supported = genericType ? /\.(?:jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i.test(file.name) : photoTypes.includes(file.type)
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

export async function importDeviceAlbum(owner: string, title: string, files: File[], progress: (done: number) => void) {
  const id = crypto.randomUUID()
  const photos: DevicePhoto[] = []
  const skipped: string[] = []
  for (const [index, file] of files.entries()) {
    try { photos.push({ albumId: id, index, name: file.name, original: file, ...await preview(file) }) }
    catch { skipped.push(file.name) }
    progress(index + 1)
  }
  if (!photos.length) return { skipped }
  const album: DeviceAlbum = { id, owner, title, count: photos.length, created: Date.now(), cover: photos[0].thumbnail }
  await write(['albums', 'photos'], tx => {
    tx.objectStore('albums').add(album)
    for (const photo of photos) tx.objectStore('photos').add(photo)
  })
  deviceAlbumsChanged.value++
  return { album, skipped }
}

export async function changeDeviceCover(album: DeviceAlbum, cover: Blob | File) {
  const image = cover instanceof File ? (await preview(cover)).thumbnail : cover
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
  await write(['albums', 'photos'], tx => {
    tx.objectStore('albums').delete(album.id)
    tx.objectStore('photos').delete(photoRange(album.id))
  })
  deviceAlbumsChanged.value++
}

export async function webAlbumCover(owner: string, id: number): Promise<Blob | undefined> {
  const db = await open()
  return result(db.transaction('covers').objectStore('covers').get([owner, id]))
}

export async function changeWebAlbumCover(owner: string, id: number, file?: File) {
  const cover = file && (await preview(file)).thumbnail
  await write(['covers'], tx => {
    const store = tx.objectStore('covers')
    if (cover) store.put(cover, [owner, id])
    else store.delete([owner, id])
  })
  webAlbumCoversChanged.value++
}
