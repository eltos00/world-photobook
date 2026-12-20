import { ref } from 'vue'
import type { AlbumCard } from './api'

// 分頁載入：每次 30 筆，捲動到底自動載入下一頁，避免一次載入全部
export function usePaged(fetcher: (page: number) => Promise<{ items: AlbumCard[]; total: number; [k: string]: any }>) {
  const items = ref<AlbumCard[]>([])
  const total = ref<number | null>(null)
  const loading = ref(false)
  const done = ref(false)
  const error = ref('')
  const last = ref<any>(null)
  let page = 0
  let token = 0
  async function reset() {
    token++
    loading.value = false
    page = 0; items.value = []; total.value = null; done.value = false; error.value = ''
    await more()
  }
  async function more() {
    if (loading.value || done.value) return
    const my = token
    loading.value = true
    try {
      const r = await fetcher(page + 1)
      if (my !== token) return
      page++
      const seen = new Set(items.value.map(i => i.id))
      items.value.push(...r.items.filter(i => !seen.has(i.id)))
      total.value = r.total
      last.value = r
      done.value = items.value.length >= r.total || r.items.length === 0
    } catch (e: any) {
      error.value = e.message; done.value = true
    } finally { if (my === token) loading.value = false }
  }
  return { items, total, loading, done, error, last, reset, more }
}
