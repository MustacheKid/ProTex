import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import sheet from '../src/assets/thumbs.json'
import { sampleCurve, sampleGradient } from '../src/engine/lut'
import { encodePng } from '../src/engine/png'
import { ease, evaluationOrder, frameTime, parseDoc, resolveParams, wouldCycle } from '../src/graph/doc'
import { EXAMPLES } from '../src/graph/examples'
import { NODES, defaults, portsFit, searchNodes } from '../src/nodes'
import { islandAt, islands, numberIslands } from '../src/nodes/flood'

const edge = (from: string, to: string, input = 'src') => ({ from, out: 'out', to, in: input })

describe('graph', () => {
  it('evaluates upstream nodes first, and only what the roots need', () => {
    const e = [edge('b', 'c'), edge('a', 'b')]
    expect(evaluationOrder(['c', 'b', 'a', 'x'], e, ['c'])).toEqual(['a', 'b', 'c'])
  })
  it('spots links that would make a loop', () => {
    const e = [edge('a', 'b'), edge('b', 'c')]
    expect(wouldCycle(e, 'c', 'a')).toBe(true)
    expect(wouldCycle(e, 'a', 'c')).toBe(false)
  })
  it('animates parameters and stops looping timelines one frame early', () => {
    const n = { type: 'blur', params: { radius: 0 }, anims: { radius: { to: 0.2, ease: 0 } } }
    expect(resolveParams(n, 0.5).radius).toBeCloseTo(0.1)
    const s = { width: 1, height: 1, frames: 4, fps: 24, loop: true }
    expect(frameTime(3, s)).toBe(0.75)
    expect(frameTime(3, { ...s, loop: false })).toBe(1)
    for (const k of [4, 5]) expect(ease(k, 0)).toBeCloseTo(ease(k, 1))
  })
})

describe('files', () => {
  it.each(EXAMPLES.map((x) => [x.name, x] as const))('%s survives saving and loading', (_, x) => {
    const d = x.build(), back = parseDoc(JSON.parse(JSON.stringify(d)))
    expect(back).toEqual(d)
    // Every example step must refer to real nodes, ports and settings.
    for (const n of d.nodes) expect(Object.keys(n.params).sort()).toEqual(Object.keys(defaults(n.type)).sort())
  })
  it('drops anything invalid instead of trusting it', () => {
    const d = parseDoc({
      app: 'protex', settings: { width: 1e9, frames: 'x' },
      nodes: [{ id: 'a', type: 'image', params: { url: 'https://example.com/x.png', fit: 99 } }, { id: 'b', type: 'nope' }, { id: 'c', type: 'blur' }],
      edges: [edge('a', 'c'), edge('c', 'c'), edge('b', 'c'), { from: 'a', out: 'zzz', to: 'c', in: 'src' }],
    })
    expect(d.nodes.map((n) => n.id)).toEqual(['a', 'c'])
    expect(d.nodes[0].params).toEqual({ url: '', fit: 0 })
    expect(d.edges).toEqual([edge('a', 'c')])
    expect(d.settings).toMatchObject({ width: 8192, frames: 32 })
    expect(() => parseDoc({ hello: 1 })).toThrow('not a ProTex')
  })
  it('converts slope blurs saved with the old intensity scale', () => {
    const n = { id: 'a', type: 'slopeblur', params: { intensity: 0.5, samples: 64, mode: 2 }, anims: { intensity: { to: -1, ease: 1 } } }
    const d = parseDoc({ app: 'protex', nodes: [n], edges: [] })
    expect(d.nodes[0].params).toEqual({ strength: -0.768, samples: 32, mode: 2 })
    expect(d.nodes[0].anims).toEqual({ strength: { to: 1.536, ease: 1 } })
    expect(parseDoc(d)).toEqual(d)
  })
})

describe('nodes', () => {
  it('have unique types, ports and settings', () => {
    expect(new Set(NODES.map((n) => n.type)).size).toBe(NODES.length)
    for (const n of NODES) for (const l of [n.inputs, n.outputs, n.params]) expect(new Set(l.map((x) => x.id)).size, n.type).toBe(l.length)
  })
  it('all have a menu thumbnail (if this fails, run `npm run thumbs`)', () => {
    expect(sheet.types).toEqual(NODES.map((n) => n.type))
  })
  it('are found by name first, then by keyword', () => {
    expect(searchNodes('blur')[0].type).toBe('blur')
    expect(searchNodes('worley')[0].type).toBe('voronoi')
  })
  it('link shape data only to the nodes that read it', () => {
    expect(portsFit('floodfill', 'data', 'floodgradient', 'fill')).toBe(true)
    expect(portsFit('floodfill', 'rand', 'floodgradient', 'fill')).toBe(false)
    expect(portsFit('floodfill', 'data', 'blur', 'src')).toBe(false)
    expect(portsFit('floodfill', 'nope', 'blur', 'src')).toBe(false)
  })
})

describe('flood fill', () => {
  const W = 8, H = 4
  const fill = (rows: string[]) => {
    const w = rows[0].length, h = rows.length, mask = new Float32Array(w * h * 4)
    // Drawn top row first, stored bottom row first.
    rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') mask[((h - 1 - y) * w + x) * 4] = 1 }))
    const r = islands(mask, w, h), at = (x: number, y: number) => (h - 1 - y) * w + x
    return { ...r, id: (x: number, y: number) => islandAt(r.data, at(x, y)), box: (x: number, y: number) => [2, 3].map((k) => (r.data[at(x, y) * 4 + k] % 8192) + 1), u: (x: number, y: number) => r.data[at(x, y) * 4] }
  }
  it('keeps a shape that crosses the border in one piece', () => {
    const r = fill(['........', '...#....', '#.....##', '........'])
    expect(r.count).toBe(2)
    expect(r.id(0, 2)).toBe(r.id(6, 2))
    expect(r.id(3, 1)).not.toBe(r.id(0, 2))
    expect(r.box(0, 2)).toEqual([3, 1])
    expect([6, 7, 0].map((x) => r.u(x, 2) * 3)).toEqual([0.5, 1.5, 2.5].map((v) => expect.closeTo(v)))
  })
  it('measures shapes wider than half the picture, and ones with no edge', () => {
    const r = fill(['.######.', '........', '########', '........'])
    expect(r.box(1, 0)).toEqual([6, 1])
    expect(r.u(6, 0)).toBeCloseTo(5.5 / 6)
    expect(r.box(0, 2)).toEqual([W, 1])
    expect(r.u(7, 2)).toBeCloseTo(7.5 / W)
  })
  it('numbers shapes from the top down, and can skip small ones', () => {
    const s = fill(['..#.....', '........', '.####...', '........']), all = numberIslands(s.data, W, H, 0, false), big = numberIslands(s.data, W, H, 0.3, false)
    expect([all[(3 * W + 2) * 4], all[(W + 2) * 4]]).toEqual([1, 2])
    expect([big[(3 * W + 2) * 4], big[(W + 2) * 4]]).toEqual([0, 1])
    expect(numberIslands(s.data, W, H, 0, true)[(3 * W + 2) * 4]).toBe(0.5)
  })
  it('stores more numbers than fit in one channel', () => {
    const w = 128, mask = new Float32Array(w * w * 4)
    for (let y = 0; y < w; y += 2) for (let x = 0; x < w; x += 2) mask[(y * w + x) * 4] = 1
    const r = islands(mask, w, w), ids = new Set<number>()
    for (let i = 0; i < w * w; i++) ids.add(islandAt(r.data, i))
    expect([r.count, ids.size]).toEqual([4096, 4097])
  })
  it('gives a shape the same id at every resolution', () => {
    const ids = [256, 512, 1024].map((w) => {
      const mask = new Float32Array(w * w * 4)
      // Bricks with rounded ends in offset rows, some of them crossing the border.
      for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
        const v = ((y + 0.5) / w) * 6, row = Math.floor(v), u = ((x + 0.5) / w) * 4 + (row % 2) / 2
        if (Math.hypot(Math.max(0, Math.abs((u % 1) - 0.5) - 0.2) * 1.5, (v % 1) - 0.5) < 0.38) mask[(y * w + x) * 4] = 1
      }
      const r = islands(mask, w, w), found = new Set<number>()
      for (let i = 0; i < w * w; i++) found.add(islandAt(r.data, i))
      return [...found].sort((a, b) => a - b)
    })
    expect(ids[0]).toHaveLength(25)
    expect(ids[1]).toEqual(ids[0])
    expect(ids[2]).toEqual(ids[0])
  })
})

describe('lookups', () => {
  it('curves pass through their points without overshooting', () => {
    const c = sampleCurve([[0, 0], [0.5, 0.9], [1, 1]], 101)
    expect(c[50]).toBeCloseTo(0.9)
    expect(Math.max(...c)).toBeLessThanOrEqual(1)
    for (let i = 1; i < 101; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1] - 1e-6)
  })
  it('gradients sort their stops', () => {
    const g = sampleGradient([{ t: 1, c: [1, 1, 1, 1] }, { t: 0, c: [0, 0, 0, 0] }], 3)
    expect([...g.slice(4, 8)]).toEqual([0.5, 0.5, 0.5, 0.5])
  })
})

describe('png', () => {
  it('writes 16-bit greyscale, top row first', () => {
    const data = new Float32Array([0, 0, 0, 1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 1, 2, 2, 2, 1])
    const png = Buffer.from(encodePng(data, 2, 2, 'gray', 16))
    expect([...png.subarray(0, 4)]).toEqual([137, 80, 78, 71])
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([2, 2, 16, 0])
    const raw = unzlibSync(png.subarray(41, 41 + png.readUInt32BE(33)))
    expect([...raw.slice(0, 5)]).toEqual([0, 128, 0, 255, 255])
    // The second row is stored as a difference from the first.
    expect((raw[6] + raw[1]) & 255).toBe(0)
    expect((raw[8] + raw[3]) & 255).toBe(255)
  })
})
