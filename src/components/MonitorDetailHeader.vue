<script setup>
import { HOST_RESOURCE_RANGES } from '@/constants/hostResources'
import MonitorRetryButton from '@/components/MonitorRetryButton.vue'
import { monitorText } from '@/locales/monitor'

defineProps({
  title: String,
  rangeId: String,
  failure: { type: String, default: '' },
  loading: Boolean,
})
defineEmits(['update:rangeId', 'retry'])
</script>

<template>
  <header class="monitor-detail-header">
    <div class="detail-identity">
      <slot name="leading" />
      <h2 v-if="title">{{ title }}</h2>
      <slot />
    </div>
    <div v-if="rangeId" class="detail-actions">
      <div v-if="failure" class="monitor-feedback is-error">
        <span role="status">{{ failure }}</span>
        <MonitorRetryButton :loading="loading" @retry="$emit('retry')" />
      </div>
      <div class="detail-controls">
        <slot name="actions" />
        <select :value="rangeId" class="history-range" :aria-label="monitorText('accessibility.historyRange')" @change="$emit('update:rangeId', $event.target.value)">
          <option v-for="(option, id) in HOST_RESOURCE_RANGES" :key="id" :value="id">{{ option.label }}</option>
        </select>
      </div>
    </div>
  </header>
</template>

<style scoped>
.monitor-detail-header {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px 16px;
  min-height: 58px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--abis-border);
}
.detail-identity, .detail-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
.detail-identity h2 { margin: 0; font-size: 16px; font-weight: 650; }
.detail-actions { justify-content: flex-end; margin-inline-start: auto; }
.detail-controls { display: flex; align-items: center; gap: 8px; }
.monitor-detail-header :slotted(.monitor-action) { min-height: var(--abis-monitor-control-height); }
@media (max-width: 520px) {
  .monitor-detail-header { padding: 10px 12px; }
}
</style>
