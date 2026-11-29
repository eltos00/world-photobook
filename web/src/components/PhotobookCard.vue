<template>
  <router-link :to="`/photobook/${b.id}`" class="pb">
    <div class="cov">
      <img v-if="b.cover_url" :src="b.cover_url" loading="lazy" referrerpolicy="no-referrer" alt="" />
      <div v-else class="ph serif">{{ (b.person_name || b.title || '寫').charAt(0) }}</div>
      <div class="tags">
        <span class="badge">系統自動整理</span>
        <span v-if="b.mode === 'dynamic'" class="badge ok">動態</span>
        <span v-if="b.new_count" class="badge warn">新增 {{ b.new_count }}</span>
      </div>
      <div class="bl"><span class="badge">{{ b.photo_count }} 張</span><span v-if="b.unseen" class="badge">未看 {{ b.unseen }}</span></div>
    </div>
    <div class="t">{{ b.title }}</div>
    <div class="m muted">{{ b.updated_at ? '更新 ' + b.updated_at.slice(0, 10) : '' }}</div>
  </router-link>
</template>
<script setup lang="ts">
defineProps<{ b: any }>()
</script>
<style scoped>
.pb { display: grid; gap: 6px; }
.cov { position: relative; aspect-ratio: 3/4; border-radius: 4px 14px 14px 4px; overflow: hidden; border: 1px solid var(--line-strong); background: var(--bg3);
  box-shadow: -6px 0 0 -3px var(--bg2), -9px 0 0 -4px var(--line-strong), 0 10px 30px rgba(0,0,0,.35); }
.cov::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 10px; background: linear-gradient(90deg, rgba(0,0,0,.45), transparent); z-index: 1; }
.cov img { width: 100%; height: 100%; object-fit: cover; transition: transform .6s; }
.pb:hover img { transform: scale(1.04); }
.ph { display: grid; place-items: center; height: 100%; font-size: 48px; color: var(--gold); }
.tags { position: absolute; top: 8px; left: 14px; display: flex; gap: 4px; flex-wrap: wrap; z-index: 2; }
.bl { position: absolute; bottom: 8px; left: 14px; display: flex; gap: 4px; z-index: 2; }
.t { font-size: 14px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.m { font-size: 12px; }
</style>
