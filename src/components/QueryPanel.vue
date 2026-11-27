<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { t } from '@/locales'
defineProps({
  error: { type: String, default: '' },
  retainedFilters: { type: String, default: '' },
})
const panel = ref(null)
let observer
onMounted(() => {
  observer = new ResizeObserver(() => panel.value?.parentElement?.style.setProperty('--abis-query-height', `${panel.value.getBoundingClientRect().height}px`))
  observer.observe(panel.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
<template>
  <section ref="panel" class="query-panel" :aria-label="t('common.queryFilters')">
    <el-alert v-if="error" class="query-failure" :title="retainedFilters ? t('common.queryResults.retained') : error" type="error" :closable="false">
      <template v-if="retainedFilters" #default>
        <span class="query-failure-reason">{{ error }}</span>
        <span class="query-failure-scope">{{ t('common.queryResults.exportScope', { filters: retainedFilters }) }}</span>
      </template>
    </el-alert>
    <slot />
  </section>
</template>
<style scoped>
.query-panel { position: sticky; top: calc(var(--abis-nav-height,72px) + var(--abis-workspace-top,12px) + 1px); z-index: 90; background: #fff; margin-inline: calc(-1 * var(--abis-query-side,24px)); padding-inline: var(--abis-query-side,24px); border-radius: 7px 7px 0 0; }
.query-failure { margin-bottom: 12px; }
.query-failure :deep(.el-alert__content) { min-width: 0; }
.query-failure-reason, .query-failure-scope { display: block; overflow-wrap: anywhere; }
.query-failure-scope { margin-top: 4px; }
</style>
