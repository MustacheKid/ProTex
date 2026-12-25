import type { CurvePoint, GradientStop } from '../nodes/types'

/** Monotone cubic through the points, so a curve never overshoots between them. */
export function sampleCurve(points: CurvePoint[], n = 256): Float32Array {
  const p = [...points].sort((a, b) => a[0] - b[0])
  const out = new Float32Array(n)
  const d: number[] = [], m: number[] = []
  for (let i = 0; i < p.length - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]))
  for (let i = 0; i < p.length; i++) {
    const a = d[i - 1] ?? d[0] ?? 0, b = d[i] ?? d[d.length - 1] ?? 0
    m.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b))
  }
  for (let k = 0, i = 0; k < n; k++) {
    const x = k / (n - 1)
    while (i < p.length - 2 && x > p[i + 1][0]) i++
    const a = p[i], b = p[i + 1]
    if (!b || x <= a[0]) out[k] = a[1]
    else if (x >= b[0]) out[k] = b[1]
    else {
      const h = b[0] - a[0], t = (x - a[0]) / h, t2 = t * t, t3 = t2 * t
      out[k] = (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * h * m[i + 1]
    }
  }
  return out
}

export function sampleGradient(stops: GradientStop[], n = 256): Float32Array {
  const s = [...stops].sort((a, b) => a.t - b.t)
  const out = new Float32Array(n * 4)
  for (let k = 0, i = 0; k < n; k++) {
    const x = k / (n - 1)
    while (i < s.length - 1 && x > s[i + 1].t) i++
    const a = s[i], b = s[i + 1] ?? a
    const t = x <= a.t ? 0 : Math.min(1, (x - a.t) / Math.max(1e-6, b.t - a.t))
    for (let c = 0; c < 4; c++) out[k * 4 + c] = a.c[c] + (b.c[c] - a.c[c]) * t
  }
  return out
}
