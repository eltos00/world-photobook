<template>
  <section v-if="items.length || showEmpty" class="shelf">
    <div class="head">
      <div>
        <div v-if="eyebrow" class="eyebrow">{{ eyebrow }}</div>
        <h2 class="serif">{{ title }}</h2>
      </div>
      <router-link v-if="to" :to="to" class="more">查看全部 <Icon name="chevronRight" :size="16" /></router-link>
    </div>
    <div v-if="items.length" class="track" data-photo-wall ref="track">
      <div v-for="a in items" :key="a.id" class="cell"><AlbumCard :album="a" mode="grid" /></div>
    </div>
    <div v-else class="muted none">{{ emptyText }}</div>
  </section>
</template>
<script setup lang="ts">
import AlbumCard from './AlbumCard.vue'
import Icon from './Icon.vue'
withDefaults(defineProps<{ title: string; items: any[]; to?: any; eyebrow?: string; showEmpty?: boolean; emptyText?: string }>(),
  { showEmpty: false, emptyText: '尚無內容' })
</script>
<style scoped>
.shelf { margin: 34px 0 8px; }
.head { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 14px; gap: 10px; }
h2 { margin: 2px 0 0; font-size: clamp(19px, 2vw, 24px); font-weight: 500; letter-spacing: .06em; }
.more { display: inline-flex; align-items: center; gap: 2px; color: var(--gold); font-size: 13px; white-space: nowrap; }
.track { display: grid; grid-auto-flow: column; grid-auto-columns: clamp(150px, 15vw, 220px); gap: 16px; overflow-x: auto; scroll-snap-type: x mandatory;
  padding-bottom: 6px; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.cell { scroll-snap-align: start; }
.none { padding: 18px 0; font-size: 13px; }
@media (max-width: 760px) { .track { grid-auto-columns: 42vw; gap: 10px; } .shelf { margin-top: 24px; } }
</style>
