import { DEFAULT_PAGE_SIZE, normalizePageSize } from '@/constants/pagination'
import { DEFAULT_DATE_TIME_FORMAT } from '@/utils/datetime'

export const DEFAULT_APPLICANT_DISPLAY = {
  dateTimeFormat: DEFAULT_DATE_TIME_FORMAT,
  imagePreview: { width: 780, maxImageHeight: 480 },
  defaultPageSize: DEFAULT_PAGE_SIZE,
  defaultSort: { sortBy: 'enrolledAt', sortOrder: 'descending' },
}

function previewPixels(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function displaySort(sort) {
  if (sort === null) return { sortBy: '', sortOrder: '' }
  if (['enrolledAt', 'updatedAt'].includes(sort?.sortBy) && ['ascending', 'descending'].includes(sort.sortOrder)) {
    return { sortBy: sort.sortBy, sortOrder: sort.sortOrder }
  }
  return DEFAULT_APPLICANT_DISPLAY.defaultSort
}

export async function loadApplicantDisplayConfig() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}config/applicant-display.json`, {
      cache: 'no-cache',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return DEFAULT_APPLICANT_DISPLAY
    const config = await response.json()
    const preview = config?.imagePreview
    return {
      dateTimeFormat: typeof config?.dateTimeFormat === 'string' ? config.dateTimeFormat : DEFAULT_DATE_TIME_FORMAT,
      imagePreview: {
        width: previewPixels(preview?.width, DEFAULT_APPLICANT_DISPLAY.imagePreview.width),
        maxImageHeight: previewPixels(preview?.maxImageHeight, DEFAULT_APPLICANT_DISPLAY.imagePreview.maxImageHeight),
      },
      defaultPageSize: normalizePageSize(config?.defaultPageSize),
      defaultSort: displaySort(config?.defaultSort),
    }
  } catch {
    return DEFAULT_APPLICANT_DISPLAY
  }
}
