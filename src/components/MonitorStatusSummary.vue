<script setup>
import MonitorRetryButton from '@/components/MonitorRetryButton.vue'
import UiIcon from '@/components/UiIcon.vue'
import { monitorText } from '@/locales/monitor'

const active = defineModel({ type: String, required: true })
defineProps({
  label: { type: String, required: true },
  items: { type: Array, required: true },
  note: { type: String, default: '' },
  message: { type: String, default: '' },
  failed: Boolean,
  loading: Boolean,
})
defineEmits(['retry'])

function preview(event, status = 'all') {
  if (event.pointerType === 'mouse') active.value = status
}
</script>

<template>
  <div class="monitor-summary">
    <div class="summary-states">
      <div class="status-overview" role="group" :aria-label="label"
        @pointerleave="preview" @keydown.esc="active = 'all'">
        <button v-for="item in items" :key="item.key" type="button" class="summary-button"
          :data-status="item.key" :aria-label="monitorText('accessibility.summaryItem', { label: item.label, count: item.count ?? '—' })"
          :aria-pressed="active === item.key" @pointerenter="preview($event, item.key)" @click="active = item.key">
          <span>{{ item.label }}</span><strong class="summary-count">{{ item.count ?? '—' }}</strong>
        </button>
      </div>
      <span v-if="note" class="summary-note" role="status"><UiIcon name="info" :size="14" />{{ note }}</span>
    </div>
    <div v-if="message" class="summary-feedback monitor-feedback" :class="{ 'is-error': failed }">
      <span role="status">{{ message }}</span>
      <MonitorRetryButton v-if="failed" :loading="loading" @retry="$emit('retry')" />
    </div>
  </div>
</template>

<style scoped>
.monitor-summary { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; min-height: 38px; }
.summary-states { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
.summary-feedback { justify-content: flex-end; margin-inline-start: auto; }
.summary-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 5px;
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
  font-size: 12px;
}
.status-overview { display: grid; min-width: 0; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.summary-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 38px;
  min-width: 90px;
  padding: 5px 12px;
  border: 1px solid var(--abis-border);
  border-radius: 6px;
  background: #fff;
  color: var(--abis-muted);
  font-size: 13px;
  white-space: nowrap;
}
.summary-button[aria-pressed="true"] { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary-light-7); }
.summary-button[data-status="normal"][aria-pressed="true"] {
  background: var(--el-color-success-light-9);
  border-color: var(--el-color-success-light-7);
  color: var(--el-color-success);
}
.summary-button[data-status="abnormal"][aria-pressed="true"] {
  background: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger-light-7);
  color: var(--el-color-danger);
}
.summary-count { color: var(--el-text-color-primary); font-size: 17px; font-weight: 650; font-variant-numeric: tabular-nums; }
[data-status="normal"] .summary-count { color: var(--el-color-success); }
[data-status="abnormal"] .summary-count { color: var(--el-color-danger); }
[data-status="unknown"] .summary-count, [data-status="unmapped"] .summary-count { color: var(--el-color-info); }
@media (max-width: 520px) {
  .summary-states, .status-overview { width: 100%; }
  .summary-button { min-width: 0; padding-inline: 4px; gap: 5px; font-size: 12px; }
  .summary-count { font-size: 15px; }
}
</style>
