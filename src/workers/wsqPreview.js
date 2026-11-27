import { wsqToRAW } from '@li0ard/wsq'

const MAX_WSQ_BYTES = 16 * 1024 * 1024
const MAX_IMAGE_PIXELS = 4096 * 4096
const WSQ_START = 0xffa0
const WSQ_FRAME = 0xffa2

function validateWsqFrame(bytes) {
  const view = new DataView(bytes.buffer)
  if (bytes.length < 2 || view.getUint16(0) !== WSQ_START) throw new Error('Invalid WSQ signature')

  // Segment lengths include the length field, which follows the two-byte marker.
  for (let offset = 2; offset + 4 <= bytes.length;) {
    const marker = view.getUint16(offset)
    const length = view.getUint16(offset + 2)
    const nextOffset = offset + 2 + length
    if (length < 2 || nextOffset > bytes.length) break
    if (marker === WSQ_FRAME) {
      if (length < 17) break
      const height = view.getUint16(offset + 6)
      const width = view.getUint16(offset + 8)
      if (width && height && width * height <= MAX_IMAGE_PIXELS) return
      break
    }
    offset = nextOffset
  }
  throw new Error('Invalid WSQ frame dimensions')
}

function grayscaleBmp({ pixels, width, height }) {
  const dibHeaderSize = 40
  const paletteOffset = 14 + dibHeaderSize
  const colors = 256
  const pixelOffset = paletteOffset + colors * 4
  const stride = Math.ceil(width / 4) * 4
  const bitmap = new Uint8Array(pixelOffset + stride * height)
  const header = new DataView(bitmap.buffer)

  bitmap.set([0x42, 0x4d]) // BM
  header.setUint32(2, bitmap.length, true)
  header.setUint32(10, pixelOffset, true)
  header.setUint32(14, dibHeaderSize, true)
  header.setInt32(18, width, true)
  header.setInt32(22, height, true)
  header.setUint16(26, 1, true) // One color plane.
  header.setUint16(28, 8, true) // Eight bits per pixel, uncompressed.
  header.setUint32(34, stride * height, true)
  header.setUint32(46, colors, true)

  for (let shade = 0; shade < colors; shade += 1) {
    bitmap.fill(shade, paletteOffset + shade * 4, paletteOffset + shade * 4 + 3)
  }

  // BMP stores rows bottom-up with each row padded to four bytes.
  for (let row = 0; row < height; row += 1) {
    const source = (height - row - 1) * width
    bitmap.set(pixels.subarray(source, source + width), pixelOffset + row * stride)
  }
  return new Blob([bitmap], { type: 'image/bmp' })
}

self.onmessage = async ({ data: { id, url } }) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_WSQ_BYTES) {
      throw new Error('WSQ download failed')
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length > MAX_WSQ_BYTES) throw new Error('WSQ file is too large')
    validateWsqFrame(bytes)
    self.postMessage({ id, bmp: grayscaleBmp(wsqToRAW(bytes)) })
  } catch {
    self.postMessage({ id, bmp: null })
  }
}
