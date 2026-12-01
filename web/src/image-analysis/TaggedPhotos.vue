<template>
  <section v-if="facts.length" class="panel">
    <h2 class="serif">人物資料來源</h2>
    <div v-for="row in facts" :key="row.label" class="row">
      <span>{{ row.label }}</span><b>{{ row.value }}</b><span class="muted tiny">{{ row.note }}</span>
    </div>
  </section>
  <section v-if="saved.length" class="panel">
    <h2 class="serif">已收藏的寫真集</h2>
    <ul><li v-for="book in saved" :key="book.kind + book.id"><router-link class="gold" :to="{ name: book.kind, params: { id: book.id } }">{{ book.title }}</router-link></li></ul>
  </section>
  <section v-if="photos.length" class="panel">
    <h2 class="serif">已標記照片</h2>
    <ul>
      <li v-for="photo in photos" :key="photo.key"><a :href="photo.url" target="_blank" rel="noopener noreferrer" class="gold">{{ photo.title }}</a></li>
    </ul>
  </section>
  <div v-if="queries.length" class="row">
    <router-link v-for="name in queries" :key="name" class="btn small" :to="{ path: '/search', query: { q: name } }">搜尋 {{ name }} 的照片</router-link>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { sb } from '../sb'
import { sourceUrl } from './sizes'
import { readProfile } from './people-store'
import { ageFromBirth, profileFacts, publicLabels } from './profile-fields'

type Book = { id: number; title: string; kind: 'album' | 'photobook' }
const props = defineProps<{ id: number; names: string[]; books: Book[] }>()
const photos = ref<{ key: string; title: string; url: string }[]>([])
const queries = computed(() => [...new Set(props.names.filter(Boolean))].slice(0, 5))
const saved = ref<Book[]>([])
const facts = ref<{ label: string; value: string; note?: string }[]>([])
watch(() => [props.id, props.books] as const, async ([id, books], _, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  saved.value = []
  facts.value = []
  if (books.length) {
    const lookup = await sb.from('wp_favorites').select('target_id,target_type')
      .in('target_type', ['album', 'photobook']).in('target_id', [...new Set(books.map(b => b.id))].slice(0, 100))
      .abortSignal(controller.signal)
    if (controller.signal.aborted) return
    const keys = new Set((lookup.data || []).map((row) => row.target_type + ':' + row.target_id))
    saved.value = books.filter((book) => keys.has(book.kind + ':' + book.id))
  }
  const profile = await readProfile(id).catch(() => null)
  if (controller.signal.aborted || !profile) return
  const data = profileFacts(profile, true)
  const birth = profile.overrides.birth || profile.person.birth_date
  const age = birth ? ageFromBirth(birth) : null
  if ((age != null && age < 18) || (data.age && parseInt(data.age.field.value, 10) < 18)) return
  facts.value = Object.entries(data).map(([key, entry]) => ({
    label: key === 'age' ? '年齡' : publicLabels[key as keyof typeof publicLabels],
    value: entry.field.value, note: entry.field.note,
  }))
}, { immediate: true })
watch(() => props.id, async (id, _, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  photos.value = []
  const result = await sb.from('wp_photo_person_tags').select('photo_key,photo').eq('person_id', id).order('updated_at', { ascending: false }).limit(100).abortSignal(controller.signal)
  if (controller.signal.aborted || result.error) return
  photos.value = (result.data || []).flatMap(({ photo, photo_key }) => {
    const url = sourceUrl(photo?.page_url || '') || sourceUrl(photo?.image_url || '')
    return url ? [{ key: photo_key, url, title: photo?.title || '開啟照片' }] : []
  })
}, { immediate: true })
</script>
