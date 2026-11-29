<template>
  <span class="badge" :class="cls">{{ label }}</span>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useApp } from '../stores/app'
const props = defineProps<{ status: string }>()
const app = useApp()
const label = computed(() => app.freeName(props.status) || props.status)
const cls = computed(() => ({ full_free: 'free', free_preview: 'warn', free_registration: 'warn', partial_paid: 'bad', paid: 'bad' } as Record<string, string>)[props.status] || '')
</script>
