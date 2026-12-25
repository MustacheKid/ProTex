/** Shared by every fragment shader. All noise is periodic, so generators tile by construction. */
export const PRELUDE = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uTime;
uniform int uOut;
uniform sampler2D tA;
uniform sampler2D tB;
uniform vec4 uP;
#define PI 3.14159265359
#define TAU 6.28318530718

uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(ivec3 p) { return vec3(pcg(uvec3(p))) / 4294967295.0; }
int wrapi(int a, int n) { return ((a % n) + n) % n; }
ivec2 wrapi(ivec2 a, ivec2 n) { return ((a % n) + n) % n; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float sat(float x) { return clamp(x, 0.0, 1.0); }
vec3 sat(vec3 x) { return clamp(x, 0.0, 1.0); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec2 wrapDelta(vec2 d) { return fract(d + 0.5) - 0.5; }
vec4 grey(float v) { return vec4(v, v, v, 1.0); }

vec3 gradAt(ivec3 c, ivec3 per, int seed) {
  ivec3 w = ivec3(wrapi(c.xy, per.xy), wrapi(c.z, per.z));
  return normalize(hash3(ivec3(w.x, w.y, w.z + seed * 131)) * 2.0 - 1.0 + 1e-5);
}
float perlin(vec3 p, ivec3 per, int seed) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n[8];
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    n[k] = dot(gradAt(i + o, per, seed), f - vec3(o));
  }
  return mix(mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y),
             mix(mix(n[4], n[5], u.x), mix(n[6], n[7], u.x), u.y), u.z) * 1.4;
}
float valueNoise(vec3 p, ivec3 per, int seed) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n[8];
  for (int k = 0; k < 8; k++) {
    ivec3 c = i + ivec3(k & 1, (k >> 1) & 1, k >> 2);
    n[k] = hash3(ivec3(wrapi(c.xy, per.xy), wrapi(c.z, per.z) + seed * 131)).x;
  }
  return (mix(mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y),
              mix(mix(n[4], n[5], u.x), mix(n[6], n[7], u.x), u.y), u.z)) * 2.0 - 1.0;
}
/* mode: 0 smooth, 1 billow, 2 ridged. evo loops every whole unit. Returns about 0..1. */
float fbm(vec2 uv, ivec2 scale, int octaves, float gain, float evo, int seed, int basis, int mode) {
  float sum = 0.0, amp = 1.0, total = 0.0;
  ivec2 per = max(scale, ivec2(1));
  for (int o = 0; o < octaves; o++) {
    int zp = 3 + o;
    vec3 p = vec3(uv * vec2(per), evo * float(zp));
    float n = basis == 0 ? perlin(p, ivec3(per, zp), seed + o * 17) : valueNoise(p, ivec3(per, zp), seed + o * 17);
    if (mode == 1) n = abs(n) * 2.0 - 1.0;
    if (mode == 2) { n = 1.0 - abs(n); n = n * n * 2.0 - 1.0; }
    sum += n * amp; total += amp; amp *= gain; per *= 2;
  }
  return 0.5 + 0.5 * sum / total * (mode == 0 ? 1.5 : 1.0);
}
`

export const VERTEX = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`
