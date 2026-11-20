export async function readDisplayConfig(fileName) {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}config/${fileName}`, {
      cache: 'no-cache',
      signal: AbortSignal.timeout(5000),
    })
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

function previewPixels(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

export function normalizeImagePreview(value, fallback) {
  return {
    width: previewPixels(value?.width, fallback.width),
    maxImageHeight: previewPixels(value?.maxImageHeight, fallback.maxImageHeight),
  }
}
