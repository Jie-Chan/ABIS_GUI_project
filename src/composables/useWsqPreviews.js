import { shallowReactive, watch } from 'vue'

function isWsqSource(url) {
  if (typeof url !== 'string') return false
  if (!url.startsWith('data:')) return /\.wsq$/i.test(url.split(/[?#]/, 1)[0])

  const separator = url.indexOf(',')
  if (separator < 0 || !/;base64$/i.test(url.slice(0, separator))) return false
  const prefix = url.slice(separator + 1, separator + 17).replace(/\s/g, '')
  // The WSQ marker FF A0 encodes as /6 followed by A through D.
  return /^\/6[A-D]/.test(prefix)
}

export function useWsqPreviews(getSources) {
  const previews = shallowReactive(new Map())

  watch(getSources, (sources, _, onCleanup) => {
    const urls = [...new Set(sources.filter(isWsqSource))]
    if (!urls.length) return

    const pending = new Map(urls.map((url, id) => [id, url]))
    for (const url of urls) previews.set(url, undefined)
    let worker
    onCleanup(() => {
      worker?.terminate()
      pending.clear()
      for (const preview of previews.values()) {
        if (preview) URL.revokeObjectURL(preview)
      }
      previews.clear()
    })

    function failPending() {
      worker?.terminate()
      for (const url of pending.values()) previews.set(url, null)
      pending.clear()
    }

    try {
      worker = new Worker(new URL('../workers/wsqPreview.js', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data: { id, bmp } }) => {
        const url = pending.get(id)
        if (!url) return
        pending.delete(id)
        previews.set(url, bmp ? URL.createObjectURL(bmp) : null)
        if (!pending.size) worker.terminate()
      }
      worker.onerror = failPending
      worker.onmessageerror = failPending
      for (const [id, url] of pending) worker.postMessage({ id, url })
    } catch {
      failPending()
    }
  }, { immediate: true })

  return function previewRecord(record) {
    const sourceUrl = record?.imageUrl
    if (!previews.has(sourceUrl)) return { record }
    const previewUrl = previews.get(sourceUrl)
    return { record: { ...record, imageUrl: previewUrl ?? null }, loading: previewUrl === undefined }
  }
}
