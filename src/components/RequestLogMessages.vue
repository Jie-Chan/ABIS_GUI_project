<script setup>
import { ref, watch } from 'vue'
import { logText } from '@/locales/logs.js'
import { formatLogTime } from '@/utils/log'
const props = defineProps({ record: Object, visible: Boolean, requestBody: { default: null }, responseBody: { default: null }, selectedResponse: { default: null }, responseCount: Number })
const expanded = ref(['request','response'])
watch([() => props.record.requestId, () => props.visible], () => { expanded.value = ['request','response'] })
</script>
<template>
      <section class="request-response" :aria-label="logText('detail.messages')">
        <p v-if="responseCount > 1 && selectedResponse" class="section-help">{{ selectedResponse.attemptId }} · {{ formatLogTime(selectedResponse.at) }}</p>
        <el-collapse v-model="expanded">
          <el-collapse-item :title="logText('messages.request')" name="request"><pre v-if="requestBody != null" tabindex="0" :aria-label="logText('messages.requestJson')">{{ JSON.stringify(requestBody, null, 2) }}</pre><p v-else>{{ logText('messages.missingRequest') }}</p></el-collapse-item>
          <el-collapse-item :title="logText('messages.response')" name="response"><pre v-if="responseBody != null" tabindex="0" :aria-label="logText('messages.responseJson')">{{ JSON.stringify(responseBody, null, 2) }}</pre><p v-else>{{ logText('messages.missingResponse') }}</p></el-collapse-item>
        </el-collapse>
      </section>
</template>
<style scoped>
.section-help { font-size:12px; color:var(--abis-muted); line-height:1.7; }.request-response pre { padding:14px; border:1px solid var(--abis-border); border-radius:6px; background:#f7f9fc; color:#31476b; font-size:12px; line-height:1.7; max-height:260px; overflow:auto; white-space:pre; }
</style>
