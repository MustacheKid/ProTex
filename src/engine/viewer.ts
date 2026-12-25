import type { Surface } from '../nodes/types'
import type { Usage } from '../nodes/filters'
import type { GL } from './gl'
import { PRELUDE } from './glsl'
import { buildMesh, type MeshKind } from './mesh'

export interface View2D {
  zoom: number
  x: number
  y: number
  tile: boolean
  channel: number
}
export interface View3D {
  mesh: MeshKind | 'sprite'
  yaw: number
  pitch: number
  dist: number
  light: number
  displace: number
  tile: number
  exposure: number
}

const FLAT = `${PRELUDE}
uniform int gray; uniform vec4 rect; uniform bool tile; uniform int channel; uniform float samples; uniform float checkSize;
void main() {
  vec2 uv = (vUv * uRes - rect.xy) / rect.zw;
  vec4 bg = vec4(vec3(.105), 1.);
  if (!tile && (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) > 1.)) { fragColor = bg; return; }
  vec4 c = vec4(0); int n = int(samples);
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) c += texture(tA, uv + (vec2(x, y) + .5 - samples * .5) / samples / rect.zw);
  c /= samples * samples;
  if (gray == 1) c = vec4(c.rrr, 1.);
  if (channel > 0) c = vec4(vec3(c[channel - 1]), 1.);
  vec2 k = floor(gl_FragCoord.xy / checkSize); vec3 chk = vec3(mod(k.x + k.y, 2.) < .5 ? .2 : .27);
  fragColor = vec4(mix(chk, c.rgb, sat(c.a)), 1.);
}`

const MESH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec3 tan_; layout(location=3) in vec2 uv0;
uniform mat4 vp; uniform sampler2D tHeight; uniform bool hasHeight; uniform float displace; uniform float tiling;
out vec3 vPos; out vec3 vN; out vec3 vT; out vec2 vUv;
void main() {
  vUv = uv0 * tiling; vec3 p = pos;
  if (hasHeight) {
    // The mesh is coarser than the texture, so average a small area to avoid spikes.
    float h = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) h += textureLod(tHeight, vUv + vec2(x, y) / 420., 0.).r;
    p += nrm * (h / 9. - .5) * displace;
  }
  vPos = p; vN = nrm; vT = tan_; gl_Position = vp * vec4(p, 1.);
}`

const MESH_FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 vPos; in vec3 vN; in vec3 vT; in vec2 vUv; out vec4 o;
uniform vec3 eye; uniform float light; uniform float exposure; uniform float displace;
uniform sampler2D tBase, tNormal, tRough, tMetal, tAo, tEmis, tHeight; uniform bool hasNormal, hasHeight, hasOpacity; uniform sampler2D tOpacity;
uniform bvec4 grayMap; /* base, emissive, normal format flip, unused */
const float PI = 3.14159265;
vec3 lin(vec3 c) { return pow(max(c, 0.), vec3(2.2)); }
vec3 tex3(sampler2D t, bool g) { vec4 c = texture(t, vUv); return g ? c.rrr : c.rgb; }
/* A small photo studio: soft overhead light, a cool side panel and a warm floor. */
vec3 studio(vec3 d, float r) {
  float w = mix(.03, .7, r); vec3 c = mix(vec3(.10, .095, .09), vec3(.30, .32, .35), smoothstep(-.6 - r, .9 + r, d.y));
  float a = light; vec3 k = normalize(vec3(sin(a) * .8, .75, cos(a) * .8)), s = normalize(vec3(sin(a + 2.3), .25, cos(a + 2.3)));
  float soft = 1. / (1. + 6. * r);
  c += vec3(4.6, 4.4, 4.1) * smoothstep(.9 - w, .9 + w * .45, dot(d, k)) * mix(.35, 1., soft);
  c += vec3(1.1, 1.45, 1.9) * smoothstep(.9 - w, .9 + w * .45, dot(d, s)) * mix(.35, 1., soft);
  return c;
}
void main() {
  if (hasOpacity && texture(tOpacity, vUv).r < .5) discard;
  vec3 N = normalize(vN), T = normalize(vT - N * dot(N, vT)), B = cross(N, T);
  if (!gl_FrontFacing) N = -N;
  vec3 tn = vec3(0, 0, 1);
  if (hasNormal) { tn = texture(tNormal, vUv).rgb * 2. - 1.; if (grayMap.z) tn.y = -tn.y; }
  else if (hasHeight) { vec2 e = 1.5 / vec2(textureSize(tHeight, 0)); tn = normalize(vec3(-vec2(texture(tHeight, vUv + vec2(e.x, 0)).r - texture(tHeight, vUv - vec2(e.x, 0)).r, texture(tHeight, vUv + vec2(0, e.y)).r - texture(tHeight, vUv - vec2(0, e.y)).r) / (2. * e) * .05, 1)); }
  vec3 n = normalize(T * tn.x + B * tn.y + N * max(tn.z, .05)), V = normalize(eye - vPos), R = reflect(-V, n);
  vec3 base = lin(tex3(tBase, grayMap.x)); float rough = clamp(texture(tRough, vUv).r, .04, 1.), metal = clamp(texture(tMetal, vUv).r, 0., 1.), ao = texture(tAo, vUv).r;
  vec3 F0 = mix(vec3(.04), base, metal); float nv = max(dot(n, V), 1e-3);
  vec3 L = normalize(vec3(sin(light) * .8, .75, cos(light) * .8)), H = normalize(L + V);
  float nl = max(dot(n, L), 0.), nh = max(dot(n, H), 0.), a = rough * rough, a2 = a * a;
  float D = a2 / (PI * pow(nh * nh * (a2 - 1.) + 1., 2.)), k = (rough + 1.) * (rough + 1.) / 8.; float G = 1. / ((nv * (1. - k) + k) * (nl * (1. - k) + k));
  vec3 F = F0 + (1. - F0) * pow(1. - max(dot(H, V), 0.), 5.);
  vec3 direct = ((1. - F) * (1. - metal) * base / PI + min(D * G * .25, 40.) * F) * nl * 3.2 * mix(1., ao, .5);
  vec3 Fe = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.); float horizon = clamp(1. + dot(R, N), 0., 1.);
  vec3 ambient = studio(n, 1.) * (1. - Fe) * (1. - metal) * base * ao * .75 + studio(R, rough) * Fe * mix(ao, 1., .2) * horizon * horizon * (1. - .45 * rough);
  vec3 c = (direct + ambient) * exposure + lin(tex3(tEmis, grayMap.y)) * 3.;
  c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
  o = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);
}`

/* Additive sprite, the way most effects are drawn in a game. */
const SPRITE = `${PRELUDE}
uniform int gray; uniform vec4 rect; uniform float exposure;
void main() {
  vec2 uv = (vUv * uRes - rect.xy) / rect.zw; vec2 q = vUv - .5;
  vec3 bg = mix(vec3(.075, .08, .09), vec3(.03), smoothstep(.1, .8, length(q)));
  if (min(uv.x, uv.y) >= 0. && max(uv.x, uv.y) <= 1.) { vec4 c = texture(tA, uv); if (gray == 1) c = vec4(c.rrr, 1.); bg += c.rgb * c.a * exposure; }
  fragColor = vec4(bg, 1.);
}`

function viewProjection(eye: number[], aspect: number): Float32Array {
  const len = Math.hypot(eye[0], eye[1], eye[2]), z = eye.map((v) => v / len)
  const xl = Math.hypot(z[2], z[0]) || 1, x = [z[2] / xl, 0, -z[0] / xl]
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  const f = 1 / Math.tan(0.3), near = 0.05, far = 30, fx = aspect < 1 ? f : f / aspect, fy = aspect < 1 ? f * aspect : f
  const A = (far + near) / (near - far), B = (2 * far * near) / (near - far)
  const row = (v: number[]) => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2])
  const m = new Float32Array(16)
  for (let i = 0; i < 3; i++) {
    m[i * 4] = x[i] * fx
    m[i * 4 + 1] = y[i] * fy
    m[i * 4 + 2] = z[i] * A
    m[i * 4 + 3] = -z[i]
  }
  m[12] = row(x) * fx
  m[13] = row(y) * fy
  m[14] = row(z) * A + B
  m[15] = -row(z)
  return m
}

/** Draws evaluated textures to the screen: node thumbnails, the flat view and the lit 3D view. */
export class Viewer {
  private meshes = new Map<MeshKind, { vao: WebGLVertexArrayObject; count: number }>()
  private flat = new Map<string, WebGLTexture>()
  constructor(private g: GL) {}

  thumb(s: Surface, ctx: CanvasRenderingContext2D) {
    const n = ctx.canvas.width
    const k = Math.min(1, s.w / s.h), j = Math.min(1, s.h / s.w)
    this.drawFlat(s, n, n, [(n * (1 - k)) / 2, (n * (1 - j)) / 2, n * k, n * j], false, 0, Math.min(6, Math.max(1, Math.round(Math.max(s.w, s.h) / n))))
    this.g.present(ctx, n, n)
  }

  view2D(s: Surface, ctx: CanvasRenderingContext2D, v: View2D, dpr: number) {
    const { width: w, height: h } = ctx.canvas
    this.g.fitCanvas(w, h)
    const r = this.rect(s, w, h, v, dpr)
    this.drawFlat(s, w, h, r, v.tile, v.channel, Math.min(6, Math.max(1, Math.ceil(s.w / r[2]))), 8 * dpr)
    this.g.present(ctx, w, h)
  }

  rect(s: { w: number; h: number }, w: number, h: number, v: View2D, dpr: number): [number, number, number, number] {
    const fit = Math.min(w / s.w, h / s.h) * 0.94 * v.zoom, rw = s.w * fit, rh = s.h * fit
    return [(w - rw) / 2 + v.x * dpr, (h - rh) / 2 - v.y * dpr, rw, rh]
  }

  private drawFlat(s: Surface, w: number, h: number, rect: number[], tile: boolean, channel: number, samples: number, check = 8) {
    const { gl } = this.g
    this.g.fitCanvas(w, h)
    const p = this.g.program(FLAT)
    gl.useProgram(p.handle)
    gl.uniform2f(p.loc('uRes'), w, h)
    gl.uniform4f(p.loc('rect'), rect[0], rect[1], rect[2], rect[3])
    gl.uniform1i(p.loc('gray'), s.format === 'gray' ? 1 : 0)
    gl.uniform1i(p.loc('tile'), tile ? 1 : 0)
    gl.uniform1i(p.loc('channel'), channel)
    gl.uniform1f(p.loc('samples'), samples)
    gl.uniform1f(p.loc('checkSize'), check)
    this.g.bindTexture(p, 'tA', 0, s.tex)
    this.g.fullscreen(null, w, h)
  }

  view3D(maps: Partial<Record<Usage, Surface>>, ctx: CanvasRenderingContext2D, v: View3D, normalFlip: boolean) {
    const { g } = this
    const { gl } = g
    const { width: w, height: h } = ctx.canvas
    g.fitCanvas(w, h)
    if (v.mesh === 'sprite') {
      const s = maps.emissive ?? maps.basecolor ?? maps.other
      const p = g.program(SPRITE)
      gl.useProgram(p.handle)
      const n = Math.min(w, h) * 0.9 * (3.6 / v.dist), asp = s ? s.w / s.h : 1, sw = n * Math.min(1, asp), sh = n * Math.min(1, 1 / asp)
      gl.uniform2f(p.loc('uRes'), w, h)
      gl.uniform4f(p.loc('rect'), (w - sw) / 2, (h - sh) / 2, sw, sh)
      gl.uniform1i(p.loc('gray'), s?.format === 'gray' ? 1 : 0)
      gl.uniform1f(p.loc('exposure'), v.exposure)
      g.bindTexture(p, 'tA', 0, s?.tex ?? this.constant('black', [0, 0, 0, 0]))
      g.fullscreen(null, w, h)
      g.present(ctx, w, h)
      return
    }
    const mesh = this.mesh(v.mesh), p = g.program(MESH_FS, MESH_VS)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, w, h)
    gl.clearColor(0.105, 0.105, 0.105, 1)
    gl.enable(gl.DEPTH_TEST)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.useProgram(p.handle)
    const eye = [Math.sin(v.yaw) * Math.cos(v.pitch) * v.dist, Math.sin(v.pitch) * v.dist, Math.cos(v.yaw) * Math.cos(v.pitch) * v.dist]
    gl.uniformMatrix4fv(p.loc('vp'), false, viewProjection(eye, w / h))
    gl.uniform3fv(p.loc('eye'), eye)
    gl.uniform1f(p.loc('light'), v.light)
    gl.uniform1f(p.loc('exposure'), v.exposure)
    gl.uniform1f(p.loc('displace'), v.displace)
    gl.uniform1f(p.loc('tiling'), v.tile)
    gl.uniform1i(p.loc('hasNormal'), maps.normal ? 1 : 0)
    gl.uniform1i(p.loc('hasHeight'), maps.height ? 1 : 0)
    gl.uniform1i(p.loc('hasOpacity'), maps.opacity ? 1 : 0)
    gl.uniform4i(p.loc('grayMap'), maps.basecolor?.format === 'color' ? 0 : 1, maps.emissive?.format === 'color' ? 0 : 1, normalFlip ? 1 : 0, 0)
    const bind = (name: string, unit: number, s: Surface | undefined, fallback: number) => g.bindTexture(p, name, unit, s?.tex ?? this.constant(String(fallback), [fallback, fallback, fallback, 1]))
    bind('tBase', 0, maps.basecolor, 0.62)
    bind('tNormal', 1, maps.normal, 0.5)
    bind('tRough', 2, maps.roughness, 0.55)
    bind('tMetal', 3, maps.metallic, 0)
    bind('tAo', 4, maps.ao, 1)
    bind('tEmis', 5, maps.emissive, 0)
    bind('tHeight', 6, maps.height, 0.5)
    bind('tOpacity', 7, maps.opacity, 1)
    gl.bindVertexArray(mesh.vao)
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0)
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.DEPTH_TEST)
    g.present(ctx, w, h)
  }

  private constant(key: string, v: number[]) {
    let t = this.flat.get(key)
    if (!t) {
      const { gl } = this.g
      t = gl.createTexture()!
      // A spare unit, so creating this mid-draw cannot disturb textures that are already bound.
      gl.activeTexture(gl.TEXTURE15)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(v.map((x) => Math.round(x * 255))))
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      this.flat.set(key, t)
    }
    return t
  }

  private mesh(kind: MeshKind) {
    let m = this.meshes.get(kind)
    if (!m) {
      const { gl } = this.g, d = buildMesh(kind), vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, d.vertices, gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.indices, gl.STATIC_DRAW)
      ;[3, 3, 3, 2].forEach((n, i) => {
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, [0, 12, 24, 36][i])
      })
      m = { vao, count: d.indices.length }
      this.meshes.set(kind, m)
    }
    return m
  }
}
