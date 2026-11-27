<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useNavigationStore } from '@/stores/navigation'
import { useMonitorStore } from '@/stores/monitor'
import { HOST_RESOURCE_RANGES } from '@/constants/hostResources'
import { MONITOR_SERVICE_GROUPS, MONITOR_STATUS_META } from '@/constants/monitor'
import { locale } from '@/locales'
import { monitorText } from '@/locales/monitor'
import { formatDisplayDateTime } from '@/utils/datetime'
import { localDisplayName } from '@/utils/displayName'
import MonitorDetailHeader from '@/components/MonitorDetailHeader.vue'
import MonitorStatusSummary from '@/components/MonitorStatusSummary.vue'
import ServiceMonitorCharts from '@/components/ServiceMonitorCharts.vue'
import UiIcon from '@/components/UiIcon.vue'

const store = useMonitorStore()
const navigation = useNavigationStore()
const highlightedStatus = ref('all')
const detailContent = ref(null)
const instancesCollapsed = ref(false)
const range = computed(() => HOST_RESOURCE_RANGES[store.rangeId])
const statusIcons = { normal: 'check', abnormal: 'alert', unknown: 'info' }

function highlightClass(status) {
  if (highlightedStatus.value === 'all') return
  return status === highlightedStatus.value ? 'is-highlighted' : 'is-dimmed'
}

function serviceSummary(instances) {
  if (!instances.length) return { status: null, counts: [] }
  const totals = { normal: 0, abnormal: 0, unknown: 0 }
  for (const instance of instances) totals[instance.status]++
  const status = ['abnormal', 'unknown', 'normal'].find(state => totals[state] > 0)
  const statusLabel = totals.abnormal > 0 && totals.abnormal < instances.length
    ? monitorText('status.partialAbnormal') : MONITOR_STATUS_META[status].label
  const counts = Object.entries(totals).filter(([, count]) => count > 0).map(([state, count]) => ({
    state, count, label: MONITOR_STATUS_META[state].label,
  }))
  return { status, statusLabel, counts }
}

const groups = computed(() => {
  if (!store.fetchedAt) return []
  const byId = new Map(store.items.map(item => [item.serviceId, item.instances]))
  return MONITOR_SERVICE_GROUPS.map(group => ({
    id: group.id,
    label: monitorText('serviceGroups.' + group.id),
    services: group.serviceIds.map(id => {
      const name = monitorText('services.' + id)
      const instances = (byId.get(id) ?? []).map((instance, index) => ({
        ...instance,
        name: localDisplayName(instance.instanceDisplayName, locale.value,
          monitorText('instanceName', { name, number: String(index + 1).padStart(2, '0') })),
        hostName: localDisplayName(instance.displayName, locale.value, instance.hostId),
        status: instance.status === 'running' ? 'normal' : instance.status,
      }))
      return { id, name, instances, ...serviceSummary(instances) }
    }),
  }))
})
const services = computed(() => groups.value.flatMap(group => group.services).filter(service => service.instances.length))
const selectedService = computed(() => services.value.find(service => service.id === store.serviceId))
const multipleInstances = computed(() => (selectedService.value?.instances.length ?? 0) > 1)
const showInstanceSummary = computed(() => multipleInstances.value && instancesCollapsed.value)
const instanceToggleLabel = computed(() => monitorText(showInstanceSummary.value ? 'actions.expandInstances' : 'actions.collapseInstances'))
const summary = computed(() => [
  { key: 'all', label: monitorText('status.all'), count: store.fetchedAt ? services.value.length : null },
  ...['normal', 'abnormal', 'unknown'].map(key => ({
    key, label: monitorText('status.' + key),
    count: store.fetchedAt ? services.value.filter(service => service.status === key).length : null,
  })),
])
const feedback = computed(() => {
  if (!store.error) return store.fetchedAt ? '' : monitorText('messages.loading')
  if (!store.lastSuccessfulStatusAt) return monitorText('messages.monitorUnavailable')
  return monitorText('messages.monitorStale', {
    time: formatDisplayDateTime(store.lastSuccessfulStatusAt, 'HH:mm:ss'),
  })
})

watch(services, available => {
  if (available.some(service => service.id === store.serviceId)) return
  const next = available.find(service => service.status === 'abnormal')
    ?? available.find(service => service.id === 'abis-system')
    ?? available[0]
  store.selectService(next?.id ?? null)
})

function selectService(id) {
  if (store.serviceId === id) return
  if (detailContent.value) detailContent.value.scrollTop = 0
  store.selectService(id)
}

let active = true
function scrollContainer() {
  return window.matchMedia('(min-width: 840px)').matches ? detailContent.value : document.scrollingElement
}
onBeforeRouteLeave(() => { navigation.monitor.scroll = scrollContainer()?.scrollTop ?? 0 })
onMounted(async () => {
  await store.start()
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const container = scrollContainer()
  if (active && container) container.scrollTop = navigation.monitor.scroll
})
onUnmounted(() => { active = false; store.stop() })
</script>

<template>
  <section class="monitor-page monitor-workspace" :aria-label="monitorText('nav.services')">
    <MonitorStatusSummary v-model="highlightedStatus" :label="monitorText('accessibility.serviceSummary')" :items="summary"
      :message="feedback" :failed="!!store.error" :loading="store.loading" @retry="store.refresh()" />

    <section v-if="groups.length || !store.error" class="service-groups" :aria-label="monitorText('accessibility.serviceOverview')">
      <section v-for="group in groups" :key="group.id" class="service-group monitor-panel" :aria-labelledby="'service-group-' + group.id">
        <h2 :id="'service-group-' + group.id" class="service-group-label">{{ group.label }}</h2>
        <article v-for="service in group.services" :key="service.id" class="service-card" :data-service="service.id">
          <button v-if="service.instances.length" type="button" class="service-row service-toggle"
            :data-status="service.status" :class="highlightClass(service.status)" :aria-pressed="store.serviceId === service.id"
            aria-controls="service-detail" @click="selectService(service.id)">
            <span class="service-identity">
              <span class="service-name">{{ service.name }}</span>
              <span class="service-status" :data-status="service.status">
                <UiIcon :name="statusIcons[service.status]" :size="15" />{{ service.statusLabel }}
              </span>
            </span>
            <span v-if="service.counts.length > 1" class="service-count mixed-count">
              <span v-for="(part, index) in service.counts" :key="part.state" class="state-count" :data-status="part.state">
                <span v-if="index" class="state-separator" aria-hidden="true"> · </span>{{ monitorText('status.instanceCount', { count: part.count, status: part.label }) }}
              </span>
            </span>
            <span v-else class="service-count" :data-status="service.status">{{ service.instances.length }}/{{ service.instances.length }}</span>
          </button>
          <div v-else class="service-row" :class="highlightClass(service.status)">
            <span class="service-name">{{ service.name }}</span>
            <span class="service-count" data-status="unknown">0/0</span>
          </div>
        </article>
      </section>
      <el-skeleton v-if="!groups.length" class="service-loading monitor-panel" :rows="3" animated />
    </section>
    <div v-else></div>

    <section id="service-detail" class="service-detail monitor-panel" :aria-label="monitorText('accessibility.serviceDetail')">
      <MonitorDetailHeader v-if="selectedService" class="service-detail-header" :title="selectedService.name"
        :range-id="store.rangeId" :failure="store.trendError && !store.error ? monitorText('messages.containerTrendFailed') : ''"
        :loading="store.loading" @update:range-id="store.selectRange" @retry="store.refresh()">
        <div v-if="showInstanceSummary" id="service-instance-counts" class="instance-summary">
          <span>{{ monitorText('status.instanceTotal', { count: selectedService.instances.length }) }}</span>
          <span v-for="part in selectedService.counts" :key="part.state" class="state-count" :data-status="part.state">
            <span class="state-separator" aria-hidden="true"> · </span>{{ monitorText('status.instanceCount', { count: part.count, status: part.label }) }}
          </span>
        </div>
        <template #actions>
          <button v-if="multipleInstances" type="button" class="instance-toggle monitor-action"
            :aria-label="instanceToggleLabel" :title="instanceToggleLabel" :aria-expanded="!showInstanceSummary" aria-controls="service-instance-list"
            :aria-describedby="showInstanceSummary ? 'service-instance-counts' : undefined" @click="instancesCollapsed = !instancesCollapsed">
            <span class="instance-toggle-label" aria-hidden="true">
              <span :class="{ 'is-hidden': showInstanceSummary }">{{ monitorText('actions.collapseInstances') }}</span>
              <span :class="{ 'is-hidden': !showInstanceSummary }">{{ monitorText('actions.expandInstances') }}</span>
            </span>
            <UiIcon name="arrow" :size="12" />
          </button>
        </template>
      </MonitorDetailHeader>
      <div ref="detailContent" class="service-detail-content monitor-panel-body">
        <template v-if="selectedService">
          <ul v-show="!showInstanceSummary" id="service-instance-list" class="service-instances" :aria-label="monitorText('accessibility.instances')">
            <li v-for="instance in selectedService.instances" :key="instance.hostId" class="instance-row"
              :class="highlightClass(instance.status)" :data-status="instance.status" :data-host-id="instance.hostId">
              <router-link class="instance-link" :to="{ name: 'host-resources', query: { hostId: instance.hostId } }"
                :aria-label="monitorText('actions.viewNamedHost', { name: instance.hostName })">
                <span class="instance-identity">
                  <span class="instance-name">{{ instance.name }}</span>
                  <span v-if="instance.ip" class="instance-ip">{{ instance.ip }}</span>
                </span>
                <span class="instance-actions">
                  <el-tag class="instance-state" :type="MONITOR_STATUS_META[instance.status].tagType" disable-transitions>{{ MONITOR_STATUS_META[instance.status].label }}</el-tag>
                  <span class="instance-action monitor-action">
                    {{ monitorText('actions.viewHost') }}
                    <UiIcon name="arrow" :size="12" />
                  </span>
                </span>
              </router-link>
            </li>
          </ul>
          <ServiceMonitorCharts :key="store.serviceId"
            :instances="selectedService.instances" :trend="store.trend" :range="range"
            :loading="store.loading && !store.trend && !store.trendError" />
        </template>
        <el-empty v-else-if="store.fetchedAt || store.error"
          :description="monitorText(store.fetchedAt ? 'messages.noServices' : 'messages.noServiceStatus')" />
      </div>
    </section>
  </section>
</template>

<style scoped>
.monitor-page { container: monitor / inline-size; }
.service-groups { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.service-group { display: grid; grid-template-rows: auto repeat(2, minmax(66px, 1fr)); gap: 8px; padding: 12px 14px; }
.service-group-label { margin: 0 0 2px; color: var(--abis-muted); font-size: 13px; font-weight: 600; }
.service-card { display: flex; min-width: 0; }
.service-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  width: 100%;
  min-width: 0;
  padding: 10px 14px;
  border: 1px solid var(--abis-border);
  border-radius: 8px;
  background: #fff;
  color: var(--el-text-color-primary);
  text-align: start;
}
.service-toggle:hover { border-color: var(--el-color-primary-light-5); }
.service-toggle[aria-pressed="true"] { box-shadow: inset 3px 0 var(--el-color-primary); border-color: var(--el-color-primary-light-5); }
.service-toggle:focus-visible { outline-offset: 2px; }
.service-identity { display: grid; gap: 4px; min-width: 0; }
.service-name { font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
.service-status { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 500; white-space: nowrap; }
.service-count { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
.mixed-count { display: flex; flex-wrap: wrap; justify-content: flex-end; row-gap: 2px; font-size: 12px; font-weight: 500; line-height: 16px; }
.state-count { white-space: nowrap; }
.service-status[data-status="normal"], .service-count[data-status="normal"], .state-count[data-status="normal"] { color: var(--el-color-success); }
.service-status[data-status="abnormal"], .service-count[data-status="abnormal"], .state-count[data-status="abnormal"] { color: var(--el-color-danger); }
.service-status[data-status="unknown"], .service-count[data-status="unknown"], .state-count[data-status="unknown"], .state-separator { color: var(--el-color-info); }
.state-separator { padding-inline: 3px; }
.service-row.is-highlighted, .instance-row.is-highlighted {
  background: #edf3ff;
  box-shadow: inset 3px 0 var(--el-color-primary);
}
.service-row.is-highlighted[data-status="normal"], .instance-row.is-highlighted[data-status="normal"] {
  background: var(--el-color-success-light-9);
  box-shadow: inset 3px 0 var(--el-color-success);
}
.service-row.is-highlighted[data-status="normal"] { border-color: var(--el-color-success-light-7); }
.service-row.is-highlighted[data-status="abnormal"], .instance-row.is-highlighted[data-status="abnormal"] {
  background: var(--el-color-danger-light-9);
  box-shadow: inset 3px 0 var(--el-color-danger);
}
.service-row.is-highlighted[data-status="abnormal"] { border-color: var(--el-color-danger-light-7); }
.service-row.is-dimmed, .instance-row.is-dimmed { background: var(--el-fill-color-light); color: var(--abis-muted); }
.service-row.is-dimmed[aria-pressed="true"] { box-shadow: inset 3px 0 var(--el-color-primary-light-5); }
.service-detail .service-detail-header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; }
.service-detail-header :deep(.detail-identity) { min-height: 32px; }
.service-detail-header :deep(.detail-actions) { display: contents; }
.service-detail-header :deep(.detail-controls) { grid-area: 1 / 2; }
.service-detail-header :deep(.monitor-feedback) { grid-column: 1 / -1; grid-row: 2; justify-self: end; }
.service-instances { display: grid; flex: none; margin: 0 0 14px; padding: 0; background: #f4f7fc; list-style: none; }
.instance-row + .instance-row { border-top: 1px solid var(--abis-table-border); }
.instance-link {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 10px;
  justify-content: space-between;
  gap: 12px;
  color: var(--el-text-color-primary);
  text-decoration: none;
}
.instance-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  row-gap: 2px;
  min-width: 0;
  color: var(--abis-muted);
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.instance-toggle { flex: none; font-weight: 600; }
.instance-toggle-label { display: grid; white-space: nowrap; }
.instance-toggle-label > span { grid-area: 1 / 1; }
.instance-toggle-label .is-hidden { visibility: hidden; }
.instance-toggle:hover { background: var(--el-color-primary-light-8); }
.instance-toggle svg { transform: rotate(90deg); }
.instance-toggle[aria-expanded="true"] svg { transform: rotate(-90deg); }
.instance-identity { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; min-width: 0; overflow-wrap: anywhere; }
.instance-name { font-size: 14px; font-weight: 600; line-height: 20px; }
.instance-ip { color: var(--abis-muted); font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }
.instance-actions { display: flex; flex: none; align-items: center; gap: 12px; }
.instance-state { min-width: 60px; }
.instance-action { gap: 6px; padding: 6px 9px; font-weight: 600; }
.instance-link:hover .instance-action, .instance-link:focus-visible .instance-action { background: var(--el-color-primary-light-8); }
.instance-link:focus-visible { outline-offset: -2px; }
.is-dimmed .instance-name { color: var(--abis-muted); }
.service-detail-content { background: #f8faff; }
.service-loading { grid-column: 1 / -1; min-height: 152px; padding: 12px; }
@media (min-width: 840px) {
  .monitor-page { grid-template-rows: auto auto minmax(0, 1fr); }
  .service-detail-content { display: flex; flex-direction: column; }
}
@container monitor (max-width: 759px) {
  .service-groups { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .service-group { grid-template-rows: auto repeat(2, minmax(56px, 1fr)); gap: 6px; padding: 10px 12px; }
  .instance-link { padding-inline: 6px; }
  .instance-link, .instance-actions { column-gap: 6px; }
  .instance-identity { column-gap: 4px; }
  .instance-state { min-width: 0; padding-inline: 6px; }
  .instance-action { gap: 4px; padding-inline: 6px; }
}
@container monitor (max-width: 330px) {
  .instance-toggle { width: 32px; padding: 0; }
  .instance-toggle-label { display: none; }
}
@container monitor (max-width: 500px) {
  .instance-toggle:lang(fr) { width: 32px; padding: 0; }
  .instance-toggle:lang(fr) .instance-toggle-label { display: none; }
}
</style>
