import { ADJUST, FILTERS, MATERIAL, OUTPUTS, WARPS } from './filters'
import { INPUTS, NOISE, PATTERNS, VFX } from './generators'
import type { Category, NodeDef, Params } from './types'

export const NODES: NodeDef[] = [...NOISE, ...PATTERNS, ...INPUTS, ...ADJUST, ...FILTERS, ...WARPS, ...VFX, ...MATERIAL, ...OUTPUTS]
export const NODE_MAP = new Map(NODES.map((n) => [n.type, n]))
export const CATEGORIES: Category[] = ['Noise', 'Pattern', 'Input', 'Adjust', 'Filter', 'Warp', 'VFX', 'Material', 'Output']

export function defaults(type: string): Params {
  return Object.fromEntries(NODE_MAP.get(type)!.params.map((p) => [p.id, structuredClone(p.default)]))
}

export function searchNodes(query: string): NodeDef[] {
  const q = query.trim().toLowerCase()
  if (!q) return NODES
  const score = (n: NodeDef) => {
    const label = n.label.toLowerCase()
    if (label.startsWith(q)) return 0
    if (label.includes(q)) return 1
    if ((n.keywords ?? '').includes(q) || n.category.toLowerCase().includes(q)) return 2
    return 9
  }
  return NODES.map((n) => [score(n), n] as const).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, n]) => n)
}
