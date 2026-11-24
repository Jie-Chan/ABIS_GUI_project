import { FINGER_POSITIONS } from '@/constants/applicant'

const THUMBNAIL_MIME = { face: 'image/jpeg', finger: 'image/bmp' }
let biometricConfigRequest

export function loadBiometricConfig() {
  if (!biometricConfigRequest) {
    biometricConfigRequest = fetch(`${import.meta.env.BASE_URL}config/biometric-types.json`, { cache: 'no-cache' })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const config = await response.json()
        if (!Number.isInteger(config?.faceBioType) || !config.fingerPositions ||
          typeof config.fingerPositions !== 'object' || Array.isArray(config.fingerPositions)) {
          throw new Error('生物特征类型映射格式无效')
        }
        return config
      })
      .catch(() => {
        biometricConfigRequest = undefined
        console.warn('读取生物特征图像配置失败')
        return {}
      })
  }
  return biometricConfigRequest
}

function browserImageUrl(value) {
  const url = typeof value === 'string' ? value.trim() : ''
  if (!/^(?:https?:\/\/[^/]|\/(?!\/))/i.test(url) || /[\\\x00-\x1f\x7f]/.test(url)) return null
  try {
    const parsed = new URL(url, window.location.origin)
    return parsed.username || parsed.password ? null : url
  } catch {
    return null
  }
}

function originalImageUrl(value, minioBaseUrl) {
  const url = typeof value === 'string' ? value.trim() : ''
  if (!/^minio:/i.test(url)) return browserImageUrl(url)

  const base = browserImageUrl(minioBaseUrl)
  const reference = /^minio:\/\/([a-z0-9][a-z0-9.-]*)\/([^?#]+)(\?[^#]*)?$/i.exec(url)
  if (!base || /[?#]/.test(base) || !reference) return null
  const [, bucket, objectKey, search = ''] = reference
  // 校验解码后的路径，请求继续使用对象键的原始编码。
  try {
    const key = decodeURIComponent(objectKey)
    if (/[\\\x00-\x1f\x7f]/.test(key) || key.split('/').some(part => part === '.' || part === '..')) return null
  } catch {
    return null
  }
  return browserImageUrl(`${base.replace(/\/+$/, '')}/${bucket}/${objectKey}${search}`)
}

function numericScore(value) {
  const score = typeof value === 'string' && value.trim() ? Number(value) : value
  return Number.isFinite(score) ? score : null
}

function nfiq2Score(quality) {
  if (typeof quality === 'string') {
    const scores = quality.split('|')
    if (scores.length === 2 && scores.every(score => !score.trim() || numericScore(score) !== null)) {
      return numericScore(scores[1])
    }
    try {
      quality = JSON.parse(quality)
    } catch {
      const match = /\bNFIQ2\s*[:=]\s*([+-]?\d+(?:\.\d+)?)(?=$|[\s,;|}\]])/i.exec(quality)
      return numericScore(match?.[1])
    }
  }
  if (!quality || typeof quality !== 'object') return null
  const nfiq2 = Object.keys(quality).find(key => key.toUpperCase() === 'NFIQ2')
  return nfiq2 ? numericScore(quality[nfiq2]) : null
}

export function readThumbnail(image, feature) {
  const thumbnail = typeof image.bioImage === 'string' ? image.bioImage.trim() : ''
  if (thumbnail) {
    return { imageUrl: thumbnail.startsWith('data:image/') ? thumbnail : `data:${THUMBNAIL_MIME[feature]};base64,${thumbnail}` }
  }
  const url = image.url ?? image.imageUrl
  return { imageUrl: typeof url === 'string' && url.startsWith('data:image/') ? url : browserImageUrl(url) }
}

function readOriginal(image, feature, config, normalizedScore = null) {
  const scoreField = feature === 'face' ? 'score' : 'quality'
  const readScore = feature === 'face' ? numericScore : nfiq2Score
  const qualityScore = Object.hasOwn(image, scoreField) ? readScore(image[scoreField]) : normalizedScore
  return { imageUrl: originalImageUrl(image.url ?? image.imageUrl, config.minioBaseUrl), qualityScore }
}

function imageRecords(images, userId, feature, config, readImage) {
  if (!Array.isArray(images)) return []
  return images.filter(image => {
    if (!image || typeof image !== 'object' || Array.isArray(image)) return false
    if (feature !== 'face' || config.faceBioType == null || image.bioType == null) return true
    return String(image.bioType) === String(config.faceBioType)
  }).map(image => {
    const positionKey = image.fingerPosition ?? config.fingerPositions?.[image.bioType]
    const position = feature === 'finger' ? FINGER_POSITIONS.find(slot => slot.key === positionKey) : null
    return {
      userId,
      feature,
      fingerPosition: position?.key ?? null,
      enrolledAt: image.enrolledAt ?? image.creat_at ?? null,
      updatedAt: image.updatedAt ?? image.update_at ?? null,
      requestId: image.requestId ?? null,
      ...readImage(image, feature, config),
    }
  })
}

async function withImageRecords(applicant, readImage) {
  const { userId, face_image, fingerprint_image } = applicant
  if (!face_image?.length && !fingerprint_image?.length) return { ...applicant, records: [] }
  const config = await loadBiometricConfig()
  return {
    ...applicant,
    records: [
      ...imageRecords(face_image, userId, 'face', config, readImage),
      ...imageRecords(fingerprint_image, userId, 'finger', config, readImage),
    ],
  }
}

export function applicantListRecord(applicant) {
  if (!applicant || Array.isArray(applicant.records)) return applicant
  return withImageRecords(applicant, readThumbnail)
}

export async function applicantDetailRecord(applicant) {
  if (!Array.isArray(applicant.records)) return withImageRecords(applicant, readOriginal)
  if (!applicant.records.length) return applicant
  const config = await loadBiometricConfig()
  return {
    ...applicant,
    records: applicant.records.map(record => ({
      ...record,
      ...readOriginal(record, record.feature, config, numericScore(record.qualityScore)),
    })),
  }
}
