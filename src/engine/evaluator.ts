import { evaluationOrder, resolveParams, type DocEdge, type DocNode } from '../graph/doc'
import { NODE_MAP } from '../nodes'
import type { CurvePoint, GradientStop, NodeDef, Params, PassContext, Surface, SurfaceFormat, Vec3 } from '../nodes/types'
import { PRELUDE } from './glsl'
import type { GL } from './gl'
import { sampleCurve, sampleGradient } from './lut'

interface CacheEntry {
  key: string
  version: number
  out: Surface[]
  error?: string
}
const images = new Map<string, { bitmap: ImageBitmap | null; id: number }>()
let nextId = 1

/** Pictures are always embedded data URLs, so nothing is fetched. */
async function toBlob(url: string) {
  const comma = url.indexOf(',')
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type: url.slice(5, comma).split(';')[0] })
}

/** Decodes each picture once and calls `ready` when it can be drawn. */
function loadImage(url: string, ready: () => void) {
  let e = images.get(url)
  if (!e) {
    const entry = (e = { bitmap: null as ImageBitmap | null, id: nextId++ })
    images.set(url, entry)
    toBlob(url).then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'default' })).then((b) => {
      entry.bitmap = b
      ready()
    }).catch(() => undefined)
  }
  return e
}
export async function imagesReady(urls: string[]) {
  for (let i = 0; i < 200 && urls.some((u) => u && images.get(u) && !images.get(u)!.bitmap); i++) await new Promise((r) => setTimeout(r, 25))
}

export function buildFragment(def: NodeDef, body: string, params?: Params): string {
  const lines: string[] = []
  for (const i of def.inputs)
    lines.push(`uniform sampler2D i_${i.id}; uniform int k_${i.id}; uniform bool has_${i.id};
vec4 S_${i.id}(vec2 uv) { vec4 c = texture(i_${i.id}, uv); return k_${i.id} == 1 ? vec4(c.rrr, 1.0) : c; }
float G_${i.id}(vec2 uv) { vec4 c = texture(i_${i.id}, uv); return k_${i.id} == 1 ? c.r : luma(c.rgb); }`)
  for (const p of def.params) {
    const t = { float: 'float', int: 'int', seed: 'int', enum: 'int', bool: 'bool', color: 'vec3', curve: 'sampler2D', gradient: 'sampler2D', text: '', code: '', image: '' }[p.kind]
    if (t) lines.push(`uniform ${t} ${p.id};`)
  }
  let code = body
  if (body.includes('@CODE@')) code = body.replace('@CODE@', () => `#line 1\n${params?.code ?? ''}`)
  return `${PRELUDE}\n${lines.join('\n')}\n${def.common ?? ''}\n${code}\nvoid main() { fragColor = run(vUv); }`
}

/**
 * Renders a graph. A node is only redrawn when its settings, its inputs or the size changed,
 * so dragging one slider costs only the nodes downstream of it.
 */
export class Evaluator {
  private cache = new Map<string, CacheEntry>()
  private luts = new Map<string, WebGLTexture>()
  private constants = new Map<number, WebGLTexture>()
  onImageReady = () => {}

  constructor(private g: GL) {}

  get(id: string) {
    return this.cache.get(id)
  }

  run(nodes: Map<string, DocNode>, edges: DocEdge[], w: number, h: number, time: number, roots?: string[]): string[] {
    for (const [id, e] of this.cache)
      if (!nodes.has(id)) {
        e.out.forEach((s) => this.g.release(s))
        this.cache.delete(id)
      }
    const changed: string[] = []
    const incoming = new Map<string, DocEdge[]>()
    for (const e of edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e])
    for (const id of evaluationOrder([...nodes.keys()], edges, roots)) if (this.node(nodes.get(id)!, incoming.get(id) ?? [], w, h, time)) changed.push(id)
    return changed
  }

  private node(node: DocNode, links: DocEdge[], w: number, h: number, time: number): boolean {
    const def = NODE_MAP.get(node.type)!
    const params = resolveParams(node, time)
    const inputs = new Map<string, Surface>()
    const parts: unknown[] = [node.type, w, h]
    for (const l of links) {
      const c = this.cache.get(l.from)
      const i = NODE_MAP.get(this.typeOf.get(l.from) ?? '')?.outputs.findIndex((o) => o.id === l.out) ?? -1
      if (!c || i < 0 || !c.out[i]) continue
      inputs.set(l.in, c.out[i])
      parts.push(l.in, l.from, i, c.version)
    }
    this.typeOf.set(node.id, node.type)
    for (const p of def.params) {
      if (p.kind === 'image' && params[p.id]) {
        const e = loadImage(params[p.id] as string, () => this.onImageReady())
        parts.push(e.id, !!e.bitmap)
      } else parts.push(params[p.id])
    }
    const key = JSON.stringify(parts)
    const prev = this.cache.get(node.id)
    if (prev?.key === key) return false

    const color = def.inputs.some((i) => i.kind === 'any' && inputs.has(i.id) && inputs.get(i.id)!.format !== 'gray')
    const out = def.outputs.map((o, i) => {
      const format: SurfaceFormat = o.kind === 'data' ? 'float' : o.kind === 'gray' || (o.kind === 'auto' && !color) ? 'gray' : 'color'
      const old = prev?.out[i]
      if (old && old.format === format && old.w === w && old.h === h) return old
      if (old) this.g.release(old)
      return this.g.acquire(format, w, h)
    })
    const entry: CacheEntry = { key, version: nextId++, out }
    this.cache.set(node.id, entry)
    try {
      this.render(def, params, inputs, out, w, h, time)
    } catch (e) {
      entry.error = e instanceof Error ? e.message : String(e)
    }
    return true
  }
  private typeOf = new Map<string, string>()

  private render(def: NodeDef, params: Params, inputs: Map<string, Surface>, out: Surface[], w: number, h: number, time: number) {
    const { g } = this
    const { gl } = g
    const temps: Surface[] = []
    const uploads: Surface[] = []
    const draw = (body: string, target: Surface, a?: Surface, b?: Surface, p: number[] = [0, 0, 0, 0]) => {
      const prog = g.program(buildFragment(def, body, params))
      gl.useProgram(prog.handle)
      let unit = 0
      gl.uniform2f(prog.loc('uRes'), target.w, target.h)
      gl.uniform1f(prog.loc('uTime'), time)
      gl.uniform1i(prog.loc('uOut'), Math.max(0, out.indexOf(target)))
      gl.uniform4f(prog.loc('uP'), p[0], p[1], p[2], p[3])
      // Unused samplers still need a texture that is not the render target.
      g.bindTexture(prog, 'tA', unit++, a?.tex ?? this.constant(0))
      g.bindTexture(prog, 'tB', unit++, b?.tex ?? this.constant(0))
      for (const i of def.inputs) {
        const s = inputs.get(i.id)
        g.bindTexture(prog, `i_${i.id}`, unit++, s?.tex ?? this.constant(i.fallback))
        gl.uniform1i(prog.loc(`k_${i.id}`), !s || s.format === 'gray' ? 1 : 0)
        gl.uniform1i(prog.loc(`has_${i.id}`), s ? 1 : 0)
      }
      for (const d of def.params) {
        const v = params[d.id], loc = prog.loc(d.id)
        if (!loc) continue
        if (d.kind === 'float') gl.uniform1f(loc, v as number)
        else if (d.kind === 'int' || d.kind === 'seed' || d.kind === 'enum') gl.uniform1i(loc, Math.round(v as number))
        else if (d.kind === 'bool') gl.uniform1i(loc, v ? 1 : 0)
        else if (d.kind === 'color') gl.uniform3fv(loc, v as Vec3)
        else if (d.kind === 'curve' || d.kind === 'gradient') g.bindTexture(prog, d.id, unit++, this.lut(d.kind, v as CurvePoint[] | GradientStop[]))
      }
      g.fullscreen(target, target.w, target.h)
    }
    if (def.frag) {
      out.forEach((o) => draw(def.frag!, o))
      return
    }
    const upload = (format: SurfaceFormat, tw: number, th: number, fill: () => void) => {
      const tex = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      fill()
      const f = format === 'float' ? gl.NEAREST : gl.LINEAR
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f)
      const s: Surface = { tex, fbo: gl.createFramebuffer()!, w: tw, h: th, format }
      uploads.push(s)
      return s
    }
    const ctx: PassContext = {
      w, h, params, out,
      input: (id) => inputs.get(id)!,
      temp: (format, tw = w, th = h) => {
        const s = g.acquire(format, tw, th)
        temps.push(s)
        return s
      },
      draw: (name, target, o) => draw(def.shaders![name], target, o?.a, o?.b, o?.p),
      read: (s) => g.read(s),
      uploadFloat: (data, tw, th) => upload('float', tw, th, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, tw, th, 0, gl.RGBA, gl.FLOAT, data)),
      uploadImage: (src, tw, th) =>
        upload('color', tw, th, () => {
          // ImageBitmaps arrive already flipped. Everything else is flipped here.
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !(src instanceof ImageBitmap))
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src)
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
          // Mipmaps keep a large photo clean when it is drawn smaller.
          gl.generateMipmap(gl.TEXTURE_2D)
        }),
      image: (url) => images.get(url)?.bitmap ?? null,
    }
    try {
      def.passes!(ctx)
    } finally {
      temps.forEach((t) => g.release(t))
      uploads.forEach((t) => g.destroy(t))
    }
  }

  private constant(v: number) {
    let t = this.constants.get(v)
    if (!t) {
      t = this.dataTexture(1, new Float32Array([v, v, v, 1]))
      this.constants.set(v, t)
    }
    return t
  }

  private lut(kind: 'curve' | 'gradient', v: CurvePoint[] | GradientStop[]) {
    const key = kind + JSON.stringify(v)
    const hit = this.luts.get(key)
    if (hit) return hit
    let data: Float32Array
    if (kind === 'gradient') data = sampleGradient(v as GradientStop[])
    else {
      const c = sampleCurve(v as CurvePoint[])
      data = new Float32Array(256 * 4)
      c.forEach((y, i) => data.fill(y, i * 4, i * 4 + 4))
    }
    if (this.luts.size > 64) {
      const [old, tex] = this.luts.entries().next().value!
      this.g.gl.deleteTexture(tex)
      this.luts.delete(old)
    }
    const tex = this.dataTexture(data.length / 4, data)
    this.luts.set(key, tex)
    return tex
  }

  private dataTexture(w: number, data: Float32Array) {
    const { gl } = this.g
    const tex = gl.createTexture()!
    // A spare unit, so creating this mid-draw cannot disturb textures that are already bound.
    gl.activeTexture(gl.TEXTURE15)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, 1, 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    return tex
  }

  /** Frees everything this evaluator holds. Used by the exporter, which renders at its own size. */
  dispose() {
    for (const e of this.cache.values()) e.out.forEach((s) => this.g.destroy(s))
    for (const t of [...this.luts.values(), ...this.constants.values()]) this.g.gl.deleteTexture(t)
    this.cache.clear()
    this.luts.clear()
    this.constants.clear()
  }
}
