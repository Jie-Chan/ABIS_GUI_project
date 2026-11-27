import { t } from './index.js'
import { modalityLabel } from './logs.js'

export function applicantText(key, variables, fallback) {
  return t(`applicants.${key}`, variables, fallback)
}

export function enrollmentImageDescription(userId, feature, finger) {
  const modality = modalityLabel(feature)
  return applicantText('image.subject', {
    id: userId || '—',
    modality: finger ? applicantText('image.withFinger', { modality, finger }) : modality,
  })
}
