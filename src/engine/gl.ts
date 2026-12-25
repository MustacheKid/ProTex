import type { Surface, SurfaceFormat } from '../nodes/types'
import { VERTEX } from './glsl'

export class ShaderError extends Error {}

export interface Program {
  handle: WebGLProgram
  loc(name: string): WebGLUniformLocation | null
}

/** Thin WebGL2 wrapper: programs, float render targets with pooling, and readback. */
export class GL {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  readonly maxSize: number
  private programs = new Map<string, Program>()
  private pool = new Map<string, Surface[]>()
  private vao: WebGLVertexArrayObject
  private grayFormat: [number, number]

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.canvas.height = 512
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    if (!gl) throw new Error('WebGL 2 is not available in this browser.')
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This GPU cannot render to float textures, which ProTex needs.')
    // 32-bit greyscale keeps normals from height maps free of stair-stepping.
    const linear32 = gl.getExtension('OES_texture_float_linear')
    this.grayFormat = linear32 ? [gl.R32F, gl.FLOAT] : [gl.R16F, gl.HALF_FLOAT]
    this.gl = gl
    this.maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    this.vao = gl.createVertexArray()!
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  }

  program(fragment: string, vertex = VERTEX): Program {
    const key = vertex === VERTEX ? fragment : vertex + fragment
    const hit = this.programs.get(key)
    if (hit) return hit
    const { gl } = this
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const vs = compile(gl.VERTEX_SHADER, vertex)
    const fs = compile(gl.FRAGMENT_SHADER, fragment)
    const handle = gl.createProgram()!
    gl.attachShader(handle, vs)
    gl.attachShader(handle, fs)
    gl.linkProgram(handle)
    const ok = gl.getProgramParameter(handle, gl.LINK_STATUS)
    const log = ok ? '' : gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(handle) || 'Shader failed to compile'
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!ok) {
      gl.deleteProgram(handle)
      throw new ShaderError(log)
    }
    const locs = new Map<string, WebGLUniformLocation | null>()
    const program: Program = {
      handle,
      loc(name) {
        if (!locs.has(name)) locs.set(name, gl.getUniformLocation(handle, name))
        return locs.get(name)!
      },
    }
    this.programs.set(key, program)
    return program
  }

  acquire(format: SurfaceFormat, w: number, h: number): Surface {
    const free = this.pool.get(`${format}:${w}x${h}`)?.pop()
    if (free) return free
    const { gl } = this
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    if (format === 'gray') gl.texImage2D(gl.TEXTURE_2D, 0, this.grayFormat[0], w, h, 0, gl.RED, this.grayFormat[1], null)
    else if (format === 'color') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null)
    const filter = format === 'float' ? gl.NEAREST : gl.LINEAR
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fbo, w, h, format }
  }

  release(s: Surface) {
    const key = `${s.format}:${s.w}x${s.h}`
    const list = this.pool.get(key) ?? []
    // Keep a few spares per size and free the rest, so changing resolution does not hoard memory.
    if (list.length < 6) this.pool.set(key, [...list, s])
    else this.destroy(s)
  }

  destroy(s: Surface) {
    this.gl.deleteFramebuffer(s.fbo)
    this.gl.deleteTexture(s.tex)
  }

  drainPool() {
    for (const list of this.pool.values()) list.forEach((s) => this.destroy(s))
    this.pool.clear()
  }

  bindTexture(p: Program, name: string, unit: number, tex: WebGLTexture) {
    const loc = p.loc(name)
    if (!loc) return
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(loc, unit)
  }

  /** Fills the target (or a corner of the canvas when target is null) with the current program. */
  fullscreen(target: Surface | null, w: number, h: number) {
    const { gl } = this
    gl.bindVertexArray(this.vao)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null)
    gl.viewport(0, 0, w, h)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /** Grows the shared canvas when needed. It never shrinks, because resizing is slow. */
  fitCanvas(w: number, h: number) {
    if (this.canvas.width < w) this.canvas.width = w
    if (this.canvas.height < h) this.canvas.height = h
  }

  /** Copies the bottom-left w×h of the shared canvas into a visible 2D canvas. */
  present(ctx: CanvasRenderingContext2D, w: number, h: number) {
    ctx.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  /** RGBA floats, bottom row first. Greyscale surfaces are expanded to RGB with alpha 1. */
  read(s: Surface): Float32Array {
    const { gl } = this
    const data = new Float32Array(s.w * s.h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo)
    gl.readPixels(0, 0, s.w, s.h, gl.RGBA, gl.FLOAT, data)
    if (s.format === 'gray') for (let i = 0; i < data.length; i += 4) data[i + 1] = data[i + 2] = data[i]
    return data
  }
}
