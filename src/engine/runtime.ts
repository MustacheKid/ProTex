import { frameTime, type DocEdge, type DocNode } from '../graph/doc'
import { docEdges, docNodes, isTex, state, useStore, type AppNode } from '../graph/store'
import { defaults, NODE_MAP } from '../nodes'
import { USAGE_KEYS, type Usage } from '../nodes/filters'
import type { Surface } from '../nodes/types'
import { Evaluator } from './evaluator'
import { GL } from './gl'
import { Viewer } from './viewer'

export const THUMB = 224
const thumbs = new Map<string, CanvasRenderingContext2D>()
const stale = new Set<string>()
let viewport: CanvasRenderingContext2D | null = null
let g: GL, evaluator: Evaluator, viewer: Viewer
let queued = false, dirty = true, lastFrameAt = 0, busy = false

export const gpu = () => g
/** Pauses the live view while an export uses the GPU. */
export const setBusy = (b: boolean) => {
  busy = b
  if (!b) invalidate()
}

export function start() {
  g = new GL()
  evaluator = new Evaluator(g)
  viewer = new Viewer(g)
  evaluator.onImageReady = invalidate
  useStore.subscribe((s, p) => {
    if (s.settings.width !== p.settings.width || s.settings.height !== p.settings.height) g.drainPool()
    if (s.nodes !== p.nodes || s.edges !== p.edges || s.settings !== p.settings || s.frame !== p.frame || s.playing !== p.playing || s.view2d !== p.view2d || s.view3d !== p.view3d || s.tab !== p.tab || s.pinned !== p.pinned || s.previewOut !== p.previewOut) invalidate()
  })
  // Fonts arrive after first paint, and Text nodes need them.
  document.fonts?.ready.then(invalidate)
  invalidate()
}

export function invalidate() {
  dirty = true
  if (!queued && g) {
    queued = true
    requestAnimationFrame(tick)
  }
}

export function registerThumb(id: string, canvas: HTMLCanvasElement | null) {
  if (canvas) {
    thumbs.set(id, canvas.getContext('2d', { alpha: false })!)
    stale.add(id)
    invalidate()
  } else thumbs.delete(id)
}
export function registerViewport(canvas: HTMLCanvasElement | null) {
  viewport = canvas?.getContext('2d', { alpha: false }) ?? null
  invalidate()
}

export function viewedNode(nodes: AppNode[], pinned: string | null): string | null {
  const tex = nodes.filter(isTex)
  return (tex.find((n) => n.id === pinned) ?? tex.find((n) => n.selected) ?? tex.find((n) => n.data.type === 'output') ?? tex[tex.length - 1])?.id ?? null
}
export const viewedSurface = (): Surface | null => {
  const s = state(), id = viewedNode(s.nodes, s.pinned), out = id ? evaluator?.get(id)?.out : null
  return out ? (out[s.previewOut] ?? out[0]) : null
}

export function collectMaps(nodes: Map<string, DocNode>, ev: Evaluator) {
  const maps: Partial<Record<Usage, Surface>> = {}
  for (const n of nodes.values()) {
    if (n.type !== 'output') continue
    const key = USAGE_KEYS[n.params.usage as number], s = ev.get(n.id)?.out[0]
    if (s && !maps[key]) maps[key] = s
  }
  return maps
}

/** Whether a node hands on a DirectX normal map, which the 3D view has to flip. */
function isDirectX(id: string, nodes: Map<string, DocNode>, edges: DocEdge[]): boolean {
  const n = nodes.get(id)
  if (n?.type !== 'basematerial') return n?.type === 'normal' && n.params.format === 1
  const from = edges.find((e) => e.to === id && e.in === 'normal')
  return !!from && isDirectX(from.from, nodes, edges)
}

function tick(now: number) {
  queued = false
  if (busy) return
  const s = state()
  if (s.playing && s.settings.frames > 1) {
    if (now - lastFrameAt >= 1000 / s.settings.fps - 2) {
      lastFrameAt = now
      useStore.setState({ frame: (s.frame + 1) % s.settings.frames })
    }
    queued = true
    requestAnimationFrame(tick)
  }
  if (!dirty) return
  dirty = false
  paint()
}

function paint() {
  const s = state(), nodes = docNodes(s.nodes), edges = docEdges(s.edges), viewed = viewedNode(s.nodes, s.pinned)
  // While playing, only refresh what is on screen in the viewport and the maps behind it.
  const outputs = [...nodes.values()].filter((n) => n.type === 'output').map((n) => n.id)
  const roots = s.playing ? (s.tab === '2d' && viewed ? [viewed] : outputs) : undefined
  for (const id of evaluator.run(nodes, edges, s.settings.width, s.settings.height, frameTime(s.frame, s.settings), roots)) stale.add(id)
  const errors: Record<string, string> = {}
  for (const id of nodes.keys()) {
    const e = evaluator.get(id)?.error
    if (e) errors[id] = e
  }
  if (JSON.stringify(errors) !== JSON.stringify(s.errors)) useStore.setState({ errors })
  for (const id of stale) {
    const ctx = thumbs.get(id), e = evaluator.get(id)
    if (ctx && e) viewer.thumb(e.out[0], ctx)
  }
  stale.clear()
  if (!viewport || !viewport.canvas.width) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  if (s.tab === '3d') {
    const maps = collectMaps(nodes, evaluator)
    const flip = edges.some((e) => nodes.get(e.to)?.type === 'output' && nodes.get(e.to)!.params.usage === 1 && isDirectX(e.from, nodes, edges))
    viewer.view3D(maps, viewport, s.view3d, flip)
  } else {
    const surf = viewedSurface()
    if (surf) viewer.view2D(surf, viewport, s.view2d, dpr)
    else {
      viewport.fillStyle = '#1b1b1b'
      viewport.fillRect(0, 0, viewport.canvas.width, viewport.canvas.height)
    }
  }
}

/** The value under the pointer in the flat view, or null outside the image. */
export function pick(px: number, py: number): { x: number; y: number; v: number[]; gray: boolean } | null {
  const s = viewedSurface(), st = state()
  if (!s || !viewport || busy) return null
  const dpr = Math.min(2, window.devicePixelRatio || 1), { width, height } = viewport.canvas
  const r = viewer.rect(s, width, height, st.view2d, dpr)
  let u = (px * dpr - r[0]) / r[2], v = (height - py * dpr - r[1]) / r[3]
  if (st.view2d.tile) {
    u -= Math.floor(u)
    v -= Math.floor(v)
  }
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return null
  const x = Math.floor(u * s.w), y = Math.floor(v * s.h), out = new Float32Array(4), { gl } = g
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo)
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, out)
  return { x, y: s.h - 1 - y, v: [...out], gray: s.format === 'gray' }
}

/** Test hook: renders one node type with default settings and returns its first error. */
export function probe(type: string): { error?: string; glError: number; range: [number, number] } {
  const ev = new Evaluator(g), def = NODE_MAP.get(type)!
  const mk = (id: string, t: string): DocNode => ({ id, type: t, x: 0, y: 0, params: Object.fromEntries(NODE_MAP.get(t)!.params.map((p) => [p.id, p.default])) as DocNode['params'] })
  const nodes = new Map([['n', mk('n', type)], ['s', mk('s', type === 'floodfill' ? 'bricks' : 'fractal')], ['c', mk('c', 'image')], ['b', mk('b', 'bricks')], ['f', mk('f', 'floodfill')]])
  const edges: DocEdge[] = def.inputs.map((i) => (i.kind === 'data' ? { from: 'f', out: 'data', to: 'n', in: i.id } : i.kind === 'any' ? { from: 'c', out: 'out', to: 'n', in: i.id } : { from: 's', out: type === 'floodfill' ? 'height' : 'out', to: 'n', in: i.id }))
  edges.push({ from: 'b', out: 'height', to: 'f', in: 'src' })
  ev.run(nodes, edges, 128, 128, 0)
  const e = ev.get('n')!
  let lo = Infinity, hi = -Infinity
  for (const o of e.out) for (const v of g.read(o)) {
    if (!Number.isFinite(v)) lo = NaN
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const glError = g.gl.getError()
  ev.dispose()
  return { error: e.error, glError, range: [lo, hi] }
}

/** Renders a small graph away from the document and returns its first node as a picture. Draws the menu thumbnails. */
export function draw(nodes: Pick<DocNode, 'id' | 'type' | 'params'>[], edges: (Omit<DocEdge, 'out'> & { out?: string })[], size: number, px: number): HTMLCanvasElement {
  const ev = new Evaluator(g), canvas = document.createElement('canvas')
  canvas.width = canvas.height = px
  const all = new Map(nodes.map((n) => [n.id, { ...n, x: 0, y: 0, params: { ...defaults(n.type), ...n.params } }]))
  ev.run(all, edges.map((e) => ({ ...e, out: e.out ?? NODE_MAP.get(all.get(e.from)!.type)!.outputs[0].id })), size, size, 0)
  const failed = nodes.find((n) => ev.get(n.id)?.error)
  if (!failed) viewer.thumb(ev.get(nodes[0].id)!.out[0], canvas.getContext('2d', { alpha: false })!)
  const error = failed && `${failed.type}: ${ev.get(failed.id)!.error}`
  ev.dispose()
  if (error) throw new Error(error)
  return canvas
}
