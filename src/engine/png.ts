import { zlibSync } from 'fflate'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function crc(d: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < d.length; i++) c = TABLE[(c ^ d[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export type PngMode = 'gray' | 'rgb' | 'rgba'
const CHANNELS = { gray: 1, rgb: 3, rgba: 4 }

/**
 * Encodes RGBA pixels (floats 0 to 1, or bytes, bottom row first) as PNG. Written by hand because a canvas can only save
 * 8 bits per channel, and loses colour wherever alpha is zero.
 */
export function encodePng(data: Float32Array | Uint8Array, w: number, h: number, mode: PngMode, bits: 8 | 16): Uint8Array {
  const ch = CHANNELS[mode], bpp = ch * (bits / 8), stride = w * bpp, raw = new Uint8Array((stride + 1) * h), max = bits === 8 ? 255 : 65535, unit = data instanceof Uint8Array ? 1 / 255 : 1
  for (let y = 0; y < h; y++) {
    let o = y * (stride + 1) + 1, i = (h - 1 - y) * w * 4
    for (let x = 0; x < w; x++, i += 4)
      for (let c = 0; c < ch; c++) {
        const f = data[i + c] * unit, v = Math.round((f > 1 ? 1 : f > 0 ? f : 0) * max)
        if (bits === 16) raw[o++] = v >> 8
        raw[o++] = v & 255
      }
  }
  // "Up" filtering, applied from the last row so each row still sees the original above it.
  for (let y = h - 1; y > 0; y--) {
    const a = y * (stride + 1), b = a - stride - 1
    raw[a] = 2
    for (let x = 1; x <= stride; x++) raw[a + x] -= raw[b + x]
  }
  const head = new Uint8Array(13), hv = new DataView(head.buffer)
  hv.setUint32(0, w)
  hv.setUint32(4, h)
  head.set([bits, { gray: 0, rgb: 2, rgba: 6 }[mode], 0, 0, 0], 8)
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(body.length + 12), v = new DataView(out.buffer)
    v.setUint32(0, body.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(body, 8)
    v.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)))
    return out
  }
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
