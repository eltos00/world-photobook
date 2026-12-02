<template>
  <section v-if="items.length" class="hero" @mouseenter="pause = true" @mouseleave="pause = false"
           @touchstart.passive="ts" @touchend.passive="te">
    <transition name="hero" mode="out-in">
      <router-link :key="cur.id" :to="`/album/${cur.id}`" class="slide">
        <div class="bgimg" @click="openAlbumCover($event, router, cur)"><Cover :album="cur" ratio="auto" :width="1400" /></div>
        <div class="shade" />
        <div class="txt">
          <div class="eyebrow">{{ cur.fav ? '我的收藏精選' : '近期新增' }}</div>
          <h1 class="serif">{{ cur.title_zh || cur.title }}</h1>
          <div class="row meta">
            <span v-if="cur.person_name" class="gold">{{ cur.person_name }}</span>
            <span v-if="cur.country">{{ app.countryName(cur.country) }}</span>
            <FreeBadge :status="cur.free_status" />
            <span v-if="cur.photo_count" class="muted">{{ cur.photo_count }} 張</span>
          </div>
          <span class="btn primary">開始瀏覽</span>
        </div>
      </router-link>
    </transition>
    <button class="nav l icon-btn gallery-chrome" aria-label="上一個" @click="step(-1)"><Icon name="chevronLeft" /></button>
    <button class="nav r icon-btn gallery-chrome" aria-label="下一個" @click="step(1)"><Icon name="chevronRight" /></button>
    <div class="dots gallery-chrome"><button v-for="(a, i) in items" :key="a.id" :class="{ on: i === idx }" :aria-label="`第 ${i + 1} 個`" @click="idx = i" /></div>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { openAlbumCover } from '../photo-browsing/fullscreen'
import Cover from './Cover.vue'
import FreeBadge from './FreeBadge.vue'
import Icon from './Icon.vue'
import { useApp } from '../stores/app'
const props = defineProps<{ items: any[] }>()
const app = useApp()
const router = useRouter()
const idx = ref(0)
const pause = ref(false)
const cur = computed(() => props.items[idx.value % Math.max(1, props.items.length)])
function step(d: number) { idx.value = (idx.value + d + props.items.length) % props.items.length }
let timer = 0
onMounted(() => { timer = window.setInterval(() => { if (!pause.value && props.items.length > 1 && !document.hidden) step(1) }, 6500) })
onBeforeUnmount(() => clearInterval(timer))
let x0 = 0
const ts = (e: TouchEvent) => { x0 = e.touches[0].clientX }
const te = (e: TouchEvent) => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1) }
</script>
<style scoped>
.hero { position: relative; height: clamp(320px, 52vh, 560px); border-radius: 22px; overflow: hidden; border: 1px solid var(--line); margin-top: 8px; }
.slide { position: absolute; inset: 0; display: block; }
.bgimg { position: absolute; inset: 0; }
.bgimg :deep(.cover) { height: 100%; }
.bgimg :deep(img) { object-position: center 25%; }
.shade { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(90deg, rgba(8,8,10,.92) 0%, rgba(8,8,10,.55) 42%, transparent 75%),
  linear-gradient(0deg, rgba(8,8,10,.7), transparent 40%); }
.txt { position: absolute; left: clamp(20px, 5vw, 64px); bottom: clamp(26px, 6vh, 60px); max-width: min(560px, 80%); display: grid; gap: 14px; color: #efe6d2; }
h1 { margin: 0; font-size: clamp(24px, 3.6vw, 44px); line-height: 1.2; font-weight: 500; letter-spacing: .03em;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.meta { font-size: 14px; }
.txt .btn { justify-self: start; }
.nav { position: absolute; top: 50%; transform: translateY(-50%); }
.nav.l { left: 14px; } .nav.r { right: 14px; }
.dots { position: absolute; right: 24px; bottom: 22px; display: flex; gap: 6px; }
.dots button { width: 22px; height: 3px; border: 0; background: rgba(255,255,255,.3); border-radius: 2px; cursor: pointer; padding: 0; transition: all .3s; }
.dots button.on { background: var(--gold); width: 36px; }
.hero-enter-active, .hero-leave-active { transition: opacity .7s ease; }
.hero-enter-from, .hero-leave-to { opacity: 0; }
@media (max-width: 760px) { .hero { height: 62vh; border-radius: 16px; } .nav { display: none; } .dots { left: 20px; right: auto; bottom: 14px; } .txt { bottom: 34px; } }
</style>
