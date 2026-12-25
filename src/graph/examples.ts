import { defaults } from '../nodes'
import type { GradientStop, Params } from '../nodes/types'
import { DEFAULT_SETTINGS, layout, type Anim, type Doc, type DocEdge, type DocNode, type Settings } from './doc'
import type { openDoc } from './store'

/** `links` maps an input to "node" or "node.output". */
type Step = [id: string, type: string, params?: Params, links?: Record<string, string>, anims?: Record<string, [to: number, ease?: number]>]

function graph(name: string, steps: Step[], settings: Partial<Settings> = {}): Doc {
  const edges: DocEdge[] = []
  const nodes = steps.map(([id, type, params, links, anims], i): DocNode => {
    for (const [input, from] of Object.entries(links ?? {})) {
      const [node, out = 'out'] = from.split('.')
      edges.push({ from: node, out, to: id, in: input })
    }
    const a: Record<string, Anim> = Object.fromEntries(Object.entries(anims ?? {}).map(([k, [to, e = 0]]) => [k, { to, ease: e }]))
    return { id, type, x: 0, y: i * 10, params: { ...defaults(type), ...params }, anims: a }
  })
  const pos = layout(nodes, edges)
  return { app: 'protex', version: 1, name, settings: { ...DEFAULT_SETTINGS, ...settings }, nodes: nodes.map((n) => ({ ...n, ...pos.get(n.id)! })), edges, frames: [] }
}
const ramp = (...s: [number, number, number, number, number?][]): GradientStop[] => s.map(([t, r, g, b, a = 1]) => ({ t, c: [r, g, b, a] }))
const FIRE = ramp([0, 0, 0, 0, 0], [0.2, 0.4, 0.04, 0.01], [0.45, 0.93, 0.27, 0.03], [0.72, 1, 0.68, 0.18], [1, 1, 0.97, 0.82])
const BASE = 0, NORMAL = 1, ROUGH = 2, METAL = 3, HEIGHT = 4, AO = 5, EMIT = 6

export const EXAMPLES: { name: string; build: () => Doc; view: Parameters<typeof openDoc>[1] }[] = [
  {
    name: 'Molten rock', view: { tab: '3d', view3d: { mesh: 'sphere', displace: 0.16, dist: 3.9, exposure: 1 } },
    build: () => graph('Molten rock', [
      ['cells', 'voronoi', { sx: 5, sy: 5, crack: 0.015, soft: 0.3, seed: 4 }],
      ['wobble', 'fractal', { sx: 5, sy: 5, oct: 5, seed: 3 }],
      ['cracks', 'warp', { intensity: 0.9 }, { src: 'cells.edge', map: 'wobble' }],
      ['plates', 'invert', {}, { src: 'cracks' }],
      ['grit', 'fractal', { sx: 7, sy: 7, oct: 8, mode: 2, gain: 0.55, seed: 8 }],
      ['height', 'blend', { mode: 1, opacity: 0.55 }, { fg: 'grit', bg: 'plates' }],
      ['bump', 'normal', { strength: 1.6 }, { src: 'height' }],
      ['shade', 'ao', { radius: 0.04, depth: 0.12, amount: 1.2 }, { src: 'height' }],
      ['rock', 'gradientmap', { ramp: ramp([0, 0.07, 0.04, 0.035], [0.4, 0.17, 0.145, 0.14], [1, 0.36, 0.33, 0.32]) }, { src: 'height' }],
      ['dull', 'levels', { olo: 0.55, ohi: 0.95 }, { src: 'grit' }],
      ['flow', 'warpnoise', { scale: 4, warp: 0.5, contrast: 1.7, seed: 2 }, {}, { evo: [1] }],
      ['deep', 'levels', { lo: 0.42, hi: 1, gamma: 0.9 }, { src: 'cracks' }],
      ['heat', 'blend', { mode: 1, opacity: 0.75 }, { fg: 'flow', bg: 'deep' }],
      ['lava', 'gradientmap', { ramp: FIRE }, { src: 'heat' }],
      ['o1', 'output', { usage: BASE }, { src: 'rock' }],
      ['o2', 'output', { usage: NORMAL }, { src: 'bump' }],
      ['o3', 'output', { usage: ROUGH }, { src: 'dull' }],
      ['o4', 'output', { usage: HEIGHT }, { src: 'height' }],
      ['o5', 'output', { usage: AO }, { src: 'shade' }],
      ['o6', 'output', { usage: EMIT }, { src: 'lava' }],
    ], { frames: 48 }),
  },
  {
    name: 'Explosion flipbook', view: { tab: '3d', playing: true, view3d: { mesh: 'sprite', dist: 3.6, exposure: 1.1 } },
    build: () => graph('Explosion', [
      ['billow', 'fractal', { sx: 4, sy: 4, oct: 6, mode: 1, gain: 0.52, contrast: 1.6, seed: 5 }, {}, { evo: [0.6, 2] }],
      ['ball', 'shape', { kind: 7, w: 0.35, h: 0.35 }, {}, { w: [0.95, 2], h: [0.95, 2] }],
      ['puffs', 'warp', { intensity: -1.6 }, { src: 'ball', map: 'billow' }],
      ['body', 'blend', { mode: 1, opacity: 0.85 }, { fg: 'billow', bg: 'puffs' }],
      ['eat', 'fractal', { sx: 5, sy: 5, oct: 5, contrast: 1.4, seed: 21 }, {}, { evo: [0.4] }],
      ['fade', 'dissolve', { amount: 0, soft: 0.3 }, { shape: 'puffs', noise: 'eat' }, { amount: [1, 1] }],
      ['left', 'blend', { mode: 1 }, { fg: 'fade.mask', bg: 'body' }],
      ['cool', 'levels', { hi: 0.32, gamma: 1.15 }, { src: 'left' }, { hi: [1, 0], gamma: [0.7] }],
      ['fire', 'gradientmap', { ramp: FIRE }, { src: 'cool' }],
      ['bloom', 'glow', { radius: 0.05, amount: 0.7, cut: 0.35 }, { src: 'fire' }],
      ['o1', 'output', { usage: EMIT, name: 'explosion' }, { src: 'bloom' }],
    ], { width: 512, height: 512, frames: 36, fps: 24, loop: false }),
  },
  {
    name: 'Old brick wall', view: { tab: '3d', view3d: { mesh: 'plane', displace: 0.14, yaw: -0.45, pitch: 0.25, dist: 4.1, exposure: 1 } },
    build: () => graph('Old brick wall', [
      ['wall', 'bricks', { cols: 4, rows: 10, gap: 0.12, bevel: 0.16, corner: 0.14, lum: 0.35, seed: 7 }],
      ['chips', 'fractal', { sx: 10, sy: 10, oct: 6, seed: 12 }],
      ['worn', 'slopeblur', { intensity: 0.45, samples: 20, mode: 1 }, { src: 'wall.height', map: 'chips' }],
      ['grain', 'fractal', { sx: 20, sy: 20, oct: 6, gain: 0.6, seed: 31 }],
      ['clay', 'blend', { mode: 1, opacity: 0.3 }, { fg: 'grain', bg: 'worn' }],
      ['sand', 'levels', { olo: 0.12, ohi: 0.34 }, { src: 'grain' }],
      ['stack', 'heightblend', { level: 0.5, contrast: 0.95 }, { a: 'clay', b: 'sand' }],
      ['bump', 'normal', { strength: 1.5 }, { src: 'stack.height' }],
      ['shade', 'ao', { radius: 0.03, depth: 0.1, amount: 1.3 }, { src: 'stack.height' }],
      ['mix', 'blend', { mode: 0, opacity: 0.4 }, { fg: 'grain', bg: 'wall.rand' }],
      ['reds', 'gradientmap', { ramp: ramp([0, 0.27, 0.12, 0.09], [0.4, 0.5, 0.21, 0.14], [0.7, 0.63, 0.31, 0.2], [1, 0.72, 0.47, 0.34]) }, { src: 'mix' }],
      ['mortar', 'gradientmap', { ramp: ramp([0, 0.42, 0.39, 0.35], [1, 0.68, 0.65, 0.59]) }, { src: 'grain' }],
      ['paint', 'blend', {}, { fg: 'reds', bg: 'mortar', mask: 'stack.mask' }],
      ['dull', 'levels', { olo: 0.65, ohi: 1 }, { src: 'grain' }],
      ['o1', 'output', { usage: BASE }, { src: 'paint' }],
      ['o2', 'output', { usage: NORMAL }, { src: 'bump' }],
      ['o3', 'output', { usage: ROUGH }, { src: 'dull' }],
      ['o4', 'output', { usage: HEIGHT }, { src: 'stack.height' }],
      ['o5', 'output', { usage: AO }, { src: 'shade' }],
    ]),
  },
  {
    name: 'Magic portal', view: { tab: '3d', playing: true, view3d: { mesh: 'sprite', dist: 3.6, exposure: 1.2 } },
    build: () => graph('Magic portal', [
      ['streaks', 'fractal', { sx: 6, sy: 2, oct: 6, contrast: 2.2, bal: -0.05, seed: 9 }, {}, { evo: [1] }],
      ['wrap', 'polar', { fill: true, spin: 0 }, { src: 'streaks' }, { scroll: [-1] }],
      ['spin', 'twirl', { angle: 260, radius: 0.72 }, { src: 'wrap' }],
      ['ring', 'shape', { kind: 4, w: 0.86, h: 0.86, inner: 0.45, soft: 1 }],
      ['swirl', 'blend', { mode: 1 }, { fg: 'spin', bg: 'ring' }],
      ['rune', 'shape', { kind: 3, sides: 4, inner: 0.35, w: 0.9, h: 0.9, soft: 0.05 }],
      ['runes', 'radialarray', { count: 12, radius: 0.42, sx: 0.06, sy: 0.09 }, { pattern: 'rune' }, { spin: [30] }],
      ['line', 'shape', { kind: 4, w: 0.72, h: 0.72, inner: 0.975, soft: 0.2 }],
      ['marks', 'blend', { mode: 6 }, { fg: 'line', bg: 'runes' }],
      ['all', 'blend', { mode: 2 }, { fg: 'marks', bg: 'swirl' }],
      ['tint', 'gradientmap', { ramp: ramp([0, 0, 0, 0, 0], [0.3, 0.02, 0.13, 0.36], [0.62, 0.05, 0.62, 0.78], [1, 0.88, 1, 0.98]) }, { src: 'all' }],
      ['bloom', 'glow', { radius: 0.05, amount: 1.1, cut: 0.3 }, { src: 'tint' }],
      ['o1', 'output', { usage: EMIT, name: 'portal' }, { src: 'bloom' }],
    ], { width: 512, height: 512, frames: 48, fps: 24 }),
  },
  {
    name: 'Lightning beam', view: { tab: '3d', playing: true, view3d: { mesh: 'sprite', dist: 3.6, exposure: 1.2 } },
    build: () => graph('Lightning beam', [
      ['bolt', 'lightning', { scale: 4, amp: 0.45, strands: 4, width: 0.009, glow: 0.4, seed: 6 }, {}, { evo: [1] }],
      ['tint', 'gradientmap', { ramp: ramp([0, 0, 0, 0, 0], [0.3, 0.1, 0.12, 0.55], [0.7, 0.42, 0.62, 1], [1, 1, 1, 1]) }, { src: 'bolt' }],
      ['bloom', 'glow', { radius: 0.05, amount: 0.8, cut: 0.4 }, { src: 'tint' }],
      ['o1', 'output', { usage: EMIT, name: 'beam' }, { src: 'bloom' }],
    ], { width: 1024, height: 512, frames: 32, fps: 20 }),
  },
  {
    name: 'Hammered metal weave', view: { tab: '3d', view3d: { mesh: 'cylinder', displace: 0.06, pitch: 0.35, yaw: 0.4, dist: 3.9, exposure: 1 } },
    build: () => graph('Hammered metal weave', [
      ['threads', 'weave', { scale: 5, gap: 0.14, fibre: 0 }],
      ['dents', 'voronoi', { sx: 26, sy: 26, seed: 3 }],
      ['soft', 'blur', { radius: 0.003 }, { src: 'dents.f1' }],
      ['height', 'blend', { mode: 1, opacity: 0.22 }, { fg: 'soft', bg: 'threads' }],
      ['bump', 'normal', { strength: 1.3 }, { src: 'height' }],
      ['shade', 'ao', { radius: 0.03, amount: 1.4 }, { src: 'height' }],
      ['wear', 'fractal', { sx: 5, sy: 5, oct: 8, gain: 0.6, contrast: 1.8, seed: 14 }],
      ['brass', 'gradientmap', { ramp: ramp([0, 0.42, 0.24, 0.12], [0.5, 0.8, 0.56, 0.28], [1, 0.95, 0.76, 0.45]) }, { src: 'wear' }],
      ['gloss', 'levels', { olo: 0.55, ohi: 0.2 }, { src: 'wear' }],
      ['full', 'value', { v: 1 }],
      ['o1', 'output', { usage: BASE }, { src: 'brass' }],
      ['o2', 'output', { usage: NORMAL }, { src: 'bump' }],
      ['o3', 'output', { usage: ROUGH }, { src: 'gloss' }],
      ['o4', 'output', { usage: METAL }, { src: 'full' }],
      ['o5', 'output', { usage: HEIGHT }, { src: 'height' }],
      ['o6', 'output', { usage: AO }, { src: 'shade' }],
    ]),
  },
  {
    name: 'Crooked paving', view: { tab: '3d', view3d: { mesh: 'plane', displace: 0.12, yaw: -0.4, pitch: 0.35, dist: 4.1, exposure: 1 } },
    build: () => graph('Crooked paving', [
      ['cells', 'voronoi', { sx: 6, sy: 6, jitter: 0.8, crack: 0.035, soft: 0.02, seed: 5 }],
      ['stones', 'invert', {}, { src: 'cells.edge' }],
      ['shapes', 'floodfill', { cut: 0.5 }, { src: 'stones' }],
      ['tilt', 'floodgradient', { strength: 0.55, seed: 2 }, { fill: 'shapes.data' }],
      ['level', 'floodrandom', { lo: 0.55, seed: 4 }, { fill: 'shapes.data' }],
      ['grain', 'fractal', { sx: 8, sy: 8, oct: 8, gain: 0.6, seed: 12 }],
      ['veins', 'warpnoise', { scale: 2, contrast: 1.6, seed: 3 }],
      ['cut', 'floodmapper', { fit: 3, tile: true, pos: 1, angleR: 1, lum: 0.45, seed: 6 }, { fill: 'shapes.data', p1: 'veins' }],
      ['bevel', 'distance', { dist: 0.03, smooth_: true }, { src: 'stones' }],
      ['raised', 'blend', { mode: 1 }, { fg: 'tilt', bg: 'level' }],
      ['tops', 'blend', { mode: 1 }, { fg: 'bevel', bg: 'raised' }],
      ['height', 'blend', { mode: 1, opacity: 0.3 }, { fg: 'grain', bg: 'tops' }],
      ['bump', 'normal', { strength: 1.4 }, { src: 'height' }],
      ['shade', 'ao', { radius: 0.035, depth: 0.12, amount: 1.3 }, { src: 'height' }],
      ['slate', 'gradientmap', { ramp: ramp([0, 0.16, 0.17, 0.18], [0.35, 0.34, 0.34, 0.33], [0.65, 0.5, 0.46, 0.4], [1, 0.72, 0.66, 0.56]) }, { src: 'cut' }],
      ['dirt', 'gradientmap', { ramp: ramp([0, 0.13, 0.1, 0.07], [1, 0.32, 0.26, 0.19]) }, { src: 'grain' }],
      ['paint', 'blend', {}, { fg: 'slate', bg: 'dirt', mask: 'stones' }],
      ['dull', 'levels', { olo: 0.55, ohi: 0.95 }, { src: 'grain' }],
      ['o1', 'output', { usage: BASE }, { src: 'paint' }],
      ['o2', 'output', { usage: NORMAL }, { src: 'bump' }],
      ['o3', 'output', { usage: ROUGH }, { src: 'dull' }],
      ['o4', 'output', { usage: HEIGHT }, { src: 'height' }],
      ['o5', 'output', { usage: AO }, { src: 'shade' }],
    ]),
  },
  {
    name: 'Picture to print', view: { tab: '2d' },
    build: () => graph('Picture to print', [
      ['photo', 'image'],
      ['grade', 'hsl', { satu: 1.35, con: 1.2 }, { src: 'photo' }],
      ['paint', 'kuwahara', { radius: 5, spacing: 1.2 }, { src: 'grade' }],
      ['dots', 'halftone', { scale: 110, angle: 35 }, { src: 'paint' }],
      ['mix', 'blend', { mode: 1, opacity: 0.55 }, { fg: 'dots', bg: 'paint' }],
      ['fringe', 'chroma', { amount: 0.003, kind: 1 }, { src: 'mix' }],
      ['o1', 'output', { usage: BASE, name: 'print' }, { src: 'fringe' }],
    ]),
  },
]
