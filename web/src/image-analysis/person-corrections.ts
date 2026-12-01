import { saveCorrection, taggedKey } from './people-store'

type Corrections = Record<string, string>
const key = 'wp-photo-corrections-v6'
function read(): Record<string, Corrections> {
  try { return JSON.parse(localStorage.getItem(key) || '{}') || {} }
  catch { return {} }
}
export function photoCorrections(photo: unknown): Corrections {
  return read()[taggedKey(photo)] || {}
}
export function correctPhoto(photo: unknown, field: string, value: string) {
  const id = taggedKey(photo)
  if (!id) throw new Error('照片沒有可保存的來源識別')
  const all = read()
  all[id] = { ...all[id], [field]: value }
  localStorage.setItem(key, JSON.stringify(all))
}

const writes = new Map<number, ReturnType<typeof saveCorrection>>()
export function correctProfile(id: number, field: string, value: string) {
  const previous = writes.get(id)
  const next = (previous ? previous.catch(() => undefined) : Promise.resolve())
    .then(() => saveCorrection(id, field, value))
  writes.set(id, next)
  const release = () => { if (writes.get(id) === next) writes.delete(id) }
  void next.then(release, release)
  return next
}
