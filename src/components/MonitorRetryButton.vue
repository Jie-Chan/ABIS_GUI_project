<script setup>
import UiIcon from '@/components/UiIcon.vue'
import { monitorText } from '@/locales/monitor'

defineProps({ loading: Boolean })
defineEmits(['retry'])
</script>

<template>
  <button type="button" class="monitor-retry" :disabled="loading" :aria-busy="loading" @click="$emit('retry')">
    <UiIcon name="refresh" :size="14" />
    <span>{{ monitorText(loading ? 'messages.retrying' : 'messages.retry') }}</span>
  </button>
</template>

<style scoped>
.monitor-retry {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 86px;
  min-height: 24px;
  padding: 2px 8px;
  border: 0;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary-dark-2);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
}
.monitor-retry:hover:enabled { background: var(--el-color-primary-light-8); }
.monitor-retry:disabled { cursor: default; color: var(--abis-muted); }
</style>
