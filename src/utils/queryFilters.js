import { t } from '@/locales'

export function describeQueryFilters({ startTime, endTime }, fields) {
  const conditions = [...fields, [t('common.dateRange.startTime'), startTime], [t('common.dateRange.endTime'), endTime]]
    .filter(([, value]) => value)
    .map(([label, value]) => t('common.queryResults.condition', { label, value }))
  return conditions.join(' · ') || t('common.queryResults.unfiltered')
}
