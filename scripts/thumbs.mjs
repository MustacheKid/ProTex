// Draws the node menu's thumbnails with the app's own renderer and packs them into one picture.
// Run `npm run thumbs` after adding a node or changing how one looks, and commit src/assets.
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const CELL = 96, COLUMNS = 8, SIZE = 512

/** One node of a small sample graph: its type, changed settings, connected inputs and which output to use. */
const n = (type, params = {}, inputs = {}, out) => ({ type, params, inputs, out })
const code = (body, a, b, c) => n('glsl', { code: `vec4 pixel(vec2 uv) { ${body} }` }, { ...(a && { a }), ...(b && { b }), ...(c && { c }) })

const photo = n('image')
const grainy = code('vec3 h = hash3(ivec3(ivec2(uv * 40.), 3)); return vec4(sat(A(uv).rgb + (h.x - .5) * .55), 1);', photo)
const noise = n('fractal', { sx: 3, sy: 3, contrast: 1.8 })
const star = n('shape', { kind: 3, w: 0.95, h: 0.95, sides: 5, inner: 0.45 })
const dome = n('shape', { kind: 7, w: 0.9, h: 0.9 })
const bricks = n('bricks', { cols: 2, rows: 4, bevel: 0.2, gap: 0.1 })
const checker = n('checker', { sx: 6, sy: 6 })
const domes = n('scatter', { nx: 3, ny: 3, pos: 0, scaleR: 0, lum: 0, scale: 0.95 }, { pattern: n('shape', { kind: 7, w: 1, h: 1 }) })
const cells = n('invert', {}, { src: n('voronoi', { sx: 4, sy: 4, crack: 0.05 }, {}, 'edge') })
/** Flood fill's Shape data output, for the nodes that read it. */
const shapes = n('floodfill', {}, { src: cells }, 'data')
const FIRE = [{ t: 0, c: [0.03, 0.02, 0.06, 1] }, { t: 0.4, c: [0.6, 0.1, 0.08, 1] }, { t: 0.7, c: [1, 0.5, 0.1, 1] }, { t: 1, c: [1, 0.95, 0.7, 1] }]
/** The untouched picture on the left and the result on the right, for changes that are hard to see alone. */
const compare = (after, before = photo) => code('return abs(uv.x - .5) < .012 ? vec4(1) : uv.x < .5 ? A(uv) : B(uv);', before, after)
/** A lit ball wearing input A, with an optional shine. */
const ball = (tex, shine) => code(`vec2 p = (uv - .5) * 2.15; float r = dot(p, p); if (r > 1.) return vec4(0);
  vec3 m = vec3(p, sqrt(1. - r)), l = normalize(vec3(-.5, .7, .6)); vec3 h = normalize(l + vec3(0, 0, 1));
  vec3 c = A(.5 + p * .5 / (.6 + .4 * m.z)).rgb;
  return vec4(sat(c * (.12 + .95 * max(dot(m, l), 0.)) + ${shine} * pow(max(dot(m, h), 0.), 28.)), smoothstep(1., .95, r));`, tex)

const SAMPLES = {
  fractal: noise,
  warpnoise: n('warpnoise', { scale: 2, contrast: 2 }),
  voronoi: n('voronoi', { sx: 4, sy: 4 }),
  caustics: n('caustics'),
  white: n('white', { scale: 20 }),
  scratches: n('scratches', { grid: 3, layers: 5, width: 0.035 }),

  shape: star,
  gradient: n('gradient'),
  bricks,
  hex: n('hex', { scale: 3, bevel: 0.2 }),
  checker: n('checker', { sx: 4, sy: 4 }),
  weave: n('weave', { scale: 2 }),
  scatter: n('scatter', { nx: 4, ny: 4, scale: 1.1 }, { pattern: star }),
  radialarray: n('radialarray', { count: 8, sx: 0.24, sy: 0.24 }, { pattern: dome }),

  image: photo,
  text: n('text', { text: 'Aa', size: 0.62 }),
  color: n('color'),
  value: n('value'),
  atlas: n('gradientmap', { ramp: FIRE }, { src: code('vec2 g = uv * 3.; vec2 c = floor(g); float i = c.x + (2. - c.y) * 3.; vec2 f = fract(g) - .5; return vec4(vec3(max(max(abs(f.x), abs(f.y)) > .47 ? .3 : 0., smoothstep(.06 + i * .045, 0., length(f)) * 1.3)), 1);') }),

  blend: n('blend', {}, { fg: photo, bg: checker, mask: n('gradient', { angle: 0 }) }),
  levels: compare(n('levels', { lo: 0.3, hi: 0.75 }, { src: photo })),
  autolevels: compare(photo, n('levels', { olo: 0.35, ohi: 0.6 }, { src: photo })),
  curve: n('curve', { curve: [[0, 0], [0.45, 1], [0.75, 0.1], [1, 0.9]] }, { src: photo }),
  gradientmap: n('gradientmap', { ramp: FIRE }, { src: n('warpnoise', { scale: 2, contrast: 1.8 }) }),
  hsl: compare(n('hsl', { hue: 160, satu: 1.6 }, { src: photo })),
  invert: compare(n('invert', {}, { src: photo })),
  threshold: n('threshold', {}, { src: noise }),
  posterize: n('posterize', { steps: 4 }, { src: photo }),
  math: n('math', { op: 8, val: 4 }, { a: n('gradient', { kind: 2 }) }),
  split: code('vec4 c = A(uv); return uv.x < .333 ? vec4(c.r, 0, 0, 1) : uv.x < .667 ? vec4(0, c.g, 0, 1) : vec4(0, 0, c.b, 1);', photo),
  merge: n('merge', {}, Object.fromEntries([['r', 0, 0.17], ['g', -0.17, -0.11], ['b', 0.17, -0.11]].map(([k, x, y]) => [k, n('transform', { x, y, tile: false }, { src: n('shape', { w: 0.58, h: 0.58 }) })]))),
  alpha: n('alpha', {}, { src: photo, mask: n('shape', { w: 0.85, h: 0.85 }) }),
  glsl: code('vec2 p = uv * 7.; float v = sin(p.x + sin(p.y)) + sin(p.y * 1.3 + sin(p.x * .8)); return vec4(.5 + .5 * cos(v * 1.8 + vec3(0, 2, 4)), 1);'),

  blur: compare(n('blur', { radius: 0.05 }, { src: photo })),
  dirblur: n('dirblur', { kind: 1, amount: 0.7 }, { src: photo }),
  slopeblur: n('slopeblur', { intensity: 2, mode: 1 }, { src: bricks, map: n('fractal', { sx: 6, sy: 6 }) }),
  sharpen: compare(n('sharpen', { amount: 4, radius: 0.012 }, { src: photo })),
  edge: n('edge', { width: 0.008, gain: 6 }, { src: photo }),
  distance: n('distance', { dist: 0.2 }, { src: star }),
  floodfill: n('floodfill', {}, { src: cells }),
  kuwahara: compare(n('kuwahara', { radius: 12, spacing: 2.5 }, { src: grainy }), grainy),
  halftone: n('halftone', { scale: 14 }, { src: photo }),
  pixelate: n('pixelate', { cells: 10 }, { src: photo }),
  chroma: n('chroma', { amount: 0.05, kind: 1 }, { src: n('text', { text: 'A', size: 0.95 }) }),
  reaction: n('reaction', { detail: 80 }, { src: noise }),

  floodgradient: n('floodgradient', {}, { fill: shapes }),
  floodrandom: n('floodrandom', { lo: 0.1, seed: 3 }, { fill: shapes }),
  floodcolor: n('floodcolor', {}, { fill: shapes }),
  floodsample: n('floodsample', {}, { fill: shapes, src: photo }),
  floodsize: n('levels', { hi: 0.4 }, { src: n('floodsize', {}, { fill: shapes }) }),
  floodposition: n('floodposition', {}, { fill: shapes }),
  floodindex: n('floodindex', {}, { fill: shapes }),
  floodmapper: n('floodmapper', { fit: 1, angleR: 1, lum: 0.4 }, { fill: shapes, p1: star }),

  transform: n('transform', { angle: 20, scale: 0.6, tile: false }, { src: photo }),
  warp: n('warp', { intensity: 3 }, { src: checker, map: n('fractal', { sx: 2, sy: 2, oct: 2, contrast: 2 }) }),
  dirwarp: n('dirwarp', { intensity: 0.3 }, { src: n('transform', { angle: 90 }, { src: n('checker', { kind: 1, sx: 6 }) }), map: n('fractal', { sx: 2, sy: 2, oct: 2, contrast: 2 }) }),
  vecwarp: n('vecwarp', { intensity: 0.25 }, { src: checker, map: n('normal', { strength: 2 }, { src: dome }) }),
  twirl: n('twirl', { angle: 260, radius: 0.6 }, { src: checker }),
  polar: n('polar', { rep: 2 }, { src: photo }),
  mirror: n('mirror', { kind: 3 }, { src: photo }),
  tileable: n('transform', { scale: 0.5 }, { src: n('tileable', { width: 0.4 }, { src: photo }) }),

  burst: n('burst', { count: 14, len: 1.5, lenR: 0.4, width: 1, soft: 0.6, core: 0.3 }),
  flare: n('flare', { size: 0.14, thin: 30 }),
  lightning: n('lightning', { width: 0.016, amp: 0.6, scale: 3 }),
  dissolve: n('dissolve', { amount: 0.55 }, { shape: n('shape', { w: 0.9, h: 0.9 }), noise }),
  flowmap: n('flowmap', { fade: false }),
  flow: n('flow', { strength: 0.6, phase: 0.2 }, { src: checker, flow: n('flowmap') }),
  glow: n('glow', { radius: 0.12, amount: 2.5 }, { src: n('shape', { kind: 4, w: 0.55, h: 0.55, inner: 0.75 }) }),

  basematerial: ball(n('basematerial', { preset: 2 }), 0.9),
  normal: n('normal', { strength: 2 }, { src: domes }),
  ao: n('ao', { radius: 0.12, depth: 0.3, amount: 1.6 }, { src: domes }),
  curvature: n('curvature', { radius: 0.03, amount: 5 }, { src: bricks }),
  heightblend: n('heightblend', { level: 0.45 }, { a: noise, b: bricks }),
  normalblend: n('normalblend', {}, { a: n('normal', { strength: 2 }, { src: dome }), b: n('normal', { strength: 0.6 }, { src: n('weave', { scale: 4 }) }) }),
  relight: n('relight', { strength: 3 }, { src: noise }),

  output: ball(n('gradientmap', { ramp: FIRE }, { src: n('voronoi', { sx: 4, sy: 4 }) }), 0.35),
}

/** Turns a nested sample into the nodes and links the renderer takes. The first node is the one shown. */
function flatten(sample) {
  const nodes = [], edges = []
  const visit = (s) => {
    const id = `n${nodes.length}`
    nodes.push({ id, type: s.type, params: s.params })
    for (const [to, from] of Object.entries(s.inputs)) edges.push({ from: visit(from), out: from.out, to: id, in: to })
    return id
  }
  visit(sample)
  return { nodes, edges }
}

const server = await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
try {
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('.node').first().waitFor()
  const types = await page.evaluate(() => window.protexTest.types)
  const missing = types.filter((t) => !SAMPLES[t]), unknown = Object.keys(SAMPLES).filter((t) => !types.includes(t))
  if (missing.length || unknown.length) throw new Error(`Samples do not match the nodes. Missing: ${missing.join(', ') || 'none'}. Unknown: ${unknown.join(', ') || 'none'}.`)
  const url = await page.evaluate(async ({ samples, CELL, COLUMNS, SIZE }) => {
    await document.fonts.ready
    const sheet = document.createElement('canvas')
    sheet.width = CELL * COLUMNS
    sheet.height = CELL * Math.ceil(samples.length / COLUMNS)
    const x = sheet.getContext('2d')
    for (const [i, s] of samples.entries()) x.drawImage(window.protexTest.draw(s.nodes, s.edges, SIZE, CELL), (i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL)
    return sheet.toDataURL('image/webp', 0.86)
  }, { samples: types.map((t) => flatten(SAMPLES[t])), CELL, COLUMNS, SIZE })
  await writeFile('src/assets/thumbs.webp', Buffer.from(url.split(',')[1], 'base64'))
  await writeFile('src/assets/thumbs.json', JSON.stringify({ columns: COLUMNS, types }, null, 1) + '\n')
  console.log(`Drew ${types.length} thumbnails.`)
} finally {
  await browser.close()
  await server.close()
}
