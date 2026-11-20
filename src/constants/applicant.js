import { t } from '@/locales'

export const FINGER_HANDS = ['left', 'right']

export const FINGER_POSITIONS = [
  { key: 'left_thumb', hand: 'left' },
  { key: 'left_index', hand: 'left' },
  { key: 'left_middle', hand: 'left' },
  { key: 'left_ring', hand: 'left' },
  { key: 'left_little', hand: 'left' },
  { key: 'right_thumb', hand: 'right' },
  { key: 'right_index', hand: 'right' },
  { key: 'right_middle', hand: 'right' },
  { key: 'right_ring', hand: 'right' },
  { key: 'right_little', hand: 'right' },
]

export function fingerLabel(key, form = 'label') {
  if (!FINGER_POSITIONS.some(position => position.key === key)) return t('applicants.unknownFinger')
  return t(`applicants.fingerPositions.${key}.${form}`)
}
