export type MeshKind = 'plane' | 'sphere' | 'cube' | 'cylinder'

export interface MeshData {
  /** position, normal, tangent, uv: 11 floats per vertex */
  vertices: Float32Array
  indices: Uint32Array
}

type Vec = [number, number, number]
function grid(nu: number, nv: number, f: (u: number, v: number) => { p: Vec; n: Vec; t: Vec; uv?: [number, number] }): MeshData {
  const vertices = new Float32Array((nu + 1) * (nv + 1) * 11), indices = new Uint32Array(nu * nv * 6)
  let k = 0
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, r = f(u, v)
      vertices.set([...r.p, ...r.n, ...r.t, ...(r.uv ?? [u, v])], k)
      k += 11
    }
  k = 0
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1
      indices.set([a, a + 1, b, b, a + 1, b + 1], k)
      k += 6
    }
  return { vertices, indices }
}
function merge(parts: MeshData[]): MeshData {
  const vertices = new Float32Array(parts.reduce((s, p) => s + p.vertices.length, 0)), indices = new Uint32Array(parts.reduce((s, p) => s + p.indices.length, 0))
  let v = 0, i = 0
  for (const p of parts) {
    vertices.set(p.vertices, v)
    indices.set(p.indices.map((x) => x + v / 11), i)
    v += p.vertices.length
    i += p.indices.length
  }
  return { vertices, indices }
}

export function buildMesh(kind: MeshKind): MeshData {
  if (kind === 'plane') return grid(320, 320, (u, v) => ({ p: [u * 2.4 - 1.2, v * 2.4 - 1.2, 0], n: [0, 0, 1], t: [1, 0, 0] }))
  if (kind === 'sphere')
    return grid(512, 256, (u, v) => {
      const a = u * Math.PI * 2, b = (v - 0.5) * Math.PI, c = Math.cos(b), n: Vec = [Math.sin(a) * c, Math.sin(b), Math.cos(a) * c]
      return { p: n, n, t: [Math.cos(a), 0, -Math.sin(a)], uv: [u * 2, v] }
    })
  if (kind === 'cylinder') {
    const R = 0.72, H = 0.95
    const cap = (s: number) => grid(128, 24, (u, v) => {
      const a = u * Math.PI * 2, r = s > 0 ? 1 - v : v, x = Math.sin(a) * r, z = Math.cos(a) * r
      return { p: [x * R, s * H, z * R], n: [0, s, 0], t: [1, 0, 0], uv: [x * 0.5 + 0.5, 0.5 - s * z * 0.5] }
    })
    return merge([grid(512, 200, (u, v) => {
      const a = u * Math.PI * 2, n: Vec = [Math.sin(a), 0, Math.cos(a)]
      return { p: [n[0] * R, (v * 2 - 1) * H, n[2] * R], n, t: [Math.cos(a), 0, -Math.sin(a)], uv: [u * 2, v] }
    }), cap(1), cap(-1)])
  }
  const S = 0.8
  const faces: [Vec, Vec, Vec][] = [
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ]
  return merge(faces.map(([n, t, b]) => grid(160, 160, (u, v) => {
    const x = (u * 2 - 1) * S, y = (v * 2 - 1) * S
    return { p: [0, 1, 2].map((i) => n[i] * S + t[i] * x + b[i] * y) as Vec, n, t }
  })))
}
