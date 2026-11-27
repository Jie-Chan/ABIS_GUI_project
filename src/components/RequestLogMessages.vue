<script setup>
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { logText } from '@/locales/logs.js'
import { copyText } from '@/utils/clipboard'
import { formatLogTime } from '@/utils/log'

const props = defineProps({
  requestBody: { default: null },
  responseBody: { default: null },
  selectedResponse: { default: null },
  responseCount: Number,
})
const expanded = ref(['request', 'response'])
const messages = computed(() => [
  { key: 'request', body: props.requestBody, empty: 'messages.missingRequest' },
  { key: 'response', body: props.responseBody, empty: 'messages.missingResponse' },
].map(message => ({
  ...message,
  title: logText(`messages.${message.key}`),
  label: logText(`messages.${message.key}Json`),
  text: message.body == null ? null : JSON.stringify(message.body, null, 2),
})))
async function copyMessage(text) {
  try {
    await copyText(text)
    ElMessage.success(logText('messages.copied'))
  } catch {
    ElMessage.error(logText('messages.copyFailed'))
  }
}
</script>
<template>
  <section class="request-response" :aria-label="logText('detail.messages')">
    <p v-if="responseCount > 1 && selectedResponse" class="message-attempt">
      {{ selectedResponse.attemptId }} · {{ formatLogTime(selectedResponse.at) }}
    </p>
    <el-collapse v-model="expanded" class="message-panels">
      <div v-for="message in messages" :key="message.key" class="message-panel" :class="{ 'has-body': message.text !== null }">
        <el-collapse-item :title="message.title" :name="message.key">
          <pre v-if="message.text !== null" tabindex="0" :aria-label="message.label"><code>{{ message.text }}</code></pre>
          <p v-else class="message-empty">{{ logText(message.empty) }}</p>
        </el-collapse-item>
        <el-button v-if="message.text !== null" class="message-copy" link type="primary"
          :aria-label="logText('messages.copyLabel', { message: message.title })" @click="copyMessage(message.text)">
          {{ logText('messages.copy') }}
        </el-button>
      </div>
    </el-collapse>
  </section>
</template>
<style scoped>
.request-response { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.message-attempt { flex-shrink: 0; margin: 0 0 8px; color: var(--abis-muted); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.message-panels {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: minmax(0, max-content);
  min-height: 0;
  gap: 10px;
  border: 0;
  --el-collapse-header-height: 40px;
}
.message-panel { position: relative; min-width: 0; border: 1px solid var(--abis-border); border-radius: 8px; }
.message-panel.has-body,
.message-panel.has-body :deep(.el-collapse-item),
.message-panel.has-body :deep(.el-collapse-item__wrap),
.message-panel.has-body :deep(.el-collapse-item__content) { display: flex; flex-direction: column; min-height: 0; }
.message-panel :deep(.el-collapse-item__header) { flex-shrink: 0; padding: 0 12px; border: 0; border-radius: 7px; font-weight: 600; }
.message-panel.has-body :deep(.el-collapse-item__title) { margin-inline-end: 60px; }
.message-panel :deep(.el-collapse-item__arrow) { flex-shrink: 0; }
.message-panel :deep(.el-collapse-item__header:focus-visible) { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.message-panel :deep(.el-collapse-item__wrap) { border: 0; }
.message-panel :deep(.el-collapse-item__content) { padding: 0 10px 10px; }
.message-copy { position: absolute; inset: 8px 34px auto auto; min-height: 24px; font-size: 12px; }
.message-panel pre {
  min-height: 0;
  max-height: clamp(160px, 30vh, 290px);
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--abis-border);
  border-radius: 5px;
  background: #f7f9fc;
  color: #213955;
  font: 12px/1.65 ui-monospace, SFMono-Regular, Consolas, monospace;
  white-space: pre;
  tab-size: 2;
}
.message-panel pre:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.message-empty { margin: 0; padding: 10px 12px; border-radius: 5px; background: #f7f9fc; color: var(--abis-muted); font-size: 13px; }
</style>
