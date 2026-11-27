import { normalizePageSize } from '@/constants/pagination'
import { TIME_RANGE_SHORTCUTS } from '@/constants/timeRanges'
import { DEFAULT_DATE_TIME_FORMAT } from '@/utils/datetime'
import { normalizeImagePreview, readDisplayConfig } from '@/utils/displayConfig'

function listConfig(config, sortBy) {
  const defaultPageSize = normalizePageSize(config?.defaultPageSize)
  if (!sortBy) return { defaultPageSize }
  const sort = config?.defaultSort
  const sortOrder = sort?.sortBy === sortBy && sort.sortOrder === 'ascending' ? 'ascending' : 'descending'
  return { defaultPageSize, defaultSort: { sortBy, sortOrder } }
}

function configuredShortcuts(ids) {
  if (!Array.isArray(ids)) return TIME_RANGE_SHORTCUTS
  const shortcuts = [...new Set(ids)].map(id => TIME_RANGE_SHORTCUTS.find(item => item.id === id)).filter(Boolean)
  return ids.length && !shortcuts.length ? TIME_RANGE_SHORTCUTS : shortcuts
}

function normalizeConsoleDisplay(config) {
  const audits = config?.lists?.audits
  return {
    locale: config?.locale,
    lists: {
      logs: listConfig(config?.lists?.logs, 'receivedAt'),
      audits: {
        ...listConfig(audits, 'operatedAt'),
        dateTimeFormat: typeof audits?.dateTimeFormat === 'string' ? audits.dateTimeFormat : DEFAULT_DATE_TIME_FORMAT,
      },
      accounts: listConfig(config?.lists?.accounts),
    },
    logImagePreview: normalizeImagePreview(config?.logImagePreview, { width: 900, maxImageHeight: 640 }),
    watermark: { enabled: config?.watermark?.enabled !== false },
    timeRangeShortcuts: configuredShortcuts(config?.timeRangeShortcuts),
  }
}

export let consoleDisplayConfig = normalizeConsoleDisplay()

export async function loadConsoleDisplayConfig() {
  consoleDisplayConfig = normalizeConsoleDisplay(await readDisplayConfig('console-display.json'))
}
