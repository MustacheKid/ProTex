import type { Category } from '../nodes/types'

/** The only strong colours in the interface, so textures can be judged against neutral grey. */
export const CATEGORY_COLOR: Record<Category, string> = {
  Noise: '#8fb5d9', Pattern: '#a9c77f', Input: '#d8d3c8', Adjust: '#d99fc0', Filter: '#b3a4e0', 'Flood fill': '#5fd0c0', Warp: '#7cc7bd', VFX: '#ef8f6f', Material: '#d9bd74', Output: '#f2f2f2',
}
export const toHex = (c: number[]) => '#' + c.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')
export const fromHex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
