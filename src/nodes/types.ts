export type Vec3 = [number, number, number]
export type CurvePoint = [number, number]
export interface GradientStop {
  t: number
  c: [number, number, number, number]
}
export type ParamValue = number | boolean | string | Vec3 | CurvePoint[] | GradientStop[]
export type Params = Record<string, ParamValue>

interface ParamBase {
  id: string
  label: string
  /** Hide the control unless this returns true. `linked` holds the ids of the connected inputs. */
  showIf?: (p: Params, linked: Set<string>) => boolean
}
export type ParamDef = ParamBase &
  (
    | { kind: 'float'; default: number; min: number; max: number; step?: number }
    | { kind: 'int'; default: number; min: number; max: number }
    | { kind: 'seed'; default: number }
    | { kind: 'bool'; default: boolean }
    | { kind: 'enum'; default: number; options: string[] }
    | { kind: 'color'; default: Vec3 }
    | { kind: 'curve'; default: CurvePoint[] }
    | { kind: 'gradient'; default: GradientStop[] }
    | { kind: 'text'; default: string }
    | { kind: 'code'; default: string }
    | { kind: 'image'; default: string }
  )

/** `gray` inputs convert colour to luminance. `any` inputs keep whatever arrives. `data` ports only link to each other. */
export interface InputDef {
  id: string
  label: string
  kind: 'gray' | 'any' | 'data'
  /** Value used while nothing is connected. */
  fallback: number
}
/** `auto` outputs are colour when any connected `any` input is colour, otherwise greyscale. `data` outputs are unfiltered 32-bit floats. */
export interface OutputDef {
  id: string
  label: string
  kind: 'gray' | 'color' | 'auto' | 'data'
  /** Which material map this is, as an index into `USAGE_KEYS`. */
  usage?: number
}

export type Category = 'Noise' | 'Pattern' | 'Input' | 'Adjust' | 'Filter' | 'Flood fill' | 'Warp' | 'VFX' | 'Material' | 'Output'

/** What a multi-pass node can do. See `evaluator.ts` for the implementation. */
export interface PassContext {
  w: number
  h: number
  params: Params
  out: Surface[]
  input(id: string): Surface
  /** A scratch surface, returned to the pool when the node finishes. */
  temp(format: SurfaceFormat, w?: number, h?: number): Surface
  draw(shader: string, target: Surface, opts?: { a?: Surface; b?: Surface; p?: [number, number, number, number] }): void
  read(s: Surface): Float32Array
  uploadFloat(data: Float32Array, w: number, h: number): Surface
  uploadImage(src: TexImageSource, w: number, h: number): Surface
  /** Returns a decoded image, or null while it is still loading. */
  image(url: string): ImageBitmap | null
}
export type SurfaceFormat = 'gray' | 'color' | 'float'
export interface Surface {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
  format: SurfaceFormat
}

export interface NodeDef {
  type: string
  label: string
  category: Category
  description: string
  keywords?: string
  inputs: InputDef[]
  outputs: OutputDef[]
  params: ParamDef[]
  /** GLSL helpers shared by all of this node's shaders. */
  common?: string
  /** Fragment body defining `vec4 run(vec2 uv)`. `uOut` is the output index. */
  frag?: string
  /** Named fragment bodies for multi-pass nodes, driven by `passes`. */
  shaders?: Record<string, string>
  passes?: (ctx: PassContext) => void
}

// Short constructors keep the node library readable.
export const float = (id: string, label: string, def: number, min: number, max: number, showIf?: ParamBase['showIf']): ParamDef => ({ kind: 'float', id, label, default: def, min, max, showIf })
export const int = (id: string, label: string, def: number, min: number, max: number, showIf?: ParamBase['showIf']): ParamDef => ({ kind: 'int', id, label, default: def, min, max, showIf })
export const bool = (id: string, label: string, def: boolean, showIf?: ParamBase['showIf']): ParamDef => ({ kind: 'bool', id, label, default: def, showIf })
export const choice = (id: string, label: string, options: string[], def = 0, showIf?: ParamBase['showIf']): ParamDef => ({ kind: 'enum', id, label, options, default: def, showIf })
export const color = (id: string, label: string, def: Vec3, showIf?: ParamBase['showIf']): ParamDef => ({ kind: 'color', id, label, default: def, showIf })
export const seed = (): ParamDef => ({ kind: 'seed', id: 'seed', label: 'Seed', default: 1 })
export const gray = (id: string, label: string, fallback = 0): InputDef => ({ id, label, kind: 'gray', fallback })
export const any = (id: string, label: string, fallback = 0): InputDef => ({ id, label, kind: 'any', fallback })
export const outGray: OutputDef[] = [{ id: 'out', label: 'Output', kind: 'gray' }]
export const outColor: OutputDef[] = [{ id: 'out', label: 'Output', kind: 'color' }]
export const outAuto: OutputDef[] = [{ id: 'out', label: 'Output', kind: 'auto' }]
