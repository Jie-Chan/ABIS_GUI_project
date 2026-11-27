<script setup>
import UiIcon from '@/components/UiIcon.vue'
import { monitorText } from '@/locales/monitor'

defineProps({ loading: Boolean })
defineEmits(['retry'])
</script>

<template>
  <button type="button" class="monitor-retry" :disabled="loading" :aria-busy="loading" @click="$emit('retry')">
    <span v-for="message in ['retry', 'retrying']" :key="message" class="retry-content"
      :class="{ 'is-hidden': loading !== (message === 'retrying') }">
      <UiIcon name="refresh" :size="14" />
      <span>{{ monitorText('messages.' + message) }}</span>
    </span>
  </button>
</template>

<style scoped>
.monitor-retry {
  display: inline-grid;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 86px;
  min-height: var(--abis-monitor-control-height);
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
.retry-content { display: flex; grid-area: 1 / 1; align-items: center; justify-content: center; gap: 4px; }
.retry-content.is-hidden { visibility: hidden; }
</style>
