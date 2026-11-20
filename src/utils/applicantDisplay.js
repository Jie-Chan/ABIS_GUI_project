import { DEFAULT_PAGE_SIZE, normalizePageSize } from '@/constants/pagination'
import { DEFAULT_DATE_TIME_FORMAT } from '@/utils/datetime'
import { normalizeImagePreview, readDisplayConfig } from '@/utils/displayConfig'

export const DEFAULT_APPLICANT_DISPLAY = {
  dateTimeFormat: DEFAULT_DATE_TIME_FORMAT,
  imagePreview: { width: 780, maxImageHeight: 480 },
  defaultPageSize: DEFAULT_PAGE_SIZE,
  defaultSort: { sortBy: 'enrolledAt', sortOrder: 'descending' },
}

function displaySort(sort) {
  if (sort === null) return { sortBy: '', sortOrder: '' }
  if (['enrolledAt', 'updatedAt'].includes(sort?.sortBy) && ['ascending', 'descending'].includes(sort.sortOrder)) {
    return { sortBy: sort.sortBy, sortOrder: sort.sortOrder }
  }
  return DEFAULT_APPLICANT_DISPLAY.defaultSort
}

export async function loadApplicantDisplayConfig() {
  const config = await readDisplayConfig('applicant-display.json')
  if (!config) return DEFAULT_APPLICANT_DISPLAY
  return {
    dateTimeFormat: typeof config.dateTimeFormat === 'string' ? config.dateTimeFormat : DEFAULT_DATE_TIME_FORMAT,
    imagePreview: normalizeImagePreview(config.imagePreview, DEFAULT_APPLICANT_DISPLAY.imagePreview),
    defaultPageSize: normalizePageSize(config.defaultPageSize),
    defaultSort: displaySort(config.defaultSort),
  }
}
