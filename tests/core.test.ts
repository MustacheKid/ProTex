import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import sheet from '../src/assets/thumbs.json'
import { sampleCurve, sampleGradient } from '../src/engine/lut'
import { encodePng } from '../src/engine/png'
import { ease, evaluationOrder, frameTime, parseDoc, resolveParams, wouldCycle } from '../src/graph/doc'
import { EXAMPLES } from '../src/graph/examples'
import { NODES, defaults, searchNodes } from '../src/nodes'
import { islands } from '../src/nodes/filters'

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
  it('flood fill keeps a shape that crosses the border in one piece', () => {
    const w = 8, h = 4, mask = new Float32Array(w * h * 4)
    for (const [x, y] of [[0, 1], [7, 1], [6, 1], [3, 2]]) mask[(y * w + x) * 4] = 1
    const r = islands(mask, w, h), id = (x: number, y: number) => r.info[(y * w + x) * 4]
    expect(r.count).toBe(2)
    expect(id(0, 1)).toBe(id(6, 1))
    expect(id(3, 2)).not.toBe(id(0, 1))
    expect([6, 7, 0].map((x) => r.info[(w + x) * 4 + 1])).toEqual([0, 0.5, 1])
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
