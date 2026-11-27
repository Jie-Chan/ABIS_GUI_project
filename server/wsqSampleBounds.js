// Tiny WSQ thumbnails can address samples outside the reconstruction buffer.
// Zero-extend those reads so undefined samples do not turn valid pixels into NaN.
export function wsqSampleBoundsFix() {
  return {
    name: 'abis:wsq-sample-bounds',
    transform: {
      filter: { id: /\/@li0ard\/wsq\/dist\/index\.js$/ },
      handler(code) {
        const sampleReads = /olddata\[(?:lpx|hpx)\]/g
        if (code.match(sampleReads)?.length !== 6) {
          this.error('WSQ 解码器的采样代码已变化，请核对缩略图边界修复')
        }
        return code.replace(sampleReads, '($& ?? 0)')
      },
    },
  }
}
