import { BLUR } from './generators'
import { any, bool, choice, color, float, gray, int, outAuto, outColor, outGray, seed, type InputDef, type NodeDef, type Vec3 } from './types'

const src: InputDef[] = [any('src', 'Image')]
const SLOPE = `vec2 slope_(vec2 uv) { float e = 1.5 / 512.; return vec2(G_map(uv + vec2(e, 0)) - G_map(uv - vec2(e, 0)), G_map(uv + vec2(0, e)) - G_map(uv - vec2(0, e))) / (2. * e); }`

export const ADJUST: NodeDef[] = [
  {
    type: 'blend', label: 'Blend', category: 'Adjust', keywords: 'mix multiply add screen overlay composite layer',
    description: 'Combines two images, optionally through a mask.',
    inputs: [any('fg', 'Foreground'), any('bg', 'Background'), gray('mask', 'Mask', 1)], outputs: outAuto,
    params: [choice('mode', 'Mode', ['Normal', 'Multiply', 'Add', 'Subtract', 'Screen', 'Overlay', 'Lighten', 'Darken', 'Difference', 'Divide', 'Soft light', 'Add and subtract']), float('opacity', 'Opacity', 1, 0, 1), bool('clip_', 'Clamp to 0–1', true)],
    frag: `vec4 run(vec2 uv) {
      vec4 f = S_fg(uv), b = S_bg(uv); vec3 x = f.rgb, y = b.rgb, r;
      if (mode == 0) r = x; else if (mode == 1) r = x * y; else if (mode == 2) r = y + x; else if (mode == 3) r = y - x;
      else if (mode == 4) r = 1. - (1. - x) * (1. - y); else if (mode == 5) r = mix(2. * x * y, 1. - 2. * (1. - x) * (1. - y), step(.5, y));
      else if (mode == 6) r = max(x, y); else if (mode == 7) r = min(x, y); else if (mode == 8) r = abs(x - y); else if (mode == 9) r = y / max(x, 1e-3);
      else if (mode == 10) r = mix(y - (1. - 2. * x) * y * (1. - y), y + (2. * x - 1.) * (sqrt(max(y, 0.)) - y), step(.5, x)); else r = y + 2. * x - 1.;
      float k = opacity * G_mask(uv) * f.a; r = mix(y, r, k); if (clip_) r = sat(r);
      return vec4(r, b.a + (1. - b.a) * k);
    }`,
  },
  {
    type: 'levels', label: 'Levels', category: 'Adjust', keywords: 'contrast brightness gamma remap range',
    description: 'Sets black point, white point and midtones.',
    inputs: src, outputs: outAuto,
    params: [float('lo', 'Black point', 0, 0, 1), float('hi', 'White point', 1, 0, 1), float('gamma', 'Midtones', 1, 0.1, 5), float('olo', 'Output black', 0, 0, 1), float('ohi', 'Output white', 1, 0, 1)],
    frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv); float d = hi - lo; d = abs(d) < 1e-4 ? 1e-4 : d; return vec4(mix(vec3(olo), vec3(ohi), pow(sat((c.rgb - lo) / d), vec3(1. / gamma))), c.a); }`,
  },
  {
    type: 'autolevels', label: 'Auto levels', category: 'Adjust', keywords: 'normalize normalise histogram equalize',
    description: 'Stretches the image to use the full black to white range.',
    inputs: src, outputs: outAuto, params: [],
    shaders: {
      first: `vec4 run(vec2 uv) { vec4 c = S_src(uv); return vec4(min(c.r, min(c.g, c.b)), max(c.r, max(c.g, c.b)), 0, 1); }`,
      reduce: `vec4 run(vec2 uv) {
        ivec2 s = textureSize(tA, 0), p = ivec2(gl_FragCoord.xy) * 4; vec2 r = vec2(1e9, -1e9);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 t = texelFetch(tA, min(p + ivec2(x, y), s - 1), 0).rg; r = vec2(min(r.x, t.x), max(r.y, t.y)); }
        return vec4(r, 0, 1);
      }`,
      apply: `vec4 run(vec2 uv) { vec2 r = texelFetch(tA, ivec2(0), 0).rg; vec4 c = S_src(uv); return vec4((c.rgb - r.x) / max(r.y - r.x, 1e-5), c.a); }`,
    },
    passes(c) {
      let w = c.w, h = c.h, cur = c.temp('float', w, h)
      c.draw('first', cur)
      while (w > 1 || h > 1) {
        w = Math.ceil(w / 4)
        h = Math.ceil(h / 4)
        const next = c.temp('float', w, h)
        c.draw('reduce', next, { a: cur })
        cur = next
      }
      c.draw('apply', c.out[0], { a: cur })
    },
  },
  {
    type: 'curve', label: 'Curve', category: 'Adjust', keywords: 'tone profile remap bevel shape',
    description: 'Remaps values with a curve you draw.',
    inputs: src, outputs: outAuto, params: [{ kind: 'curve', id: 'curve', label: 'Curve', default: [[0, 0], [1, 1]] }],
    frag: `float cv(float x) { return texture(curve, vec2((sat(x) * 255. + .5) / 256., .5)).r; }
    vec4 run(vec2 uv) { vec4 c = S_src(uv); return vec4(cv(c.r), cv(c.g), cv(c.b), c.a); }`,
  },
  {
    type: 'gradientmap', label: 'Gradient map', category: 'Adjust', keywords: 'colorize ramp palette fire color',
    description: 'Turns greyscale into colour. Each stop has its own opacity.',
    inputs: [gray('src', 'Greyscale')], outputs: outColor,
    params: [{ kind: 'gradient', id: 'ramp', label: 'Colours', default: [{ t: 0, c: [0.05, 0.06, 0.1, 1] }, { t: 0.5, c: [0.55, 0.32, 0.28, 1] }, { t: 1, c: [0.98, 0.9, 0.74, 1] }] }, float('shift', 'Shift', 0, -1, 1), bool('loop', 'Wrap around', false)],
    frag: `vec4 run(vec2 uv) { float v = G_src(uv) + shift; v = loop ? fract(v) : sat(v); return texture(ramp, vec2((v * 255. + .5) / 256., .5)); }`,
  },
  {
    type: 'hsl', label: 'Colour adjust', category: 'Adjust', keywords: 'hue saturation lightness contrast brightness temperature color',
    description: 'Hue, saturation, brightness, contrast and warmth.',
    inputs: src, outputs: outColor,
    params: [float('hue', 'Hue', 0, -180, 180), float('satu', 'Saturation', 1, 0, 3), float('bri', 'Brightness', 0, -1, 1), float('con', 'Contrast', 1, 0, 3), float('warm', 'Warmth', 0, -1, 1)],
    frag: `vec4 run(vec2 uv) {
      vec4 c = S_src(uv); float a = radians(hue); vec3 k = vec3(.57735), x = c.rgb;
      x = x * cos(a) + cross(k, x) * sin(a) + k * dot(k, x) * (1. - cos(a));
      x = mix(vec3(luma(x)), x, satu); x = (x - .5) * con + .5 + bri; x *= vec3(1. + warm * .25, 1., 1. - warm * .25); return vec4(sat(x), c.a);
    }`,
  },
  {
    type: 'invert', label: 'Invert', category: 'Adjust', keywords: 'negative one minus', description: 'Flips light and dark.', inputs: src, outputs: outAuto, params: [],
    frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv); return vec4(1. - c.rgb, c.a); }`,
  },
  {
    type: 'threshold', label: 'Histogram scan', category: 'Adjust', keywords: 'threshold mask cutoff select',
    description: 'Turns greyscale into a mask. Slide Position to grow or shrink it.',
    inputs: [gray('src', 'Greyscale')], outputs: outGray, params: [float('pos', 'Position', 0.5, 0, 1), float('contrast', 'Contrast', 0.9, 0, 1), choice('kind', 'Keep', ['Bright areas', 'A band'])],
    frag: `vec4 run(vec2 uv) { float v = G_src(uv), s = max(1. - contrast, .002) * .5, a = 1. - pos;
      return grey(kind == 0 ? smoothstep(mix(-2. * s, 1., a), mix(0., 1. + 2. * s, a), v) : 1. - smoothstep(s, s * 2., abs(v - pos))); }`,
  },
  {
    type: 'posterize', label: 'Posterize', category: 'Adjust', keywords: 'steps quantize toon bands levels', description: 'Reduces the image to a few flat steps.', inputs: src, outputs: outAuto,
    params: [int('steps', 'Steps', 5, 2, 32), float('soft', 'Softness', 0, 0, 1)],
    frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv); vec3 x = c.rgb * float(steps - 1), f = fract(x); vec3 e = vec3(max(soft * .5, 1e-3)); return vec4((floor(x) + smoothstep(.5 - e, .5 + e, f)) / float(steps - 1), c.a); }`,
  },
  {
    type: 'math', label: 'Math', category: 'Adjust', keywords: 'add multiply power abs sine fract function',
    description: 'Arithmetic on greyscale values. B uses the slider when nothing is connected.',
    inputs: [gray('a', 'A'), gray('b', 'B')], outputs: outGray,
    params: [choice('op', 'Operation', ['A + B', 'A − B', 'A × B', 'A ÷ B', 'A to the power B', 'Smallest', 'Largest', 'Distance from B', 'Sine of A × B', 'Fraction of A × B', 'A mod B', 'Triangle of A × B']), float('val', 'B', 1, -8, 8), bool('clip_', 'Clamp to 0–1', false)],
    frag: `vec4 run(vec2 uv) {
      float a = G_a(uv), b = has_b ? G_b(uv) : val, r;
      if (op == 0) r = a + b; else if (op == 1) r = a - b; else if (op == 2) r = a * b; else if (op == 3) r = a / (abs(b) < 1e-4 ? 1e-4 : b); else if (op == 4) r = pow(max(a, 0.), b);
      else if (op == 5) r = min(a, b); else if (op == 6) r = max(a, b); else if (op == 7) r = abs(a - b); else if (op == 8) r = .5 + .5 * sin(a * b * TAU); else if (op == 9) r = fract(a * b);
      else if (op == 10) r = mod(a, abs(b) < 1e-4 ? 1e-4 : b); else r = abs(fract(a * b) * 2. - 1.);
      return grey(clip_ ? sat(r) : r);
    }`,
  },
  {
    type: 'split', label: 'Split channels', category: 'Adjust', keywords: 'rgba separate extract red green blue alpha', description: 'Separates red, green, blue and alpha.', inputs: src,
    outputs: [{ id: 'r', label: 'Red', kind: 'gray' }, { id: 'g', label: 'Green', kind: 'gray' }, { id: 'b', label: 'Blue', kind: 'gray' }, { id: 'a', label: 'Alpha', kind: 'gray' }], params: [],
    frag: `vec4 run(vec2 uv) { return grey(S_src(uv)[uOut]); }`,
  },
  {
    type: 'merge', label: 'Pack channels', category: 'Adjust', keywords: 'rgba combine merge orm mask texture channel packing', description: 'Packs four greyscale maps into one RGBA texture.',
    inputs: [gray('r', 'Red'), gray('g', 'Green'), gray('b', 'Blue'), gray('a', 'Alpha', 1)], outputs: outColor, params: [],
    frag: `vec4 run(vec2 uv) { return vec4(G_r(uv), G_g(uv), G_b(uv), G_a(uv)); }`,
  },
  {
    type: 'alpha', label: 'Set opacity', category: 'Adjust', keywords: 'alpha mask transparency cutout', description: 'Uses a greyscale map as the transparency of an image.',
    inputs: [any('src', 'Image', 1), gray('mask', 'Opacity', 1)], outputs: outColor, params: [bool('mult', 'Keep existing opacity', true)],
    frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv); float m = G_mask(uv); return vec4(c.rgb, mult ? c.a * m : m); }`,
  },
]

export const FILTERS: NodeDef[] = [
  {
    type: 'blur', label: 'Blur', category: 'Filter', keywords: 'gaussian soften smooth', description: 'Smooth Gaussian blur.', inputs: src, outputs: outAuto,
    params: [float('radius', 'Radius', 0.01, 0, 0.2)],
    shaders: { copy: `vec4 run(vec2 uv) { return S_src(uv); }`, blur: BLUR() },
    passes(c) {
      const f = c.out[0].format, a = c.temp(f), b = c.temp(f), r = (c.params.radius as number) * 0.7071
      c.draw('copy', a)
      c.draw('blur', b, { a, p: [r, 0, 0, 0] })
      c.draw('blur', a, { a: b, p: [0, r, 0, 0] })
      c.draw('blur', b, { a, p: [r, 0, 0, 0] })
      c.draw('blur', c.out[0], { a: b, p: [0, r, 0, 0] })
    },
  },
  {
    type: 'dirblur', label: 'Directional blur', category: 'Filter', keywords: 'motion streak radial zoom spin', description: 'Smears along a line, out from the centre, or around it.', inputs: src, outputs: outAuto,
    params: [choice('kind', 'Type', ['Line', 'Zoom', 'Spin']), float('amount', 'Amount', 0.1, 0, 1), float('angle', 'Angle', 0, -180, 180, (p) => p.kind === 0)],
    frag: `vec4 run(vec2 uv) {
      vec4 s = vec4(0); const int N = 64; vec2 p = uv - .5, d = vec2(cos(radians(angle)), sin(radians(angle)));
      for (int i = 0; i < N; i++) { float t = (float(i) + .5) / float(N) - .5; s += S_src(kind == 0 ? uv + d * t * amount : kind == 1 ? .5 + p * (1. + t * amount) : .5 + rot(t * amount * PI) * p); }
      return s / float(N);
    }`,
  },
  {
    type: 'slopeblur', label: 'Slope blur', category: 'Filter', keywords: 'erode chip damage stylized melt min max', description: 'Drags pixels along the slopes of a map. Chips stone edges and shapes smoke.',
    inputs: [any('src', 'Image'), gray('map', 'Slope map', 0.5)], outputs: outAuto,
    params: [int('samples', 'Samples', 8, 1, 32), float('strength', 'Intensity', 10, -16, 16), choice('mode', 'Mode', ['Blur', 'Min', 'Max'])],
    common: SLOPE,
    // Works like Substance Designer: the picture is warped up the slopes again and again, and warp number i
    // is laid over the earlier ones at 1/i opacity. Blur therefore averages, while Min and Max fade out.
    frag: `vec4 run(vec2 uv) {
      vec2 p = uv; vec4 r = vec4(0);
      for (int i = 1; i <= samples; i++) {
        p += slope_(p) * strength / (256. * float(samples)); vec4 c = S_src(p);
        r = i == 1 ? c : mix(r, mode == 0 ? c : mode == 1 ? min(r, c) : max(r, c), 1. / float(i));
      }
      return r;
    }`,
  },
  {
    type: 'sharpen', label: 'Sharpen', category: 'Filter', keywords: 'crisp unsharp high pass', description: 'Crisper detail, or only the detail as a high pass.', inputs: src, outputs: outAuto,
    params: [float('amount', 'Amount', 1, 0, 5), float('radius', 'Radius', 0.002, 0.0005, 0.05), bool('high', 'High pass only', false)],
    frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv), s = vec4(0); float t = 0.;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec2 o = vec2(x, y) / 3.; float w = exp(-2. * dot(o, o)); s += S_src(uv + o * radius) * w; t += w; }
      s /= t; return vec4(sat(high ? .5 + (c.rgb - s.rgb) * amount : c.rgb + (c.rgb - s.rgb) * amount), c.a); }`,
  },
  {
    type: 'edge', label: 'Edge detect', category: 'Filter', keywords: 'outline sobel contour lines', description: 'Finds outlines.', inputs: src, outputs: outGray,
    params: [float('width', 'Width', 0.003, 0.0005, 0.03), float('gain', 'Intensity', 2, 0, 10)],
    frag: `float g(vec2 uv) { vec4 c = S_src(uv); return luma(c.rgb) * c.a; }
    vec4 run(vec2 uv) { vec2 e = vec2(width, 0); float a = g(uv + e.xx * vec2(-1, 1)), b = g(uv + e.yx), c = g(uv + e.xx), d = g(uv - e.xy), f = g(uv + e.xy), h = g(uv - e.xx), i = g(uv - e.yx), j = g(uv + e.xx * vec2(1, -1));
      return grey(sat(length(vec2(c + 2. * f + j - a - 2. * d - h, a + 2. * b + c - h - 2. * i - j)) * .25 * gain)); }`,
  },
  {
    type: 'distance', label: 'Distance and bevel', category: 'Filter', keywords: 'sdf bevel outline grow stroke jump flood', description: 'Distance from a mask edge. Makes bevels, outlines and signed distance fields.', inputs: [gray('src', 'Mask')], outputs: outGray,
    params: [choice('mode', 'Type', ['Bevel inside', 'Spread outside', 'Signed field', 'Outline']), float('dist', 'Distance', 0.06, 0.001, 0.5), float('cut', 'Threshold', 0.5, 0, 1), bool('smooth_', 'Rounded profile', false)],
    shaders: {
      seed_: `bool in_(vec2 u) { return G_src(u) > cut; }
        vec4 run(vec2 uv) { vec2 p = 1. / uRes; bool c = in_(uv); bool e = in_(uv + vec2(p.x, 0)) != c || in_(uv - vec2(p.x, 0)) != c || in_(uv + vec2(0, p.y)) != c || in_(uv - vec2(0, p.y)) != c; return vec4(uv, e ? 1. : 0., 1.); }`,
      jump: `vec4 run(vec2 uv) {
        vec4 best = vec4(0); float bd = 1e9; ivec2 n = ivec2(uRes);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 t = texelFetch(tA, wrapi(ivec2(gl_FragCoord.xy) + ivec2(x, y) * int(uP.x), n), 0); if (t.z < .5) continue; float d = length(wrapDelta(t.xy - uv)); if (d < bd) { bd = d; best = t; } }
        return best;
      }`,
      show: `vec4 run(vec2 uv) {
        vec4 t = texelFetch(tA, ivec2(gl_FragCoord.xy), 0); bool i = G_src(uv) > cut; float d = t.z < .5 ? 1e3 : max(length(wrapDelta(t.xy - uv)) - .5 / uRes.x, 0.), v;
        if (mode == 0) v = i ? sat(d / dist) : 0.; else if (mode == 1) v = i ? 1. : sat(1. - d / dist); else if (mode == 2) return grey(sat(.5 + (i ? .5 : -.5) * d / dist));
        else v = 1. - smoothstep(dist * .5 - 1. / uRes.x, dist * .5 + 1. / uRes.x, d);
        return grey(smooth_ && mode < 2 ? sqrt(max(0., 1. - (1. - v) * (1. - v))) : v);
      }`,
    },
    passes(c) {
      let a = c.temp('float'), b = c.temp('float')
      c.draw('seed_', a)
      for (let step = 1 << Math.ceil(Math.log2(Math.max(c.w, c.h)) - 1); step >= 1; step >>= 1) {
        c.draw('jump', b, { a, p: [step, 0, 0, 0] })
        ;[a, b] = [b, a]
      }
      c.draw('show', c.out[0], { a })
    },
  },
  {
    type: 'floodfill', label: 'Flood fill', category: 'Filter', keywords: 'islands random per shape stones id segments', description: 'Finds every separate white island and gives each one its own random value, gradient or size.', inputs: [gray('src', 'Mask')],
    outputs: [{ id: 'rand', label: 'Random per island', kind: 'gray' }, { id: 'grad', label: 'Random slope', kind: 'gray' }, { id: 'size', label: 'Island size', kind: 'gray' }, { id: 'uv', label: 'Island UV', kind: 'color' }],
    params: [float('cut', 'Threshold', 0.1, 0, 1), seed()],
    shaders: {
      mask: `vec4 run(vec2 uv) { return grey(G_src(uv) > cut ? 1. : 0.); }`,
      show: `vec4 run(vec2 uv) {
        ivec2 p = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(tA, p, 0); if (a.x < .5) return vec4(0, 0, 0, uOut == 3 ? 0. : 1.);
        vec4 b = texelFetch(tB, p, 0); vec3 h = hash3(ivec3(int(a.x), 5, seed));
        if (uOut == 0) return grey(.05 + .95 * h.x); if (uOut == 2) return grey(b.x);
        vec2 q = a.yz; if (uOut == 3) return vec4(q, 0, 1);
        float t = h.y * TAU; return grey(sat(.5 + dot(q - .5, vec2(cos(t), sin(t)))));
      }`,
    },
    passes(c) {
      const m = c.temp('gray')
      c.draw('mask', m)
      const { info, size } = islands(c.read(m), c.w, c.h)
      const a = c.uploadFloat(info, c.w, c.h), b = c.uploadFloat(size, c.w, c.h)
      c.out.forEach((o) => c.draw('show', o, { a, b }))
    },
  },
  {
    type: 'kuwahara', label: 'Painterly', category: 'Filter', keywords: 'kuwahara oil paint stylize smooth', description: 'Brush-like smoothing that keeps edges.', inputs: src, outputs: outAuto,
    params: [int('radius', 'Brush size', 5, 1, 12), float('spacing', 'Spread', 1, 0.5, 4)],
    frag: `vec4 run(vec2 uv) {
      vec2 px = spacing / vec2(1024.); vec4 best = S_src(uv); float bv = 1e9;
      for (int q = 0; q < 4; q++) { vec2 s = vec2(q & 1, q >> 1) * 2. - 1.; vec4 m = vec4(0); vec3 v = vec3(0);
        for (int y = 0; y <= radius; y++) for (int x = 0; x <= radius; x++) { vec4 c = S_src(uv + vec2(x, y) * s * px); m += c; v += c.rgb * c.rgb; }
        float n = float((radius + 1) * (radius + 1)); m /= n; v = abs(v / n - m.rgb * m.rgb); float t = v.r + v.g + v.b; if (t < bv) { bv = t; best = m; } }
      return best;
    }`,
  },
  {
    type: 'halftone', label: 'Halftone', category: 'Filter', keywords: 'dots print comic dither', description: 'Prints the image as dots or lines.', inputs: src, outputs: outAuto,
    params: [int('scale', 'Dots across', 64, 8, 256), float('angle', 'Angle', 45, -90, 90), choice('kind', 'Shape', ['Dots', 'Lines']), bool('keep', 'Keep colour', true)],
    frag: `vec4 run(vec2 uv) {
      mat2 r = rot(radians(angle)); vec2 p = r * uv * float(scale), c = floor(p) + .5; vec4 s = S_src((transpose(r) * c) / float(scale)); float l = luma(s.rgb);
      float d = kind == 0 ? length(p - c) * 1.25 : abs(p.y - c.y) * 1.8, w = float(scale) / uRes.x; float ink = 1. - smoothstep(sqrt(1. - l) - w, sqrt(1. - l) + w, d + .02);
      return keep && k_src == 0 ? vec4(mix(vec3(1), s.rgb * .85, ink), s.a) : vec4(vec3(1. - ink), 1.);
    }`,
  },
  {
    type: 'pixelate', label: 'Pixelate', category: 'Filter', keywords: 'mosaic blocks retro low res', description: 'Large square pixels.', inputs: src, outputs: outAuto, params: [int('cells', 'Pixels across', 64, 2, 512)],
    frag: `vec4 run(vec2 uv) { vec4 s = vec4(0); vec2 c = floor(uv * float(cells)); for (int i = 0; i < 16; i++) s += S_src((c + (vec2(i & 3, i >> 2) + .5) / 4.) / float(cells)); return s / 16.; }`,
  },
  {
    type: 'chroma', label: 'Chromatic shift', category: 'Filter', keywords: 'aberration rgb split glitch lens', description: 'Separates red and blue, like a cheap lens.', inputs: src, outputs: outColor,
    params: [float('amount', 'Amount', 0.01, 0, 0.1), choice('kind', 'Direction', ['From centre', 'Sideways'])],
    frag: `vec4 run(vec2 uv) { vec2 d = kind == 0 ? (uv - .5) * 2. * amount : vec2(amount, 0); vec4 c = S_src(uv); return vec4(S_src(uv + d).r, c.g, S_src(uv - d).b, c.a); }`,
  },
  {
    type: 'reaction', label: 'Reaction diffusion', category: 'Filter', keywords: 'turing coral organic simulation growth', description: 'Grows coral, spots and maze patterns out of the input.', inputs: [gray('src', 'Start from', 0.5)], outputs: outGray,
    params: [choice('kind', 'Pattern', ['Maze', 'Spots', 'Coral']), int('steps', 'Growth', 1500, 20, 3000), int('detail', 'Resolution', 256, 64, 512)],
    shaders: {
      init: `vec4 run(vec2 uv) { float v = G_src(uv), n = hash3(ivec3(ivec2(gl_FragCoord.xy) / 7, 9)).x, s = step(.6, v * .5 + n * .5); return vec4(1. - s * .5, s * .35, 0, 1); }`,
      step_: `vec4 at(ivec2 o) { return texelFetch(tA, wrapi(ivec2(gl_FragCoord.xy) + o, ivec2(uRes)), 0); }
        vec4 run(vec2 uv) {
          vec2 c = at(ivec2(0)).xy, l = -c + .2 * (at(ivec2(1, 0)).xy + at(ivec2(-1, 0)).xy + at(ivec2(0, 1)).xy + at(ivec2(0, -1)).xy) + .05 * (at(ivec2(1, 1)).xy + at(ivec2(-1, 1)).xy + at(ivec2(1, -1)).xy + at(ivec2(-1, -1)).xy);
          vec2 fk = kind == 0 ? vec2(.029, .057) : kind == 1 ? vec2(.03, .0625) : vec2(.0545, .062); float r = c.x * c.y * c.y;
          return vec4(sat(vec3(c.x + l.x - r + fk.x * (1. - c.x), c.y + .5 * l.y + r - (fk.x + fk.y) * c.y, 0)), 1);
        }`,
      show: `vec4 b_(ivec2 p) { return texelFetch(tA, wrapi(p, textureSize(tA, 0)), 0); }
        vec4 run(vec2 uv) { vec2 p = uv * vec2(textureSize(tA, 0)) - .5; ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f);
          float v = mix(mix(b_(i).y, b_(i + ivec2(1, 0)).y, f.x), mix(b_(i + ivec2(0, 1)).y, b_(i + ivec2(1)).y, f.x), f.y); return grey(sat(v * 2.8)); }`,
    },
    passes(c) {
      const n = c.params.detail as number, m = Math.max(16, Math.round((n * c.h) / c.w))
      let a = c.temp('float', n, m), b = c.temp('float', n, m)
      c.draw('init', a)
      for (let i = 0; i < (c.params.steps as number); i++) {
        c.draw('step_', b, { a })
        ;[a, b] = [b, a]
      }
      c.draw('show', c.out[0], { a })
    },
  },
]

export const WARPS: NodeDef[] = [
  {
    type: 'transform', label: 'Transform', category: 'Warp', keywords: 'move rotate scale offset tile pan scroll', description: 'Moves, rotates and scales. Animate an offset by whole tiles for a seamless scroll.', inputs: src, outputs: outAuto,
    params: [float('x', 'Offset X', 0, -2, 2), float('y', 'Offset Y', 0, -2, 2), float('angle', 'Rotation', 0, -360, 360), float('scale', 'Size', 1, 0.05, 4), float('sx', 'Width', 1, 0.05, 4), float('sy', 'Height', 1, 0.05, 4), bool('tile', 'Repeat', true)],
    frag: `vec4 run(vec2 uv) { vec2 p = rot(-radians(angle)) * (uv - .5 - vec2(x, y)) / (scale * vec2(sx, sy)) + .5; if (!tile && (p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1.)) return vec4(0, 0, 0, k_src == 1 ? 1. : 0.); return S_src(p); }`,
  },
  {
    type: 'warp', label: 'Warp', category: 'Warp', keywords: 'distort displace bend noise', description: 'Pushes pixels down the slopes of a map.', inputs: [any('src', 'Image'), gray('map', 'Map', 0.5)], outputs: outAuto,
    params: [float('intensity', 'Intensity', 0.5, -4, 4)], common: SLOPE, frag: `vec4 run(vec2 uv) { return S_src(uv - slope_(uv) * intensity * .004); }`,
  },
  {
    type: 'dirwarp', label: 'Directional warp', category: 'Warp', keywords: 'distort push rise heat shift', description: 'Pushes pixels one way, by the brightness of a map.', inputs: [any('src', 'Image'), gray('map', 'Map', 0.5)], outputs: outAuto,
    params: [float('intensity', 'Intensity', 0.15, -1, 1), float('angle', 'Angle', 90, -180, 180), bool('centre', 'Push both ways', true)],
    frag: `vec4 run(vec2 uv) { float a = radians(angle); return S_src(uv - vec2(cos(a), sin(a)) * (G_map(uv) - (centre ? .5 : 0.)) * intensity); }`,
  },
  {
    type: 'vecwarp', label: 'Vector warp', category: 'Warp', keywords: 'normal flow distort refraction', description: 'Offsets pixels by the red and green of a flow or normal map.', inputs: [any('src', 'Image'), any('map', 'Vectors', 0.5)], outputs: outAuto,
    params: [float('intensity', 'Intensity', 0.1, -1, 1)], frag: `vec4 run(vec2 uv) { return S_src(uv - (S_map(uv).rg * 2. - 1.) * intensity); }`,
  },
  {
    type: 'twirl', label: 'Twirl', category: 'Warp', keywords: 'swirl vortex spiral rotate pinch', description: 'Twists around the centre, with optional pinch.', inputs: src, outputs: outAuto,
    params: [float('angle', 'Twist', 180, -1440, 1440), float('radius', 'Radius', 0.5, 0.05, 1), float('pinch', 'Pinch', 0, -0.9, 0.9)],
    frag: `vec4 run(vec2 uv) { vec2 p = uv - .5; float r = length(p) / radius, k = sat(1. - r); p = rot(radians(angle) * k * k) * p * pow(max(r, 1e-4), r < 1. ? pinch * k : 0.); return S_src(p + .5); }`,
  },
  {
    type: 'polar', label: 'Polar', category: 'Warp', keywords: 'radial ring cartesian circle shockwave unwrap', description: 'Wraps an image into a circle, or unwraps it. Left to right becomes the angle.', inputs: src, outputs: outAuto,
    params: [choice('kind', 'Direction', ['Wrap into circle', 'Unwrap']), int('rep', 'Repeat around', 1, 1, 16), float('spin', 'Rotation', 0, -360, 360), float('scroll', 'Move outward', 0, -2, 2), float('size', 'Radius', 0.5, 0.05, 1), bool('fill', 'Fill the corners', false)],
    frag: `vec4 run(vec2 uv) {
      if (kind == 1) { float a = (uv.x * float(rep) + spin / 360.) * TAU; return S_src(.5 + vec2(cos(a), sin(a)) * (uv.y + scroll) * size); }
      vec2 p = uv - .5; float r = length(p) / size; if (r > 1. && !fill) return vec4(0, 0, 0, k_src == 1 ? 1. : 0.);
      return S_src(vec2(fract(atan(p.y, p.x) / TAU + spin / 360. + 1.) * float(rep), fill ? r - scroll : clamp(r, .001, .999) - scroll));
    }`,
  },
  {
    type: 'mirror', label: 'Mirror and kaleidoscope', category: 'Warp', keywords: 'symmetry reflect flip mandala', description: 'Reflects the image, or repeats a slice around the centre.', inputs: src, outputs: outAuto,
    params: [choice('kind', 'Type', ['Left to right', 'Bottom to top', 'Both', 'Kaleidoscope']), int('sides', 'Slices', 6, 2, 32, (p) => p.kind === 3), float('angle', 'Rotation', 0, -180, 180, (p) => p.kind === 3)],
    frag: `vec4 run(vec2 uv) { vec2 p = uv; if (kind == 0 || kind == 2) p.x = .5 - abs(p.x - .5); if (kind == 1 || kind == 2) p.y = .5 - abs(p.y - .5);
      if (kind == 3) { p -= .5; float s = PI / float(sides), a = atan(p.y, p.x); a = abs(mod(a + s, 2. * s) - s) + radians(angle); p = .5 + length(p) * vec2(cos(a), sin(a)); } return S_src(p); }`,
  },
  {
    type: 'tileable', label: 'Make it tile', category: 'Warp', keywords: 'seamless photo repeat edges', description: 'Hides the seams of a photo by cross-fading its edges.', inputs: src, outputs: outAuto, params: [float('width', 'Blend width', 0.2, 0.01, 0.5)],
    frag: `vec4 run(vec2 uv) { float w = width * .5; vec2 k = smoothstep(vec2(.5 - w), vec2(.5), abs(uv - .5));
      // Near an edge, fade to a copy shifted by half a tile, whose own seam sits in the middle.
      vec4 a = mix(S_src(uv), S_src(uv + vec2(.5, 0)), k.x), b = mix(S_src(uv + vec2(0, .5)), S_src(uv + .5), k.x); return mix(a, b, k.y); }`,
  },
]

/** GLSL for a tangent-space normal (OpenGL, green up) from the height that `read(uv)` returns. */
const heightNormal = (read: string) => `vec3 heightNormal(vec2 uv, float strength) {
  vec2 e = 1. / uRes; float a = ${read}(uv + e * vec2(-1, 1)), b = ${read}(uv + e * vec2(0, 1)), c = ${read}(uv + e), d = ${read}(uv + e * vec2(-1, 0)), f = ${read}(uv + e * vec2(1, 0)), g = ${read}(uv - e), h = ${read}(uv + e * vec2(0, -1)), i = ${read}(uv + e * vec2(1, -1));
  vec2 s = vec2(c + 2. * f + i - a - 2. * d - g, a + 2. * b + c - g - 2. * h - i) / 8. * uRes * strength * .06; return normalize(vec3(-s, 1));
}`

/** Measured reflectance of clean metals, as sRGB base colours. */
const METALS: [string, Vec3][] = [
  ['Gold', [1, 0.889, 0.615]],
  ['Silver', [0.988, 0.982, 0.962]],
  ['Aluminium', [0.961, 0.964, 0.966]],
  ['Iron', [0.774, 0.78, 0.786]],
  ['Copper', [0.98, 0.819, 0.76]],
  ['Titanium', [0.762, 0.733, 0.701]],
  ['Nickel', [0.832, 0.803, 0.752]],
  ['Cobalt', [0.833, 0.829, 0.818]],
  ['Platinum', [0.839, 0.819, 0.789]],
]
const FIRST_METAL = 2

export const MATERIAL: NodeDef[] = [
  {
    type: 'basematerial', label: 'Base material', category: 'Material', keywords: 'pbr preset metal gold silver copper iron plastic dielectric placeholder full',
    description: 'A complete material from a few settings. Connect a map to any input to use it instead of the flat value.',
    inputs: [any('basecolor', 'Base colour'), any('normal', 'Normal', 0.5), gray('roughness', 'Roughness'), gray('metallic', 'Metallic'), gray('height', 'Height', 0.5), gray('ao', 'Ambient occlusion', 1), gray('grunge', 'Grunge', 0.5)],
    // `usage` follows the order of USAGE_KEYS.
    outputs: [
      { id: 'basecolor', label: 'Base colour', kind: 'color', usage: 0 }, { id: 'normal', label: 'Normal', kind: 'color', usage: 1 }, { id: 'roughness', label: 'Roughness', kind: 'gray', usage: 2 },
      { id: 'metallic', label: 'Metallic', kind: 'gray', usage: 3 }, { id: 'height', label: 'Height', kind: 'gray', usage: 4 }, { id: 'ao', label: 'Ambient occlusion', kind: 'gray', usage: 5 },
    ],
    params: [
      choice('preset', 'Preset', ['Custom', 'Non-metal', ...METALS.map(([n]) => n)]),
      color('tint', 'Base colour', [0.5, 0.5, 0.5], (p, linked) => (p.preset as number) < FIRST_METAL && !linked.has('basecolor')),
      float('metal', 'Metallic', 0, 0, 1, (p, linked) => p.preset === 0 && !linked.has('metallic')),
      float('rough', 'Roughness', 0.4, 0, 1, (_, linked) => !linked.has('roughness')),
      float('grit', 'Grunge amount', 0, 0, 1), int('tiling', 'Grunge tiling', 1, 1, 16), { ...seed(), label: 'Grunge seed', showIf: (_, linked) => !linked.has('grunge') },
      float('level', 'Height position', 0.5, 0, 1), float('range', 'Height range', 1, 0, 1, (_, linked) => linked.has('height')),
      float('bump', 'Normal from height', 1, 0, 8, (_, linked) => linked.has('height') && !linked.has('normal')),
    ],
    common: `${heightNormal('G_height')}
      const vec3 METALS[${METALS.length}] = vec3[](${METALS.map(([, c]) => `vec3(${c.map((v) => v.toFixed(3)).join()})`).join()});
      float smudges(vec2 uv) {
        float broad = fbm(uv, ivec2(3), 6, .6, 0., seed, 0, 0), streaks = fbm(uv + (broad - .5) * .15, ivec2(5), 6, .55, 0., seed + 40, 0, 2);
        return sat(.5 + (broad - .5) * 1.3 + (streaks - .5) * .7);
      }`,
    frag: `vec4 run(vec2 uv) {
      bool isMetal = preset >= ${FIRST_METAL};
      if (uOut == 0) return has_basecolor ? S_basecolor(uv) : vec4(isMetal ? METALS[preset - ${FIRST_METAL}] : tint, 1.);
      if (uOut == 1) return has_normal ? S_normal(uv) : vec4(heightNormal(uv, bump) * .5 + .5, 1.);
      if (uOut == 2) {
        float r = has_roughness ? G_roughness(uv) : rough; if (grit <= 0.) return grey(r);
        // Grunge varies the roughness around its set value, so the overall finish stays the same.
        vec2 g = uv * float(tiling); return grey(sat(r + ((has_grunge ? G_grunge(g) : smudges(g)) - .5) * grit));
      }
      if (uOut == 3) return grey(has_metallic ? G_metallic(uv) : isMetal ? 1. : preset == 0 ? metal : 0.);
      if (uOut == 4) return grey(sat(level + (G_height(uv) - .5) * range));
      return grey(G_ao(uv));
    }`,
  },
  {
    type: 'normal', label: 'Normal map', category: 'Material', keywords: 'height bump relief', description: 'Turns a height map into a normal map.', inputs: [gray('src', 'Height', 0.5)], outputs: outColor,
    params: [float('strength', 'Strength', 1, 0, 8), choice('format', 'Green channel', ['OpenGL (up)', 'DirectX (down)'])],
    common: heightNormal('G_src'),
    frag: `vec4 run(vec2 uv) { vec3 n = heightNormal(uv, strength); if (format == 1) n.y = -n.y; return vec4(n * .5 + .5, 1.); }`,
  },
  {
    type: 'ao', label: 'Ambient occlusion', category: 'Material', keywords: 'shadow cavity crevice', description: 'Soft shadows in the crevices of a height map.', inputs: [gray('src', 'Height', 0.5)], outputs: outGray,
    params: [float('radius', 'Radius', 0.05, 0.002, 0.25), float('depth', 'Height scale', 0.1, 0.005, 0.5), float('amount', 'Intensity', 1, 0, 3)],
    frag: `vec4 run(vec2 uv) { float h = G_src(uv), o = 0.;
      for (int i = 0; i < 12; i++) { float a = TAU * (float(i) + .5) / 12.; vec2 d = vec2(cos(a), sin(a)); float m = 0.; for (int j = 1; j <= 8; j++) { float r = radius * pow(float(j) / 8., 1.5); float t = (G_src(uv + d * r) - h) * depth / r; m = max(m, t / sqrt(1. + t * t) * (1. - .5 * float(j) / 8.)); } o += m; }
      return grey(sat(1. - o / 12. * amount)); }`,
  },
  {
    type: 'curvature', label: 'Curvature', category: 'Material', keywords: 'edge wear cavity convex concave', description: 'Bright on raised edges, dark in creases. Use it for wear and highlights.', inputs: [gray('src', 'Height', 0.5)], outputs: outGray,
    params: [float('radius', 'Radius', 0.006, 0.001, 0.05), float('amount', 'Intensity', 4, 0, 20)],
    frag: `vec4 run(vec2 uv) { float h = G_src(uv), s = 0.; for (int k = 1; k <= 2; k++) for (int i = 0; i < 8; i++) { float a = TAU * float(i) / 8. + float(k); s += G_src(uv + vec2(cos(a), sin(a)) * radius * float(k) * .5); } return grey(sat(.5 + (h - s / 16.) * amount)); }`,
  },
  {
    type: 'heightblend', label: 'Height blend', category: 'Material', keywords: 'mix layers moss water sand snow', description: 'Layers one height over another so it settles into the gaps. The mask output colours the layers.', inputs: [gray('a', 'Top height', 0.5), gray('b', 'Bottom height', 0.5)],
    outputs: [{ id: 'height', label: 'Height', kind: 'gray' }, { id: 'mask', label: 'Mask', kind: 'gray' }], params: [float('level', 'Level', 0.5, 0, 1), float('contrast', 'Contrast', 0.9, 0, 0.99)],
    frag: `vec4 run(vec2 uv) { float a = G_a(uv) + (level * 2. - 1.), b = G_b(uv), s = max(1. - contrast, .01), m = smoothstep(-s, s, a - b); return grey(uOut == 1 ? m : sat(mix(b, a, m))); }`,
  },
  {
    type: 'normalblend', label: 'Combine normals', category: 'Material', keywords: 'detail normal mix', description: 'Adds a detail normal map on top of another.', inputs: [any('a', 'Base', 0.5), any('b', 'Detail', 0.5)], outputs: outColor, params: [float('amount', 'Detail amount', 1, 0, 2)],
    frag: `vec3 un(vec4 c, bool has) { return has ? c.rgb * 2. - 1. : vec3(0, 0, 1); }
      vec4 run(vec2 uv) { vec3 a = un(S_a(uv), has_a), b = un(S_b(uv), has_b); b.xy *= amount; return vec4(normalize(vec3(a.xy + b.xy, a.z * b.z)) * .5 + .5, 1); }`,
  },
  {
    type: 'relight', label: 'Light from height', category: 'Material', keywords: 'shade emboss shadow lit hillshade', description: 'Shades a height map with a directional light, for painted-in lighting.', inputs: [gray('src', 'Height', 0.5)], outputs: outGray,
    params: [float('angle', 'Light angle', 135, -180, 180), float('elev', 'Light height', 40, 5, 90), float('strength', 'Relief', 1, 0, 8)],
    frag: `vec4 run(vec2 uv) { float e = 1. / 512.; vec2 s = vec2(G_src(uv + vec2(e, 0)) - G_src(uv - vec2(e, 0)), G_src(uv + vec2(0, e)) - G_src(uv - vec2(0, e))) / (2. * e) * strength * .06; float a = radians(angle), b = radians(elev); return grey(sat(dot(normalize(vec3(-s, 1)), vec3(cos(a) * cos(b), sin(a) * cos(b), sin(b))))); }`,
  },
]

export const DEFAULT_CODE = `// uv runs 0 to 1 from the bottom left.
// A(uv), B(uv), C(uv) read the inputs as vec4.
// p1 to p4 are the sliders. fbm() and hash3() are built in.
vec4 pixel(vec2 uv) {
  float rings = sin(length(uv - 0.5) * p1 * 60.0);
  return vec4(vec3(0.5 + 0.5 * rings), 1.0);
}`

export const OUTPUTS: NodeDef[] = [
  {
    type: 'glsl', label: 'Custom GLSL', category: 'Adjust', keywords: 'pixel processor code shader function expression', description: 'Write your own pixel shader.',
    inputs: [any('a', 'A'), any('b', 'B'), any('c', 'C')], outputs: outColor,
    params: [{ kind: 'code', id: 'code', label: 'Shader', default: DEFAULT_CODE }, float('p1', 'p1', 1, 0, 1), float('p2', 'p2', 0, 0, 1), float('p3', 'p3', 0, 0, 1), float('p4', 'p4', 0, 0, 1)],
    common: `#define A(uv) S_a(uv)\n#define B(uv) S_b(uv)\n#define C(uv) S_c(uv)`,
    frag: `@CODE@\nvec4 run(vec2 uv) { return pixel(uv); }`,
  },
  {
    type: 'output', label: 'Output', category: 'Output', keywords: 'export save result material usage map', description: 'Marks a finished map. The 3D preview and export use every Output node.',
    inputs: [any('src', 'Image')], outputs: outAuto,
    params: [choice('usage', 'Map', ['Base colour', 'Normal', 'Roughness', 'Metallic', 'Height', 'Ambient occlusion', 'Emissive', 'Opacity', 'Other']), { kind: 'text', id: 'name', label: 'File name', default: '' }],
    frag: `vec4 run(vec2 uv) { return S_src(uv); }`,
  },
]
export const USAGE_KEYS = ['basecolor', 'normal', 'roughness', 'metallic', 'height', 'ao', 'emissive', 'opacity', 'other'] as const
export type Usage = (typeof USAGE_KEYS)[number]

/**
 * Labels connected regions of a mask, wrapping at the borders so tiling shapes stay whole.
 * `info` holds id, local u, local v per pixel. `size` holds the relative island size.
 */
export function islands(mask: Float32Array, w: number, h: number) {
  const n = w * h
  const parent = new Int32Array(n).fill(-1)
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const on = (i: number) => mask[i * 4] > 0.5
  for (let i = 0; i < n; i++) if (on(i)) parent[i] = i
  const join = (a: number, b: number) => {
    if (!on(a) || !on(b)) return
    const x = find(a), y = find(b)
    if (x !== y) parent[Math.max(x, y)] = Math.min(x, y)
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      join(i, y * w + ((x + 1) % w))
      join(i, ((y + 1) % h) * w + x)
    }
  // Bounds are measured relative to each root, so an island crossing a border is not split.
  const box = new Map<number, [number, number, number, number, number]>()
  const rel = (d: number, size: number) => (d > size / 2 ? d - size : d < -size / 2 ? d + size : d)
  const at = (i: number, r: number): [number, number] => [rel((i % w) - (r % w), w), rel(((i / w) | 0) - ((r / w) | 0), h)]
  for (let i = 0; i < n; i++) {
    if (!on(i)) continue
    const r = find(i), [x, y] = at(i, r), b = box.get(r)
    if (!b) box.set(r, [x, y, x, y, 1])
    else {
      if (x < b[0]) b[0] = x
      if (y < b[1]) b[1] = y
      if (x > b[2]) b[2] = x
      if (y > b[3]) b[3] = y
      b[4]++
    }
  }
  let biggest = 1
  for (const b of box.values()) biggest = Math.max(biggest, Math.sqrt(b[4]))
  const info = new Float32Array(n * 4), size = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    if (!on(i)) continue
    const r = find(i), b = box.get(r)!, [x, y] = at(i, r)
    info[i * 4] = r + 1
    info[i * 4 + 1] = (x - b[0]) / Math.max(1, b[2] - b[0])
    info[i * 4 + 2] = (y - b[1]) / Math.max(1, b[3] - b[1])
    size[i * 4] = Math.sqrt(b[4]) / biggest
  }
  return { info, size, count: box.size }
}
