import type { Edge, EdgeChangeset, Node, NodeChangeset } from '@xyflow/react'
import { create } from 'zustand'
import { NODE_MAP, defaults, fits, portsFit } from '../nodes'
import type { Params, ParamValue } from '../nodes/types'
import type { View2D, View3D } from '../engine/viewer'
import { DEFAULT_SETTINGS, layout, wouldCycle, type Anim, type Doc, type DocEdge, type DocNode, type Settings } from './doc'

export type TexNode = Node<{ type: string; params: Params; anims: Record<string, Anim> }, 'tex'>
export type FrameNode = Node<{ title: string }, 'frame'>
export type AppNode = TexNode | FrameNode
interface Snapshot {
  name: string
  settings: Settings
  nodes: AppNode[]
  edges: Edge[]
}
export interface QuickAdd {
  /** Screen position of the menu. */
  x: number
  y: number
  /** Graph position for the new node. */
  gx: number
  gy: number
  from?: { node: string; handle: string; side: 'source' | 'target' }
}
interface State extends Snapshot {
  past: Snapshot[]
  future: Snapshot[]
  frame: number
  playing: boolean
  tab: '2d' | '3d'
  view2d: View2D
  view3d: View3D
  pinned: string | null
  previewOut: number
  errors: Record<string, string>
  quickAdd: QuickAdd | null
  exportOpen: boolean
  toast: string
  /** Changes whenever a different graph is opened, so the canvas can re-frame it. */
  docKey: number
}

export const DEFAULT_VIEW3D: View3D = { mesh: 'sphere', yaw: 0.35, pitch: 0.3, dist: 3.9, light: 0.9, displace: 0.12, tile: 1, exposure: 1 }

export const useStore = create<State>()(() => ({
  name: 'Untitled', settings: DEFAULT_SETTINGS, nodes: [], edges: [], past: [], future: [],
  frame: 0, playing: false, tab: '3d', view2d: { zoom: 1, x: 0, y: 0, tile: false, channel: 0 },
  view3d: DEFAULT_VIEW3D,
  pinned: null, previewOut: 0, errors: {}, quickAdd: null, exportOpen: false, toast: '', docKey: 0,
}))
const { getState: get, setState: set } = useStore

export const isTex = (n: AppNode): n is TexNode => n.type === 'tex'
export const newId = () => Math.random().toString(36).slice(2, 9)

// ---- history ----
let lastTag = '', lastTime = 0
const snap = (): Snapshot => {
  const { name, settings, nodes, edges } = get()
  return { name, settings, nodes, edges }
}
/** Call before a change. Repeats with the same tag in quick succession become one undo step. */
export function checkpoint(tag = '') {
  const now = Date.now(), merge = tag !== '' && tag === lastTag && now - lastTime < 900
  lastTag = tag
  lastTime = now
  if (!merge) set((s) => ({ past: [...s.past.slice(-99), snap()], future: [] }))
}
/** Lets the next change join the current undo step however long ago that step began, if its tag matches. */
export const extendCheckpoint = () => { lastTime = Date.now() }
export function undo() {
  const { past, future } = get(), prev = past[past.length - 1]
  if (!prev) return
  lastTag = ''
  set({ ...prev, past: past.slice(0, -1), future: [snap(), ...future] })
}
export function redo() {
  const { past, future } = get(), next = future[0]
  if (!next) return
  lastTag = ''
  set({ ...next, past: [...past, snap()], future: future.slice(1) })
}

// ---- graph edits ----
const makeEdge = (from: string, out: string, to: string, input: string): Edge => ({ id: `${from}.${out}-${to}.${input}`, source: from, sourceHandle: out, target: to, targetHandle: input })
export const docEdges = (edges: Edge[]): DocEdge[] => edges.map((e) => ({ from: e.source, out: e.sourceHandle!, to: e.target, in: e.targetHandle! }))

let carried: Set<string> | null = null
/** Dragging a frame carries the nodes that were inside it when the drag began. */
export function startDrag(node: AppNode) {
  checkpoint()
  carried = null
  if (node.type !== 'frame') return
  const w = node.width ?? node.measured?.width ?? 0, h = node.height ?? node.measured?.height ?? 0, p = node.position
  carried = new Set(get().nodes.filter((n) => n.id !== node.id && !n.selected && n.position.x >= p.x && n.position.y >= p.y - 1 && n.position.x < p.x + w && n.position.y < p.y + h).map((n) => n.id))
}
export function onNodesChange(changes: NodeChangeset<AppNode>) {
  let { nodes } = get()
  if (carried?.size)
    for (const f of nodes) {
      if (f.type !== 'frame') continue
      for (const c of changes.getForElement(f.id)) {
        if (c.type !== 'position' || !c.position) continue
        const dx = c.position.x - f.position.x, dy = c.position.y - f.position.y
        if (dx || dy) nodes = nodes.map((n) => (carried!.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n))
      }
    }
  set({ nodes: changes.applyTo(nodes) })
}
export const onEdgesChange = (c: EdgeChangeset) => set((s) => ({ edges: c.applyTo(s.edges) }))

const typeOf = (id: string) => {
  const n = get().nodes.find((x) => x.id === id)
  return n && isTex(n) ? n.data.type : ''
}
export function canConnect(from: string | null, out: string | null | undefined, to: string | null, input: string | null | undefined) {
  return !!from && !!out && !!to && !!input && from !== to && portsFit(typeOf(from), out, typeOf(to), input) && !wouldCycle(docEdges(get().edges), from, to)
}
export function connect(from: string, out: string, to: string, input: string, record = true) {
  if (!canConnect(from, out, to, input)) return
  if (record) checkpoint()
  set((s) => ({ edges: [...s.edges.filter((e) => !(e.target === to && e.targetHandle === input)), makeEdge(from, out, to, input)] }))
}

/** The port of a new node that a dragged link would join, or undefined when none fits. */
export function linkPort(link: NonNullable<QuickAdd['from']>, type: string): string | undefined {
  const from = NODE_MAP.get(typeOf(link.node)), def = NODE_MAP.get(type)!
  if (link.side === 'source') {
    const out = from?.outputs.find((o) => o.id === link.handle)
    return out && def.inputs.find((i) => fits(out, i))?.id
  }
  const input = from?.inputs.find((i) => i.id === link.handle)
  return input && def.outputs.find((o) => fits(o, input))?.id
}

export function addNode(type: string, x: number, y: number, link?: QuickAdd['from'], params?: Params) {
  checkpoint()
  const id = newId()
  if (type === 'output' && link?.side === 'source') {
    // A link from a named map tells the Output which map it holds.
    const from = get().nodes.find((n) => n.id === link.node)
    const usage = from && isTex(from) ? NODE_MAP.get(from.data.type)!.outputs.find((o) => o.id === link.handle)?.usage : undefined
    if (usage !== undefined) params = { usage, ...params }
  }
  const node: TexNode = { id, type: 'tex', position: { x, y }, selected: true, data: { type, params: { ...defaults(type), ...params }, anims: {} } }
  set((s) => ({ nodes: [...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node], previewOut: 0 }))
  const port = link && linkPort(link, type)
  if (link && port) link.side === 'source' ? connect(link.node, link.handle, id, port, false) : connect(id, port, link.node, link.handle, false)
  return id
}

/** Links each material map of a node to an Output node, reusing free ones and adding the rest. */
export function connectOutputs(id: string) {
  const { nodes, edges } = get(), node = nodes.find((n) => n.id === id)
  if (!node || !isTex(node)) return
  const fed = new Map(edges.map((e) => [e.target, e])), existing = nodes.filter(isTex).filter((n) => n.data.type === 'output')
  const links: Edge[] = [], missing: { out: string; usage: number }[] = [], taken: string[] = []
  for (const o of NODE_MAP.get(node.data.type)!.outputs) {
    if (o.usage === undefined) continue
    const same = existing.filter((n) => n.data.params.usage === o.usage), free = same.find((n) => !fed.has(n.id))
    if (same.some((n) => fed.get(n.id)?.source === id && fed.get(n.id)?.sourceHandle === o.id)) continue
    if (same.length && !free) taken.push(o.label)
    else if (free) links.push(makeEdge(id, o.id, free.id, 'src'))
    else missing.push({ out: o.id, usage: o.usage })
  }
  if (links.length || missing.length) {
    checkpoint()
    // Three to a column, moved right until they are clear of other nodes.
    const top = node.position.y - (Math.min(3, missing.length) - 1) * 82.5, wide = Math.ceil(missing.length / 3) * 190
    let x = node.position.x + 240
    while (nodes.some((n) => isTex(n) && n.position.x > x - 130 && n.position.x < x + wide && n.position.y > top - 150 && n.position.y < top + 480)) x += 190
    const added = missing.map(({ out, usage }, i): TexNode => {
      const to = newId()
      links.push(makeEdge(id, out, to, 'src'))
      return { id: to, type: 'tex', position: { x: x + Math.floor(i / 3) * 190, y: top + (i % 3) * 165 }, data: { type: 'output', params: { ...defaults('output'), usage }, anims: {} } }
    })
    set((s) => ({ nodes: [...s.nodes, ...added], edges: [...s.edges, ...links] }))
  }
  if (taken.length) notify(`Left alone, because another node already feeds the Output: ${taken.join(', ')}.`)
  else if (!links.length) notify('Every map already has an Output.')
}

export function removeSelected() {
  const { nodes, edges } = get()
  const gone = new Set(nodes.filter((n) => n.selected).map((n) => n.id)), cut = new Set(edges.filter((e) => e.selected).map((e) => e.id))
  if (!gone.size && !cut.size) return
  checkpoint()
  // Removing a node from the middle of a chain joins its neighbours back together.
  const bridges: Edge[] = []
  if (gone.size === 1) {
    const id = [...gone][0], inp = edges.find((e) => e.target === id), outs = edges.filter((e) => e.source === id)
    if (inp) outs.filter((o) => portsFit(typeOf(inp.source), inp.sourceHandle!, typeOf(o.target), o.targetHandle!)).forEach((o) => bridges.push(makeEdge(inp.source, inp.sourceHandle!, o.target, o.targetHandle!)))
  }
  set({ nodes: nodes.filter((n) => !gone.has(n.id)), edges: [...edges.filter((e) => !cut.has(e.id) && !gone.has(e.source) && !gone.has(e.target)), ...bridges] })
}

export function setParam(id: string, pid: string, value: ParamValue) {
  checkpoint(`param:${id}:${pid}`)
  set((s) => ({ nodes: s.nodes.map((n) => (n.id === id && isTex(n) ? { ...n, data: { ...n.data, params: { ...n.data.params, [pid]: value } } } : n)) }))
}
export function setAnim(id: string, pid: string, anim: Anim | null) {
  checkpoint(anim ? `anim:${id}:${pid}` : '')
  set((s) => ({
    nodes: s.nodes.map((n) => {
      if (n.id !== id || !isTex(n)) return n
      const anims = { ...n.data.anims }
      if (anim) anims[pid] = anim
      else delete anims[pid]
      return { ...n, data: { ...n.data, anims } }
    }),
  }))
}
export function resetParams(id: string) {
  checkpoint()
  set((s) => ({ nodes: s.nodes.map((n) => (n.id === id && isTex(n) ? { ...n, data: { ...n.data, params: defaults(n.data.type), anims: {} } } : n)) }))
}
export function setSettings(p: Partial<Settings>) {
  checkpoint('settings')
  set((s) => ({ settings: { ...s.settings, ...p }, frame: Math.min(s.frame, (p.frames ?? s.settings.frames) - 1) }))
}
export function setFrameTitle(id: string, title: string) {
  checkpoint(`title:${id}`)
  set((s) => ({ nodes: s.nodes.map((n) => (n.id === id && n.type === 'frame' ? { ...n, data: { title } } : n)) }))
}

let clipboard: { nodes: AppNode[]; edges: Edge[] } = { nodes: [], edges: [] }
export function copySelected() {
  const { nodes, edges } = get(), sel = nodes.filter((n) => n.selected), ids = new Set(sel.map((n) => n.id))
  if (sel.length) clipboard = { nodes: sel, edges: edges.filter((e) => ids.has(e.target)) }
}
export function paste(offset = 40) {
  if (!clipboard.nodes.length) return
  checkpoint()
  const ids = new Map(clipboard.nodes.map((n) => [n.id, newId()])), { nodes, edges } = get(), exists = new Set(nodes.map((n) => n.id))
  const fresh = clipboard.nodes.map((n) => ({ ...structuredClone(n), id: ids.get(n.id)!, selected: true, position: { x: n.position.x + offset, y: n.position.y + offset } }) as AppNode)
  // Copies keep the links that came from outside the copied group.
  const links = clipboard.edges.filter((e) => ids.has(e.source) || exists.has(e.source)).map((e) => makeEdge(ids.get(e.source) ?? e.source, e.sourceHandle!, ids.get(e.target)!, e.targetHandle!))
  set({ nodes: [...nodes.map((n) => ({ ...n, selected: false }) as AppNode), ...fresh], edges: [...edges, ...links] })
  clipboard = { nodes: fresh, edges: links }
}
export function duplicate() {
  const keep = clipboard
  copySelected()
  paste()
  clipboard = keep
}
export function frameSelected() {
  const sel = get().nodes.filter((n) => n.selected && isTex(n))
  if (!sel.length) return notify('Select the nodes you want to frame first.')
  checkpoint()
  const xs = sel.map((n) => n.position.x), ys = sel.map((n) => n.position.y), x = Math.min(...xs) - 34, y = Math.min(...ys) - 54
  const frame: FrameNode = { id: newId(), type: 'frame', position: { x, y }, width: Math.max(...xs) - x + 170, height: Math.max(...ys) - y + 190, zIndex: -1, data: { title: 'Group' } }
  set((s) => ({ nodes: [frame, ...s.nodes] }))
}

export function tidy() {
  checkpoint()
  const { nodes, edges, docKey } = get()
  const pos = layout(nodes.filter(isTex).map((n) => ({ id: n.id, ...n.position })), docEdges(edges))
  set({ nodes: nodes.map((n) => (pos.has(n.id) ? ({ ...n, position: pos.get(n.id)! } as AppNode) : n)), docKey: docKey + 1 })
}

// ---- documents ----
export function toDoc(): Doc {
  const { name, settings, nodes, edges } = get()
  return {
    app: 'protex', version: 1, name, settings,
    nodes: nodes.filter(isTex).map((n) => ({ id: n.id, type: n.data.type, x: Math.round(n.position.x), y: Math.round(n.position.y), params: n.data.params, anims: n.data.anims })),
    edges: docEdges(edges),
    frames: nodes.filter((n): n is FrameNode => n.type === 'frame').map((n) => ({ id: n.id, title: n.data.title, x: n.position.x, y: n.position.y, w: n.width ?? n.measured?.width ?? 400, h: n.height ?? n.measured?.height ?? 300 })),
  }
}
export function openDoc(d: Doc, view?: Partial<Pick<State, 'tab' | 'playing'>> & { view3d?: Partial<View3D> }) {
  lastTag = ''
  const s = get()
  set({
    name: d.name, settings: d.settings, past: [], future: [], frame: 0, playing: false, pinned: null, previewOut: 0, errors: {}, docKey: s.docKey + 1,
    nodes: [
      ...(d.frames ?? []).map((f): FrameNode => ({ id: f.id, type: 'frame', position: { x: f.x, y: f.y }, width: f.w, height: f.h, zIndex: -1, data: { title: f.title } })),
      ...d.nodes.map((n): TexNode => ({ id: n.id, type: 'tex', position: { x: n.x, y: n.y }, data: { type: n.type, params: n.params, anims: n.anims ?? {} } })),
    ],
    edges: d.edges.map((e) => makeEdge(e.from, e.out, e.to, e.in)),
    ...(view?.tab ? { tab: view.tab } : {}), ...(view?.playing ? { playing: true } : {}), view3d: { ...s.view3d, ...view?.view3d },
  })
}
export function docNodes(nodes: AppNode[]): Map<string, DocNode> {
  return new Map(nodes.filter(isTex).map((n) => [n.id, { id: n.id, type: n.data.type, x: 0, y: 0, params: n.data.params, anims: n.data.anims }]))
}

let toastTimer = 0
export function notify(toast: string) {
  set({ toast })
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => set({ toast: '' }), 5000)
}
export { get as state, set as setState }
