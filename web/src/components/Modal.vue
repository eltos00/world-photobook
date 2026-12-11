<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="open" class="mask" :class="{'no-selection':noSelection}" @contextmenu="guardSelection" @selectstart="guardSelection" @click.self="closeOnBackdrop && $emit('close')">
        <div class="dlg panel" :style="{ maxWidth: width }" role="dialog" aria-modal="true" :aria-labelledby="titleId">
          <div class="hd">
            <h3 :id="titleId" class="serif">{{ title }}</h3>
            <button class="icon-btn" aria-label="關閉" @click="$emit('close')"><Icon name="close" /></button>
          </div>
          <div class="bd"><slot /></div>
          <div v-if="$slots.footer" class="ft"><slot name="footer" /></div>
        </div>
      </div>
    </transition>
  </teleport>
</template>
<script setup lang="ts">
import { useId } from 'vue'
import Icon from './Icon.vue'
const titleId = useId()
const props=withDefaults(defineProps<{ open: boolean; title: string; width?: string; noSelection?: boolean; closeOnBackdrop?: boolean }>(), { width: '560px', closeOnBackdrop: true })
function guardSelection(event:Event){
  if (props.noSelection && !(event.target as Element)?.closest('input,textarea,[contenteditable]')) event.preventDefault()
}
defineEmits<{ close: [] }>()
</script>
<style scoped>
.mask { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,.6); display: grid; place-items: center; padding: 16px; backdrop-filter: blur(6px); }
.dlg { width: 100%; max-height: 90vh; overflow: auto; background: var(--glass-strong); box-shadow: var(--shadow); padding: 0; }
.hd { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--glass-strong); z-index: 1; }
.hd h3 { margin: 0; font-weight: 500; letter-spacing: .06em; }
.bd { padding: 18px 20px; display: grid; gap: 14px; }
.ft { padding: 14px 20px; border-top: 1px solid var(--line); display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
@media (max-width: 760px) { .mask { place-items: end stretch; padding: 0; } .dlg { max-height: 92vh; border-radius: 20px 20px 0 0; padding-bottom: env(safe-area-inset-bottom); } }
.no-selection {user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.no-selection :deep(:is(input,textarea,[contenteditable])) {user-select:text;-webkit-user-select:text;-webkit-touch-callout:default}
</style>
