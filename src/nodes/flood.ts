import { any, bool, choice, float, gray, int, outAuto, outColor, outGray, seed, type InputDef, type NodeDef } from './types'

const fill: InputDef = { id: 'fill', label: 'Shape data', kind: 'data', fallback: 0 }

/**
 * Reads what `islands` packed for this pixel. `id` is 0 outside every shape. `uv` runs 0 to 1 across the shape's
 * bounding box, `size` is that box in pixels and `centre` is its middle in UV units, the same for the whole shape.
 */
const CELL = `struct Cell { int id; vec2 uv; vec2 size; vec2 centre; };
Cell cell() {
  vec4 d = texelFetch(i_fill, ivec2(gl_FragCoord.xy), 0); uvec2 k = uvec2(d.ba); Cell c;
  c.id = int((k.x >> 13) | ((k.y >> 13) << 11)); c.uv = d.rg; c.size = vec2(k & 8191u) + 1.;
  // Rounded to half pixels, so that every pixel of a shape agrees exactly.
  c.centre = mod(round((gl_FragCoord.xy - (d.rg - .5) * c.size) * 2.) * .5, uRes) / uRes;
  return c;
}
vec3 rnd(Cell c, int salt) { return hash3(ivec3(c.id, salt, seed)); }`
/** For nodes without a seed. */
const CELL_PLAIN = CELL.slice(0, CELL.lastIndexOf('\n'))

export const FLOOD: NodeDef[] = [
  {
    type: 'floodfill', label: 'Flood fill', category: 'Flood fill', keywords: 'islands random per shape stones id segments',
    description: 'Finds every separate white shape. Link Shape data to the “Flood fill to…” nodes, or use the quick outputs directly.', inputs: [gray('src', 'Mask')],
    outputs: [{ id: 'rand', label: 'Random per island', kind: 'gray' }, { id: 'grad', label: 'Random slope', kind: 'gray' }, { id: 'size', label: 'Island size', kind: 'gray' }, { id: 'uv', label: 'Island UV', kind: 'color' }, { id: 'data', label: 'Shape data', kind: 'data' }],
    params: [float('cut', 'Threshold', 0.1, 0, 1), seed()],
    shaders: {
      mask: `vec4 run(vec2 uv) { return grey(G_src(uv) > cut ? 1. : 0.); }`,
      show: `vec4 run(vec2 uv) {
        ivec2 p = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(tA, p, 0); if (uOut == 4) return a;
        uvec2 k = uvec2(a.ba); int id = int((k.x >> 13) | ((k.y >> 13) << 11)); if (id == 0) return vec4(0, 0, 0, uOut == 3 ? 0. : 1.);
        vec3 h = hash3(ivec3(id, 5, seed));
        if (uOut == 0) return grey(.05 + .95 * h.x); if (uOut == 2) return grey(texelFetch(tB, p, 0).x);
        // From the first pixel to the last, so the values reach 0 and 1.
        vec2 s = vec2(k & 8191u) + 1., q = (a.xy * s - .5) / max(s - 1., 1.); if (uOut == 3) return vec4(q, 0, 1);
        float t = h.y * TAU; return grey(sat(.5 + dot(q - .5, vec2(cos(t), sin(t)))));
      }`,
    },
    passes(c) {
      const m = c.temp('gray')
      c.draw('mask', m)
      const { data, size } = islands(c.read(m), c.w, c.h)
      const a = c.uploadFloat(data, c.w, c.h), b = c.uploadFloat(size, c.w, c.h)
      c.out.forEach((o) => c.draw('show', o, { a, b }))
    },
  },
  {
    type: 'floodgradient', label: 'Flood fill to gradient', category: 'Flood fill', keywords: 'slope tilt ramp per shape stones islands',
    description: 'Gives every shape its own ramp, for tilted stones and tiles. Maps are read at the centre of each shape.',
    inputs: [fill, gray('turn', 'Angle map'), gray('slope', 'Slope map', 1)], outputs: outGray,
    params: [
      float('angle', 'Angle', 0, -180, 180), float('vary', 'Angle variation', 1, 0, 1), float('turnK', 'Angle map amount', 1, 0, 1, (_, l) => l.has('turn')),
      float('strength', 'Slope', 1, 0, 1), float('slopeK', 'Slope map amount', 1, 0, 1, (_, l) => l.has('slope')), float('flat_', 'Flat value', 0.5, 0, 1),
      float('bySize', 'Darken small shapes', 0, 0, 1), seed(),
    ],
    common: CELL,
    frag: `vec4 run(vec2 uv) {
      Cell c = cell(); if (c.id == 0) return grey(0.);
      float a = radians(angle) + rnd(c, 5).y * TAU * vary + G_turn(c.centre) * TAU * turnK; vec2 d = vec2(cos(a), sin(a));
      // Measured in pixels, so the angle is true on long shapes, and the ramp always spans the bounding box.
      float v = .5 + dot((c.uv - .5) * c.size, d) / dot(abs(d), c.size);
      v = mix(flat_, v, sat(strength * mix(1., G_slope(c.centre), slopeK)));
      vec2 s = c.size / uRes; return grey(sat(v * mix(1., max(s.x, s.y), bySize)));
    }`,
  },
  {
    type: 'floodrandom', label: 'Flood fill to random greyscale', category: 'Flood fill', keywords: 'random grayscale value luminance variation per shape islands',
    description: 'One random grey per shape. The gaps stay black.', inputs: [fill], outputs: outGray,
    params: [float('lo', 'Darkest', 0, 0, 1), float('hi', 'Brightest', 1, 0, 1), seed()], common: CELL,
    frag: `vec4 run(vec2 uv) { Cell c = cell(); return grey(c.id == 0 ? 0. : mix(lo, hi, rnd(c, 5).x)); }`,
  },
  {
    type: 'floodcolor', label: 'Flood fill to random colour', category: 'Flood fill', keywords: 'random color id map variation per shape islands',
    description: 'One random colour per shape. The gaps are transparent.', inputs: [fill], outputs: outColor,
    params: [float('satu', 'Saturation', 1, 0, 1), seed()], common: CELL,
    frag: `vec4 run(vec2 uv) { Cell c = cell(); if (c.id == 0) return vec4(0); vec3 h = rnd(c, 7); return vec4(mix(vec3(luma(h)), h, satu), 1); }`,
  },
  {
    type: 'floodsample', label: 'Flood fill to greyscale/colour', category: 'Flood fill', keywords: 'grayscale color flat pick sample mosaic average per shape islands',
    description: 'Fills each shape with the one value an image has at its centre, plus optional variation.', inputs: [fill, any('src', 'Image', 0.5)], outputs: outAuto,
    params: [float('adjust', 'Brightness', 0, -1, 1), float('vary', 'Variation', 0, 0, 1), seed()], common: CELL,
    frag: `vec4 run(vec2 uv) {
      Cell c = cell(); if (c.id == 0) return vec4(0, 0, 0, k_src == 1 ? 1. : 0.);
      vec4 s = S_src(c.centre); return vec4(sat(s.rgb + adjust + (rnd(c, 9).x * 2. - 1.) * vary), s.a);
    }`,
  },
  {
    type: 'floodsize', label: 'Flood fill to size', category: 'Flood fill', keywords: 'bbox bounding box size width height per shape islands',
    description: 'How big each shape is, as a share of the whole picture. Follow it with Auto levels for more contrast.', inputs: [fill], outputs: outGray,
    params: [choice('side', 'Measure', ['Longest side', 'Width', 'Height'])], common: CELL_PLAIN,
    frag: `vec4 run(vec2 uv) { Cell c = cell(); vec2 s = c.size / uRes; return grey(c.id == 0 ? 0. : side == 0 ? max(s.x, s.y) : side == 1 ? s.x : s.y); }`,
  },
  {
    type: 'floodposition', label: 'Flood fill to position', category: 'Flood fill', keywords: 'centre center coordinates xy per shape islands',
    description: 'Where the centre of each shape is: X in red, Y in green, from the bottom left. The gaps are transparent.', inputs: [fill], outputs: outColor, params: [], common: CELL_PLAIN,
    frag: `vec4 run(vec2 uv) { Cell c = cell(); return c.id == 0 ? vec4(0) : vec4(c.centre, 0, 1); }`,
  },
  {
    type: 'floodindex', label: 'Flood fill to index', category: 'Flood fill', keywords: 'number count id order per shape islands',
    description: 'Numbers the shapes from the top down. The gaps are 0, and the last shape is 1, or the shape count with whole numbers.', inputs: [fill], outputs: outGray,
    params: [choice('kind', 'Values', ['0 to 1', 'Whole numbers']), float('least', 'Ignore shapes smaller than', 0, 0, 0.5)],
    shaders: { show: `vec4 run(vec2 uv) { return grey(texelFetch(tA, ivec2(gl_FragCoord.xy), 0).r); }` },
    passes(c) {
      const from = c.input('fill')
      if (!from) return c.draw('show', c.out[0])
      const data = numberIslands(c.read(from), c.w, c.h, c.params.least as number, c.params.kind === 0)
      c.draw('show', c.out[0], { a: c.uploadFloat(data, c.w, c.h) })
    },
  },
  {
    type: 'floodmapper', label: 'Flood fill mapper', category: 'Flood fill', keywords: 'pattern texture place per shape islands wood planks decal scatter',
    description: 'Places a picture inside every shape, with its own size, rotation, offset and brightness. With several patterns, each shape gets one at random or by the Pattern map.',
    inputs: [fill, any('p1', 'Pattern 1', 1), any('p2', 'Pattern 2'), any('p3', 'Pattern 3'), any('p4', 'Pattern 4'), gray('pick', 'Pattern map'), gray('sizeMap', 'Size map', 1), gray('turn', 'Rotation map'), gray('bright', 'Brightness map', 1)],
    outputs: outAuto,
    params: [
      choice('fit', 'Fit', ['Stretch to the shape', 'Inside the shape', 'Cover the shape', 'Size of the picture']), choice('holds', 'Patterns are', ['Greyscale or colour', 'Normal maps (OpenGL)', 'Normal maps (DirectX)']), bool('tile', 'Repeat', false),
      float('scale', 'Size', 1, 0.05, 4), float('scaleR', 'Size variation', 0, 0, 1), float('angle', 'Rotation', 0, -360, 360), float('angleR', 'Rotation variation', 0, 0, 1), int('steps', 'Rotation steps', 0, 0, 12), bool('shrink', 'Shrink to fit when rotated', false),
      float('x', 'Offset X', 0, -1, 1), float('y', 'Offset Y', 0, -1, 1), float('pos', 'Offset variation', 0, 0, 1),
      float('lum', 'Brightness variation', 0, 0, 1, (p) => p.holds === 0), float('hue', 'Hue variation', 0, 0, 1, (p) => p.holds === 0), seed(),
    ],
    common: `${CELL}
vec4 pattern(int i, vec2 uv) { return i == 0 ? S_p1(uv) : i == 1 ? S_p2(uv) : i == 2 ? S_p3(uv) : S_p4(uv); }`,
    frag: `vec4 run(vec2 uv) {
      bool grey_ = k_p1 == 1 && k_p2 == 1 && k_p3 == 1 && k_p4 == 1; vec4 none = holds > 0 ? vec4(.5, .5, 1, 1) : vec4(0, 0, 0, grey_ ? 1. : 0.);
      Cell c = cell(); if (c.id == 0) return none;
      vec3 h = rnd(c, 11), g = rnd(c, 12), j = rnd(c, 13);
      // Only the connected patterns take part.
      int list[4]; int n = 0; if (has_p1) list[n++] = 0; if (has_p2) list[n++] = 1; if (has_p3) list[n++] = 2; if (has_p4) list[n++] = 3; if (n == 0) { list[0] = 0; n = 1; }
      int which = list[clamp(int((has_pick ? G_pick(c.centre) : h.x) * float(n)), 0, n - 1)];
      float r = g.x * angleR; if (steps > 0) r = floor(g.x * float(steps)) / float(steps) * angleR;
      float a = radians(angle) + (r + G_turn(c.centre)) * TAU, co = abs(cos(a)), si = abs(sin(a));
      vec2 box = fit == 0 ? c.size : vec2(fit == 1 ? min(c.size.x, c.size.y) : fit == 2 ? max(c.size.x, c.size.y) : min(uRes.x, uRes.y));
      if (shrink) { vec2 e = vec2(co * box.x + si * box.y, si * box.x + co * box.y), k = box / e; box *= min(k.x, k.y); }
      box *= scale * mix(1., h.y, scaleR) * G_sizeMap(c.centre); if (min(box.x, box.y) < .01) return none;
      vec2 off = vec2(x, y) + (g.yz - .5) * pos; mat2 m = rot(-a); vec4 sum = vec4(0); vec3 rgb = vec3(0);
      // Patterns are often drawn much smaller than they are, so average 16 points per pixel.
      for (int i = 0; i < 16; i++) {
        vec2 p = (c.uv - .5) * c.size + (vec2(i & 3, i >> 2) + .5) / 4. - .5, d = m * p / box - off; vec4 s = none;
        if (tile || max(abs(d.x), abs(d.y)) <= .5) s = pattern(which, d + .5);
        sum += vec4(s.rgb * s.a, s.a);
      }
      if (sum.a < 1e-4) return none; rgb = sum.rgb / sum.a;
      if (holds > 0) { vec3 v = rgb * 2. - 1.; if (holds == 2) v.y = -v.y; v.xy = rot(a) * v.xy; if (holds == 2) v.y = -v.y; return vec4(normalize(v + vec3(0, 0, 1e-5)) * .5 + .5, sum.a / 16.); }
      if (!grey_ && hue > 0.) { float t = (j.x - .5) * TAU * hue; vec3 k = vec3(.57735); rgb = sat(rgb * cos(t) + cross(k, rgb) * sin(t) + k * dot(k, rgb) * (1. - cos(t))); }
      return vec4(rgb * mix(1., h.z, lum) * G_bright(c.centre), sum.a / 16.);
    }`,
  },
]

const GRID = 64

/**
 * Finds the connected regions of a mask, wrapping at the borders so tiling shapes stay whole. Each gets an id that
 * depends on where it is, so its random values stay the same when the picture is rendered at another size.
 * `data` holds four values per pixel, all 0 outside the regions:
 *   r, g  position inside the region's bounding box, 0 to 1
 *   b     box width - 1 in the low 13 bits, the low 11 bits of the id above them
 *   a     box height - 1 in the low 13 bits, the high 11 bits of the id above them
 * Each is a whole number under 2^24, so a 32-bit float stores it exactly. `size` holds the relative region size.
 */
export function islands(mask: Float32Array, w: number, h: number) {
  const n = w * h, label = new Int32Array(n), queue = new Int32Array(n)
  // Positions keep counting past the border, so a region that crosses it is measured in one piece.
  const ux = new Int32Array(n), uy = new Int32Array(n)
  const box: { x: number; y: number; w: number; h: number; area: number; id: number }[] = []
  const taken = new Int32Array(GRID * GRID)
  for (let row = h - 1; row >= 0; row--)
    for (let col = 0; col < w; col++) {
      const start = row * w + col
      if (label[start] || mask[start * 4] <= 0.5) continue
      const id = box.length + 1
      let head = 0, tail = 1, x0 = col, x1 = col, sumX = 0, sumY = 0, y0 = row, y1 = row, roundX = false, roundY = false
      queue[0] = start
      label[start] = id
      ux[start] = col
      uy[start] = row
      while (head < tail) {
        const i = queue[head++], x = i % w, y = (i - x) / w, px = ux[i], py = uy[i]
        sumX += px
        sumY += py
        if (px < x0) x0 = px
        if (px > x1) x1 = px
        if (py < y0) y0 = py
        if (py > y1) y1 = py
        for (let d = 0; d < 4; d++) {
          const j = d === 0 ? (x + 1 < w ? i + 1 : i + 1 - w) : d === 1 ? (x ? i - 1 : i - 1 + w) : d === 2 ? (y + 1 < h ? i + w : i + w - n) : y ? i - w : i - w + n
          const qx = px + (d === 0 ? 1 : d === 1 ? -1 : 0), qy = py + (d === 2 ? 1 : d === 3 ? -1 : 0)
          if (label[j] === id) {
            // Reaching the same pixel by two different counts means the region runs all the way round.
            if (ux[j] !== qx) roundX = true
            if (uy[j] !== qy) roundY = true
          }
          if (label[j] || mask[j * 4] <= 0.5) continue
          label[j] = id
          ux[j] = qx
          uy[j] = qy
          queue[tail++] = j
        }
      }
      // Such a region has no edge to measure from, so it uses the whole picture.
      const wideX = roundX || x1 - x0 >= w, wideY = roundY || y1 - y0 >= h
      // The average position hardly moves with resolution. Half a square of offset keeps regular patterns off the grid lines.
      const place = (sum: number, size: number) => { const p = (sum / tail + 0.5) / size + 0.5 / GRID; return Math.floor((p - Math.floor(p)) * GRID) }
      const cell = (wideX ? 0 : place(sumX, w)) + (wideY ? 0 : place(sumY, h)) * GRID
      // Regions in the same grid square take turns. Only pure static runs out of the 1023 turns and repeats an id.
      box.push({ id: 1 + cell + (taken[cell]++ % 1023) * GRID * GRID, x: wideX ? NaN : x0, y: wideY ? NaN : y0, w: wideX ? w : x1 - x0 + 1, h: wideY ? h : y1 - y0 + 1, area: tail })
    }
  let biggest = 1
  for (const b of box) biggest = Math.max(biggest, b.area)
  const data = new Float32Array(n * 4), size = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    if (!label[i]) continue
    const b = box[label[i] - 1], x = i % w
    data[i * 4] = ((Number.isNaN(b.x) ? x : ux[i] - b.x) + 0.5) / b.w
    data[i * 4 + 1] = ((Number.isNaN(b.y) ? (i - x) / w : uy[i] - b.y) + 0.5) / b.h
    data[i * 4 + 2] = (b.id & 2047) * 8192 + b.w - 1
    data[i * 4 + 3] = (b.id >> 11) * 8192 + b.h - 1
    size[i * 4] = Math.sqrt(b.area / biggest)
  }
  return { data, size, count: box.length }
}

/** The id `islands` gave the region at pixel `i`, or 0 outside every region. */
export const islandAt = (data: Float32Array, i: number) => Math.floor(data[i * 4 + 2] / 8192) + Math.floor(data[i * 4 + 3] / 8192) * 2048

/** Numbers regions 1, 2, 3 and so on from the top down, leaving out those whose longest side is under `least` of the picture. */
export function numberIslands(data: Float32Array, w: number, h: number, least: number, normalise: boolean) {
  const n = w * h, out = new Float32Array(n * 4), keep = new Set<number>(), ids = new Int32Array(n)
  for (let k = 0; k < n; k++) {
    const x = k % w, i = (h - 1 - (k - x) / w) * w + x, id = (ids[i] = islandAt(data, i))
    if (id && !keep.has(id) && Math.max(((data[i * 4 + 2] % 8192) + 1) / w, ((data[i * 4 + 3] % 8192) + 1) / h) >= least) keep.add(id)
  }
  const place = new Map([...keep].map((id, i) => [id, normalise ? (i + 1) / keep.size : i + 1]))
  for (let i = 0; i < n; i++) if (ids[i]) out[i * 4] = place.get(ids[i]) ?? 0
  return out
}
