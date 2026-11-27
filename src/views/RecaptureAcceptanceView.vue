<script setup>
import { ref, shallowRef, computed, onMounted } from 'vue'
import api from '@/api'
import { LocalizedError } from '@/api/errors'
import { t } from '@/locales'
import { applicantText } from '@/locales/applicants'
import { emptyApplicantQuery, useApplicantListStore } from '@/stores/applicants'
const store = useApplicantListStore()
const scenario = ref('default')
const loading = ref(false)
const failure = shallowRef(null)
const error = computed(() => failure.value?.message || '')
const phases = ['document-original', 'document-deleted', 'document-face', 'document-complete']
const legacy = ['original', 'deleted', 'face', 'complete', 'failed']
const acceptanceText = (key, variables) => applicantText(`recaptureAcceptance.${key}`, variables)
const scenarioLabel = value => applicantText(`recaptureAcceptance.scenarios.${value}`, {}, '—')

async function read() {
  loading.value = true
  failure.value = null
  try { scenario.value = (await api.getRecaptureScenario()).scenario }
  catch (e) { failure.value = e?.message ? e : new LocalizedError('applicants.recaptureAcceptance.loadFailed') }
  finally { loading.value = false }
}
async function change(value) {
  loading.value = true
  failure.value = null
  try {
    const result = await api.setRecaptureScenario(value)
    scenario.value = result.scenario
    store.query = { ...emptyApplicantQuery(), userId: value === 'default' ? '' : result.userId }
    store.timeRange = []
    store.detailContext.restore = false
    store.scroll.restore = false
  } catch (e) { failure.value = e?.message ? e : new LocalizedError('applicants.recaptureAcceptance.changeFailed') }
  finally { loading.value = false }
}
onMounted(read)
</script>
<template>
  <el-card class="recapture-acceptance" v-loading="loading">
    <h1>{{ t('common.pageTitle.routes.recapture-acceptance') }}</h1>
    <p class="current-scenario" role="status">{{ acceptanceText('currentScenario', { scenario: scenarioLabel(scenario) }) }}</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <h2>U301 / U302 / U303</h2>
    <div class="scenario-choices">
      <el-button v-for="value in phases" :key="value" :type="scenario === value ? 'primary' : 'default'" :disabled="loading" @click="change(value)">{{ scenarioLabel(value) }}</el-button>
    </div>
    <details class="legacy-samples">
      <summary>U900</summary>
      <div class="scenario-choices">
        <el-button v-for="value in legacy" :key="value" :disabled="loading" @click="change(value)">{{ scenarioLabel(value) }}</el-button>
      </div>
    </details>
    <div class="acceptance-actions">
      <el-button :disabled="loading" @click="change('default')">{{ acceptanceText('restoreDefault') }}</el-button>
      <router-link :to="{ name: 'applicants' }">{{ acceptanceText('viewApplicants') }}</router-link>
    </div>
  </el-card>
</template>
<style scoped>
h1 { margin: 0 0 16px; font-size: 22px; }h2 { margin: 24px 0 12px; font-size: 16px; }.current-scenario { color: var(--abis-muted); font-size: 14px; }.scenario-choices,.acceptance-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }.scenario-choices .el-button { margin: 0; }.legacy-samples { margin: 24px 0; font-size: 14px; }.legacy-samples summary { cursor: pointer; margin-bottom: 12px; }.acceptance-actions { margin-top: 24px; }a { color: var(--el-color-primary); text-decoration: none; }
</style>
