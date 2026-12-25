import { NODE_MAP, defaults } from '../nodes'
import type { ParamDef, Params } from '../nodes/types'

export const EASINGS = ['Linear', 'Ease in', 'Ease out', 'Ease in and out', 'There and back', 'Wave'] as const
/** Animates a numeric parameter from its set value to `to` across the timeline. */
export interface Anim {
  to: number
  ease: number
}
export interface DocNode {
  id: string
  type: string
  x: number
  y: number
  params: Params
  anims?: Record<string, Anim>
}
export interface DocEdge {
  from: string
  out: string
  to: string
  in: string
}
export interface DocFrame {
  id: string
  title: string
  x: number
  y: number
  w: number
  h: number
}
export interface Settings {
  width: number
  height: number
  frames: number
  fps: number
  loop: boolean
}
export interface Doc {
  app: 'protex'
  version: 1
  name: string
  settings: Settings
  nodes: DocNode[]
  edges: DocEdge[]
  frames?: DocFrame[]
}
export const DEFAULT_SETTINGS: Settings = { width: 1024, height: 1024, frames: 32, fps: 24, loop: true }

export function ease(kind: number, t: number) {
  switch (kind) {
    case 1: return t * t
    case 2: return 1 - (1 - t) * (1 - t)
    case 3: return t * t * (3 - 2 * t)
    case 4: return 1 - Math.abs(2 * t - 1)
    case 5: return 0.5 - 0.5 * Math.cos(2 * Math.PI * t)
    default: return t
  }
}

/** Looping timelines stop one frame short of 1, because 1 looks the same as 0. */
export function frameTime(frame: number, s: Settings) {
  return s.loop ? frame / s.frames : s.frames > 1 ? frame / (s.frames - 1) : 0
}

export function resolveParams(node: Pick<DocNode, 'type' | 'params' | 'anims'>, time: number): Params {
  const anims = node.anims
  if (!anims || !Object.keys(anims).length) return node.params
  const out = { ...node.params }
  for (const def of NODE_MAP.get(node.type)!.params) {
    const a = anims[def.id]
    if (!a || (def.kind !== 'float' && def.kind !== 'int')) continue
    const from = node.params[def.id] as number
    const v = from + (a.to - from) * ease(a.ease, time)
    out[def.id] = def.kind === 'int' ? Math.round(v) : v
  }
  return out
}

/** Upstream-first order. When `roots` is given, only what those nodes depend on is included. */
export function evaluationOrder(ids: string[], edges: DocEdge[], roots?: string[]): string[] {
  const incoming = new Map<string, string[]>()
  for (const e of edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e.from])
  const known = new Set(ids), done = new Set<string>(), order: string[] = []
  const visit = (id: string) => {
    if (done.has(id) || !known.has(id)) return
    done.add(id)
    incoming.get(id)?.forEach(visit)
    order.push(id)
  }
  ;(roots ?? ids).forEach(visit)
  return order
}

export function wouldCycle(edges: DocEdge[], from: string, to: string): boolean {
  const seen = new Set<string>(), stack = [to]
  while (stack.length) {
    const n = stack.pop()!
    if (n === from) return true
    if (seen.has(n)) continue
    seen.add(n)
    for (const e of edges) if (e.from === n) stack.push(e.to)
  }
  return false
}

/** Sorts nodes into columns by how far they are from the end of the graph. */
export function layout(nodes: { id: string; x: number; y: number }[], edges: DocEdge[]): Map<string, { x: number; y: number }> {
  const next = new Map<string, string[]>(), depth = new Map<string, number>()
  for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to])
  const of = (id: string): number => {
    if (!depth.has(id)) depth.set(id, Math.max(-1, ...(next.get(id) ?? []).map(of)) + 1)
    return depth.get(id)!
  }
  const cols = new Map<number, typeof nodes>()
  for (const n of nodes) cols.set(of(n.id), [...(cols.get(of(n.id)) ?? []), n])
  const pos = new Map<string, { x: number; y: number }>()
  for (const [d, list] of [...cols].sort((a, b) => a[0] - b[0])) {
    // Line each node up with what it feeds, or with where it already was.
    const want = (n: { id: string; y: number }) => {
      const t = (next.get(n.id) ?? []).map((id) => pos.get(id)?.y ?? 0)
      return t.length ? t.reduce((a, b) => a + b, 0) / t.length : n.y
    }
    const sorted = list.map((n) => [want(n), n] as const).sort((a, b) => a[0] - b[0] || a[1].y - b[1].y)
    const mid = sorted.reduce((s, [y]) => s + y, 0) / sorted.length
    sorted.forEach(([, n], i) => pos.set(n.id, { x: 0 - d * 190, y: Math.round(mid + (i - (sorted.length - 1) / 2) * 165) }))
  }
  return pos
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x))

function validParam(def: ParamDef, v: unknown) {
  switch (def.kind) {
    case 'float': case 'int': case 'seed': return typeof v === 'number' && Number.isFinite(v)
    case 'enum': return Number.isInteger(v) && (v as number) >= 0 && (v as number) < def.options.length
    case 'bool': return typeof v === 'boolean'
    case 'color': return nums(v, 3)
    case 'curve': return Array.isArray(v) && v.length >= 2 && v.every((p) => nums(p, 2))
    case 'gradient': return Array.isArray(v) && v.length >= 1 && v.every((s) => s && typeof s.t === 'number' && nums(s.c, 4))
    // Only embedded pictures are accepted, so opening someone's graph never calls out to the network.
    case 'image': return typeof v === 'string' && (v === '' || v.startsWith('data:image/'))
    default: return typeof v === 'string'
  }
}

/** Slope blur used to pull the other way on another scale, as `intensity`. Keeps the reach and direction of older graphs. */
function upgrade(n: DocNode): DocNode {
  if (n.type !== 'slopeblur' || typeof n.params?.intensity !== 'number') return n
  const k = -1.536, { intensity, ...params } = n.params, { intensity: a, ...anims } = n.anims ?? {}
  if (typeof params.samples === 'number') params.samples = Math.min(32, params.samples)
  return { ...n, params: { ...params, strength: intensity * k }, anims: a ? { ...anims, strength: { ...a, to: a.to * k } } : anims }
}

/** Reads a saved graph. Unknown nodes, bad values and dangling links are dropped, not trusted. */
export function parseDoc(input: unknown): Doc {
  const d = input as Partial<Doc> | null
  if (!d || typeof d !== 'object' || d.app !== 'protex' || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error('This is not a ProTex graph file.')
  const s: Partial<Settings> = d.settings ?? {}
  const ids = new Set<string>()
  const nodes: DocNode[] = []
  for (const old of d.nodes) {
    const n = old && upgrade(old), def = n && NODE_MAP.get(n.type)
    if (!def || typeof n.id !== 'string' || ids.has(n.id)) continue
    ids.add(n.id)
    const params = defaults(n.type), anims: Record<string, Anim> = {}
    for (const p of def.params) {
      const v = n.params?.[p.id]
      if (validParam(p, v)) params[p.id] = v as Params[string]
      const a = n.anims?.[p.id]
      if (a && Number.isFinite(a.to)) anims[p.id] = { to: a.to, ease: num(a.ease, 0, EASINGS.length - 1, 0) }
    }
    nodes.push({ id: n.id, type: n.type, x: num(n.x, -1e6, 1e6, 0), y: num(n.y, -1e6, 1e6, 0), params, anims })
  }
  const byId = new Map(nodes.map((n) => [n.id, NODE_MAP.get(n.type)!]))
  const edges: DocEdge[] = []
  for (const e of d.edges) {
    if (!byId.get(e?.from)?.outputs.some((o) => o.id === e.out) || !byId.get(e?.to)?.inputs.some((i) => i.id === e.in)) continue
    if (edges.some((x) => x.to === e.to && x.in === e.in) || wouldCycle(edges, e.from, e.to)) continue
    edges.push({ from: e.from, out: e.out, to: e.to, in: e.in })
  }
  const frames = (Array.isArray(d.frames) ? d.frames : []).filter((f) => f && typeof f.id === 'string' && !ids.has(f.id)).map((f) => ({ id: f.id, title: String(f.title ?? ''), x: num(f.x, -1e6, 1e6, 0), y: num(f.y, -1e6, 1e6, 0), w: num(f.w, 80, 1e5, 400), h: num(f.h, 60, 1e5, 300) }))
  return {
    app: 'protex', version: 1, name: String(d.name ?? 'Untitled').slice(0, 120), nodes, edges, frames,
    settings: { width: Math.round(num(s.width, 16, 8192, 1024)), height: Math.round(num(s.height, 16, 8192, 1024)), frames: Math.round(num(s.frames, 1, 1024, 32)), fps: num(s.fps, 1, 120, 24), loop: s.loop !== false },
  }
}
