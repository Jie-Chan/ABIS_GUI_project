<script setup>
import { computed, shallowRef, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { consoleDisplayConfig } from '@/utils/consoleDisplay'

const props = defineProps({ image: { type: Object, default: null } })
const auth = useAuthStore()
const { enabled } = consoleDisplayConfig.watermark
const watermarkText = computed(() => enabled ? auth.account?.username : undefined)
const font = { color: 'rgba(110, 110, 110, 0.18)', fontSize: 14, fontFamily: 'system-ui, sans-serif' }
const gap = [130, 96]
const rotation = -20
const lineHeight = 18
const imageBounds = shallowRef(null)

watch(() => watermarkText.value ? props.image : null, (image, _, onCleanup) => {
  if (!image) {
    imageBounds.value = null
    return
  }

  function updateBounds() {
    const { clientWidth, clientHeight, naturalWidth, naturalHeight, offsetLeft, offsetTop } = image
    if (!naturalWidth || !naturalHeight || !clientWidth || !clientHeight) {
      imageBounds.value = null
      return
    }
    // The preview uses centered object-fit: contain. Measure the visible image inside its frame.
    const scale = Math.min(clientWidth / naturalWidth, clientHeight / naturalHeight)
    const width = naturalWidth * scale
    const height = naturalHeight * scale
    imageBounds.value = {
      width, height,
      left: offsetLeft + (clientWidth - width) / 2,
      top: offsetTop + (clientHeight - height) / 2,
    }
  }

  const observer = new ResizeObserver(updateBounds)
  observer.observe(image)
  observer.observe(image.parentElement)
  image.addEventListener('load', updateBounds)
  image.addEventListener('error', updateBounds)
  updateBounds()
  onCleanup(() => {
    observer.disconnect()
    image.removeEventListener('load', updateBounds)
    image.removeEventListener('error', updateBounds)
  })
}, { immediate: true, flush: 'post' })

const labelBounds = computed(() => {
  const context = document.createElement('canvas').getContext('2d')
  if (context) context.font = `${font.fontSize}px ${font.fontFamily}`
  const width = (context?.measureText(watermarkText.value).width ?? watermarkText.value.length * font.fontSize) + 2
  const radians = Math.abs(rotation) * Math.PI / 180
  return {
    width: width * Math.cos(radians) + lineHeight * Math.sin(radians),
    height: width * Math.sin(radians) + lineHeight * Math.cos(radians),
  }
})

const previewStyle = computed(() => {
  const { width, height, left, top } = imageBounds.value
  const padding = Math.min(6, width / 10, height / 10)
  const label = labelBounds.value
  const scale = Math.min(1, (width - 2 * padding) / label.width, (height - 2 * padding) / label.height)
  return {
    left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    '--watermark-label-center': `${height - padding - label.height * scale / 2}px`,
    '--watermark-label-transform': `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`,
    '--watermark-label-font': `${font.fontSize}px/${lineHeight}px ${font.fontFamily}`,
    '--watermark-label-color': font.color,
  }
})
</script>

<template>
  <Teleport v-if="!image" to="body">
    <div v-if="watermarkText" class="account-watermark" aria-hidden="true">
      <el-watermark :content="watermarkText" :font="font" :gap="gap" :rotate="rotation" />
    </div>
  </Teleport>
  <span v-else-if="watermarkText && imageBounds" class="preview-account-watermark" :style="previewStyle" aria-hidden="true">
    <span class="preview-account-watermark-label">{{ watermarkText }}</span>
  </span>
</template>

<style scoped>
.account-watermark, .preview-account-watermark { pointer-events: none; }
.account-watermark { position: fixed; inset: 0; z-index: 2147483647; display: grid; }
.preview-account-watermark { position: absolute; z-index: 1; overflow: hidden; user-select: none; }
.preview-account-watermark-label {
  position: absolute;
  top: var(--watermark-label-center);
  left: 50%;
  font: var(--watermark-label-font);
  color: var(--watermark-label-color);
  text-shadow: 0 0 1px rgb(255 255 255 / 40%);
  white-space: pre;
  transform: var(--watermark-label-transform);
}
</style>
