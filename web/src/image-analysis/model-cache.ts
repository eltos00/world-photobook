// SmolVLM2 的大型模型檔使用瀏覽器私有檔案系統。其他檔案維持 Transformers.js 共用快取。
export const smolCacheDirectory = 'world-photobook-smolvlm2-v1'
export async function smolModelCache() {
  const root = await navigator.storage?.getDirectory()
  if (!root) return undefined
  const files = await root.getDirectoryHandle(smolCacheDirectory, { create: true })
  const browser = await caches.open('transformers-cache')
  async function key(request: string) {
    if (!/SmolVLM2-500M-Video-Instruct/i.test(request)) return ''
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request))
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  }
  return {
    async match(request: string) {
      const name = await key(request)
      if (name) {
        try {
          const file = await (await files.getFileHandle(name)).getFile()
          if (file.size) return new Response(file, { headers: { 'Content-Length': String(file.size) } })
        } catch { /* 檔案未下載或瀏覽器已清理 */ }
      }
      return browser.match(request)
    },
    async put(request: string, response: Response) {
      const name = await key(request)
      if (!name || !response.body) return browser.put(request, response)
      const save = async () => {
        const handle = await files.getFileHandle(name, { create: true })
        const writable = await handle.createWritable()
        await response.body!.pipeTo(writable)
      }
      try { await save() }
      catch (error) {
        if (response.bodyUsed) throw error
        await browser.put(request, response)
      }
    },
  }
}
export async function clearSmolModelCache() {
  if (typeof navigator.storage?.getDirectory !== 'function') return
  try {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(smolCacheDirectory, { recursive: true })
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
  }
}
