import { any, bool, choice, color, float, gray, int, outAuto, outColor, outGray, seed, type NodeDef } from './types'

export const NOISE: NodeDef[] = [
  {
    type: 'fractal', label: 'Fractal noise', category: 'Noise', keywords: 'perlin fbm clouds billow ridged turbulence value',
    description: 'Layered tiling noise. Animate Evolution from 0 to 1 for a seamless loop.',
    inputs: [], outputs: outGray,
    params: [
      choice('basis', 'Basis', ['Perlin', 'Value']), choice('mode', 'Style', ['Smooth', 'Billow', 'Ridged']),
      int('sx', 'Scale X', 4, 1, 64), int('sy', 'Scale Y', 4, 1, 64), int('oct', 'Octaves', 6, 1, 10),
      float('gain', 'Roughness', 0.5, 0, 1), float('contrast', 'Contrast', 1, 0, 4), float('bal', 'Balance', 0, -0.5, 0.5),
      float('evo', 'Evolution', 0, 0, 1), seed(),
    ],
    frag: `vec4 run(vec2 uv) {
      float n = fbm(uv, ivec2(sx, sy), oct, gain, evo, seed, basis, mode);
      return grey(sat((n - 0.5) * contrast + 0.5 + bal));
    }`,
  },
  {
    type: 'warpnoise', label: 'Swirl noise', category: 'Noise', keywords: 'domain warp smoke marble liquid',
    description: 'Noise distorted by itself. Good for smoke, marble and magic.',
    inputs: [], outputs: outGray,
    params: [int('scale', 'Scale', 3, 1, 32), int('oct', 'Octaves', 5, 1, 8), float('warp', 'Swirl', 0.35, 0, 1.5), float('gain', 'Roughness', 0.5, 0, 1), float('contrast', 'Contrast', 1.3, 0, 4), float('evo', 'Evolution', 0, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      ivec2 s = ivec2(scale);
      vec2 q = vec2(fbm(uv, s, 4, .5, evo, seed + 3, 0, 0), fbm(uv, s, 4, .5, evo, seed + 7, 0, 0)) - .5;
      vec2 u1 = uv + q * warp;
      vec2 r = vec2(fbm(u1, s, 4, .5, evo, seed + 13, 0, 0), fbm(u1, s, 4, .5, evo, seed + 19, 0, 0)) - .5;
      float n = fbm(uv + r * warp, s, oct, gain, evo, seed, 0, 0);
      return grey(sat((n - .5) * contrast + .5));
    }`,
  },
  {
    type: 'voronoi', label: 'Voronoi', category: 'Noise', keywords: 'cells worley crackle cellular crystal',
    description: 'Cell noise with several outputs: distance, cracks between cells, and a random value per cell.',
    inputs: [], params: [
      int('sx', 'Scale X', 8, 1, 64), int('sy', 'Scale Y', 8, 1, 64), float('jitter', 'Randomness', 1, 0, 1),
      choice('metric', 'Distance', ['Round', 'Diamond', 'Square']), float('crack', 'Crack width', 0.06, 0, 0.5), float('soft', 'Crack softness', 0.05, 0, 0.5),
      float('evo', 'Evolution', 0, 0, 1), seed(),
    ],
    outputs: [{ id: 'f1', label: 'Distance', kind: 'gray' }, { id: 'edge', label: 'Cracks', kind: 'gray' }, { id: 'id', label: 'Random per cell', kind: 'gray' }, { id: 'f2', label: 'Ridges', kind: 'gray' }],
    frag: `vec2 cellPt(ivec2 c, ivec2 per) {
      vec3 h = hash3(ivec3(wrapi(c, per), seed));
      return mix(vec2(.5), .5 + .5 * sin(TAU * (h.xy + evo)), jitter);
    }
    float dist(vec2 d) { d = abs(d); return metric == 0 ? length(d) : metric == 1 ? d.x + d.y : max(d.x, d.y); }
    vec4 run(vec2 uv) {
      ivec2 per = ivec2(sx, sy);
      vec2 p = uv * vec2(per); ivec2 ip = ivec2(floor(p)); vec2 f = fract(p);
      float a = 9., b = 9.; ivec2 best = ivec2(0); vec2 bv = vec2(0);
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        ivec2 o = ivec2(x, y); vec2 r = vec2(o) + cellPt(ip + o, per) - f; float d = dist(r);
        if (d < a) { b = a; a = d; best = o; bv = r; } else if (d < b) b = d;
      }
      if (uOut == 0) return grey(sat(a));
      if (uOut == 2) return grey(hash3(ivec3(wrapi(ip + best, per), seed + 57)).z);
      if (uOut == 3) return grey(sat(b - a));
      float e = 9.;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        ivec2 o = best + ivec2(x, y); vec2 r = vec2(o) + cellPt(ip + o, per) - f;
        if (dot(r - bv, r - bv) > 1e-5) e = min(e, dot(.5 * (bv + r), normalize(r - bv)));
      }
      return grey(1. - smoothstep(crack, crack + soft + 1e-4, e));
    }`,
  },
  {
    type: 'caustics', label: 'Caustics', category: 'Noise', keywords: 'water light energy plasma',
    description: 'Rippling light, like the floor of a pool. Loops when Evolution runs 0 to 1.',
    inputs: [], outputs: outGray,
    params: [int('scale', 'Scale', 1, 1, 8), int('iter', 'Detail', 5, 2, 10), float('sharp', 'Sharpness', 1.4, 0.4, 3), float('evo', 'Evolution', 0, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      vec2 p = mod(uv * TAU * float(scale), TAU) - 250.; vec2 i = p; float c = 1.;
      for (int n = 0; n < iter; n++) {
        float t = float(seed) * 1.7 + 23. * (1. - 3.5 / float(n + 1)) + TAU * evo * (n % 2 == 0 ? 1. : -1.);
        i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
        c += 1. / length(vec2(p.x / (sin(i.x + t) / .005), p.y / (cos(i.y + t) / .005)));
      }
      c = 1.17 - pow(c / float(iter), 1.4);
      return grey(sat(pow(abs(c), 8. / sharp) * 1.2));
    }`,
  },
  {
    type: 'white', label: 'White noise', category: 'Noise', keywords: 'grain static random dither',
    description: 'A random value per pixel, or per block at lower scales.',
    inputs: [], outputs: outGray,
    params: [int('scale', 'Cells', 512, 2, 2048), float('density', 'Density', 1, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) { vec3 h = hash3(ivec3(ivec2(floor(uv * float(scale))), seed)); return grey(h.y <= density ? h.x : 0.); }`,
  },
  {
    type: 'scratches', label: 'Scratches', category: 'Noise', keywords: 'fibers hair lines grunge wear streaks',
    description: 'Scattered thin lines for wear, fibres and speed streaks.',
    inputs: [], outputs: outGray,
    params: [int('grid', 'Density', 8, 1, 32), int('layers', 'Layers', 4, 1, 8), float('len', 'Length', 0.8, 0.05, 1), float('width', 'Width', 0.012, 0.002, 0.1), float('angle', 'Angle', 0, -180, 180), float('spread', 'Angle spread', 1, 0, 1), float('vary', 'Brightness variation', 0.7, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      float v = 0.;
      for (int l = 0; l < layers; l++) {
        vec2 p = uv * float(grid) + vec2(.37, .61) * float(l); ivec2 ip = ivec2(floor(p));
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          ivec2 c = ip + ivec2(x, y);
          vec3 h = hash3(ivec3(wrapi(c, ivec2(grid)), seed * 31 + l)); vec3 k = hash3(ivec3(wrapi(c, ivec2(grid)), seed * 31 + l + 991));
          vec2 d = rot(-(radians(angle) + (k.x - .5) * PI * spread)) * (p - vec2(c) - h.xy);
          float along = 1. - smoothstep(.2, 1., abs(d.x) / max(len, 1e-3));
          v = max(v, along * (1. - smoothstep(0., width, abs(d.y + d.x * d.x * (k.y - .5) * .4))) * mix(1., h.z, vary));
        }
      }
      return grey(v);
    }`,
  },
]

export const PATTERNS: NodeDef[] = [
  {
    type: 'shape', label: 'Shape', category: 'Pattern', keywords: 'circle square polygon star ring gaussian cone hemisphere disc triangle',
    description: 'A single centred shape with a soft edge.',
    inputs: [], outputs: outGray,
    params: [
      choice('kind', 'Shape', ['Circle', 'Rectangle', 'Polygon', 'Star', 'Ring', 'Gaussian', 'Cone', 'Hemisphere', 'Pyramid']),
      float('w', 'Width', 0.7, 0.01, 1.5), float('h', 'Height', 0.7, 0.01, 1.5),
      float('angle', 'Rotation', 0, -180, 180), float('soft', 'Edge softness', 0.02, 0, 1, (p) => (p.kind as number) < 5),
      int('sides', 'Sides', 6, 3, 24, (p) => p.kind === 2 || p.kind === 3), float('inner', 'Inner size', 0.5, 0.05, 1, (p) => p.kind === 3 || p.kind === 4),
      float('round_', 'Corner rounding', 0, 0, 1, (p) => p.kind === 1),
    ],
    frag: `vec4 run(vec2 uv) {
      vec2 p = rot(-radians(angle)) * (uv - .5) * 2. / vec2(w, h);
      float r = length(p), d;
      if (kind == 5) return grey(exp(-r * r * 4.));
      if (kind == 6) return grey(sat(1. - r));
      if (kind == 7) return grey(sqrt(max(0., 1. - r * r)));
      if (kind == 8) return grey(sat(1. - max(abs(p.x), abs(p.y))));
      if (kind == 0) d = r;
      else if (kind == 1) { vec2 q = abs(p) - (1. - round_); d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) + 1. - round_; }
      else if (kind == 4) { float t = (1. - inner) * .5; d = abs(r - (1. - t)) / max(t, 1e-3); }
      else {
        float n = float(sides), a = atan(p.x, p.y), seg = TAU / n; a = abs(mod(a + seg * .5, seg) - seg * .5);
        if (kind == 2) d = r * cos(a) / cos(PI / n);
        else { vec2 q = r * vec2(cos(a), sin(a)), t = inner * vec2(cos(PI / n), sin(PI / n)); vec2 e = t - vec2(1, 0); d = (q.x * -e.y + q.y * e.x) / -e.y; d = abs(d); }
      }
      float px = 2. / uRes.x / min(w, h);
      return grey(1. - smoothstep(1. - soft - px, 1. + px * .5, d));
    }`,
  },
  {
    type: 'gradient', label: 'Gradient', category: 'Pattern', keywords: 'linear radial angular ramp mask',
    description: 'Linear, mirrored, radial or angular ramp.',
    inputs: [], outputs: outGray,
    params: [choice('kind', 'Type', ['Linear', 'Mirrored', 'Radial', 'Angular']), float('angle', 'Angle', 0, -180, 180), int('rep', 'Repeat', 1, 1, 32), float('phase', 'Offset', 0, 0, 1), float('power', 'Falloff', 1, 0.1, 6), bool('flip', 'Reverse', false)],
    frag: `vec4 run(vec2 uv) {
      vec2 p = rot(-radians(angle)) * (uv - .5);
      float v = kind == 0 ? p.x + .5 : kind == 1 ? 1. - abs(p.x) * 2. : kind == 2 ? 1. - length(p) * 2. : fract(atan(p.y, p.x) / TAU + .5);
      v = sat(v);
      if (rep > 1 || phase > 0.) v = fract(v * float(rep) + phase);
      if (flip) v = 1. - v;
      return grey(pow(v, power));
    }`,
  },
  {
    type: 'bricks', label: 'Bricks', category: 'Pattern', keywords: 'tiles wall planks stone pavement',
    description: 'Bricks, tiles or planks with bevels, plus a random value per brick.',
    inputs: [], outputs: [{ id: 'height', label: 'Height', kind: 'gray' }, { id: 'rand', label: 'Random per brick', kind: 'gray' }, { id: 'tilt', label: 'Random tilt', kind: 'gray' }],
    params: [int('cols', 'Columns', 4, 1, 32), int('rows', 'Rows', 8, 1, 64), float('offset', 'Row offset', 0.5, 0, 1), float('gap', 'Gap', 0.06, 0, 0.5), float('bevel', 'Bevel', 0.12, 0, 0.5), float('corner', 'Corner rounding', 0.12, 0, 0.5), float('lum', 'Height variation', 0.25, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      vec2 p = uv * vec2(cols, rows); int row = int(floor(p.y));
      p.x += (row & 1) == 1 ? offset : 0.;
      ivec2 c = ivec2(wrapi(int(floor(p.x)), cols), wrapi(row, rows)); vec2 f = fract(p) - .5;
      vec3 h = hash3(ivec3(c, seed));
      if (uOut == 1) return grey(h.x);
      float asp = float(rows) / float(cols);
      vec2 scale = asp > 1. ? vec2(asp, 1.) : vec2(1., 1. / asp);
      vec2 q = abs(f) * scale - scale * .5 + gap * .5 + corner;
      float d = -(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - corner);
      float m = bevel > 0. ? sat(d / bevel) : step(0., d); m = m * (2. - m);
      if (uOut == 2) return grey(sat(m * (.5 + dot(f, h.yz - .5) * 1.6)));
      return grey(m * (1. - lum * h.x));
    }`,
  },
  {
    type: 'hex', label: 'Hexagons', category: 'Pattern', keywords: 'honeycomb tiles scifi shield',
    description: 'Tiling hexagon grid, with a random value per cell.',
    inputs: [], outputs: [{ id: 'height', label: 'Height', kind: 'gray' }, { id: 'rand', label: 'Random per cell', kind: 'gray' }, { id: 'lines', label: 'Outline', kind: 'gray' }],
    params: [int('scale', 'Scale', 5, 1, 32), float('gap', 'Gap', 0.05, 0, 0.5), float('bevel', 'Bevel', 0.1, 0, 0.5), float('line', 'Outline width', 0.05, 0.005, 0.3), seed()],
    frag: `vec4 run(vec2 uv) {
      // Slightly squashed so that whole cells fit a square tile.
      ivec2 n = ivec2(scale * 2, max(1, int(round(float(scale) * 1.1547))));
      vec2 s = vec2(1., 1.7320508), p = uv * vec2(n) * s;
      vec4 hc = floor(vec4(p, p - vec2(.5, .8660254)) / s.xyxy) + .5;
      vec4 h = vec4(p - hc.xy * s, p - (hc.zw + .5) * s);
      bool first = dot(h.xy, h.xy) < dot(h.zw, h.zw);
      vec2 g = abs(first ? h.xy : h.zw); vec2 id = first ? hc.xy : hc.zw + .5;
      float d = .5 - max(dot(g, s * .5), g.x);
      ivec2 cell = wrapi(ivec2(floor(id * 2.)), n * 2);
      if (uOut == 1) return grey(hash3(ivec3(cell, seed)).x);
      if (uOut == 2) return grey(1. - smoothstep(line * .5 - .01, line * .5 + .01, d));
      return grey(bevel > 0. ? sat((d - gap * .5) / bevel) : step(gap * .5, d));
    }`,
  },
  {
    type: 'checker', label: 'Checker and stripes', category: 'Pattern', keywords: 'grid lines dots',
    description: 'Checkerboard, stripes, grid lines or dots.',
    inputs: [], outputs: outGray,
    params: [choice('kind', 'Pattern', ['Checker', 'Stripes', 'Diagonal', 'Grid', 'Dots']), int('sx', 'Repeat X', 8, 1, 64), int('sy', 'Repeat Y', 8, 1, 64), float('width', 'Width', 0.5, 0.01, 1), float('soft', 'Softness', 0.02, 0, 1), float('phase', 'Offset', 0, 0, 1)],
    frag: `float band(float x, float w) { float d = abs(fract(x) - .5) * 2.; return 1. - smoothstep(w - soft * .5 - .004, w + soft * .5 + .004, d); }
    vec4 run(vec2 uv) {
      vec2 p = uv * vec2(sx, sy) + vec2(phase, 0.);
      if (kind == 0) { ivec2 c = ivec2(floor(p)); return grey(float((c.x + c.y) & 1)); }
      if (kind == 1) return grey(band(p.x, width));
      if (kind == 2) return grey(band(p.x + p.y, width));
      if (kind == 3) return grey(max(1. - band(p.x, 1. - width * .5), 1. - band(p.y, 1. - width * .5)));
      return grey(1. - smoothstep(width - soft - .01, width + .01, length(fract(p) - .5) * 2.));
    }`,
  },
  {
    type: 'weave', label: 'Weave', category: 'Pattern', keywords: 'fabric cloth textile basket',
    description: 'Woven threads as a height map.',
    inputs: [], outputs: outGray,
    params: [int('scale', 'Threads', 8, 1, 64), float('gap', 'Gap', 0.12, 0, 0.8), float('curve', 'Roundness', 0.7, 0, 1), float('fibre', 'Fibre detail', 0.15, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      vec2 p = uv * float(scale * 2); ivec2 c = ivec2(floor(p)); vec2 f = fract(p) - .5; float w = 1. - gap;
      float up = ((c.x + c.y) & 1) == 0 ? 1. : -1.;
      float ax = abs(f.y) * 2. / w, ay = abs(f.x) * 2. / w;
      float hx = ax < 1. ? mix(1., sqrt(1. - ax * ax), curve) * (.6 + .4 * up * cos(f.x * PI)) : 0.;
      float hy = ay < 1. ? mix(1., sqrt(1. - ay * ay), curve) * (.6 - .4 * up * cos(f.y * PI)) : 0.;
      float nx = fbm(uv, ivec2(scale * 2, scale * 16), 3, .5, 0., seed, 1, 0), ny = fbm(uv, ivec2(scale * 16, scale * 2), 3, .5, 0., seed + 5, 1, 0);
      return grey(sat(max(hx * mix(1., nx, fibre), hy * mix(1., ny, fibre))));
    }`,
  },
  {
    type: 'scatter', label: 'Tile sampler', category: 'Pattern', keywords: 'splatter scatter grid instances sprites tile generator',
    description: 'Repeats an image over a grid with random position, size, rotation and brightness. Maps can drive each one.',
    inputs: [any('pattern', 'Pattern', 1), gray('mask', 'Mask', 1), gray('size', 'Size map', 1), gray('turn', 'Rotation map')], outputs: outAuto,
    params: [
      int('nx', 'Columns', 6, 1, 32), int('ny', 'Rows', 6, 1, 32), int('layers', 'Layers', 1, 1, 6),
      float('scale', 'Size', 1, 0.05, 3), float('scaleR', 'Size variation', 0.3, 0, 1), float('stretch', 'Stretch', 0, -0.9, 0.9), float('pos', 'Position variation', 0.5, 0, 1),
      float('angle', 'Rotation', 0, -360, 360), float('angleR', 'Rotation variation', 1, 0, 1), float('lum', 'Brightness variation', 0.4, 0, 1), float('amount', 'Amount', 1, 0, 1), float('offset', 'Row offset', 0, 0, 1),
      choice('mix_', 'Overlap', ['Lightest', 'Add', 'Stack']), seed(),
    ],
    frag: `vec4 run(vec2 uv) {
      vec4 acc = vec4(0, 0, 0, has_pattern && k_pattern == 0 ? 0. : 1.); ivec2 n = ivec2(nx, ny);
      for (int l = 0; l < layers; l++) {
        vec2 shift = hash3(ivec3(l, 7, seed)).xy * float(min(l, 1));
        vec2 p = uv * vec2(n) + shift; ivec2 ip = ivec2(floor(p));
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
          ivec2 c = ip + ivec2(x, y), w = wrapi(c, n);
          vec3 h = hash3(ivec3(w, seed * 61 + l)), g = hash3(ivec3(w, seed * 61 + l + 4001));
          if (g.x > amount) continue;
          vec2 centre = vec2(c) + .5 + (h.xy - .5) * pos; centre.x += (w.y & 1) == 1 ? offset : 0.;
          vec2 cuv = (centre - shift) / vec2(n);
          float m = G_mask(cuv); if (m < .01) continue;
          float s = scale * mix(1., h.z, scaleR) * G_size(cuv); if (s < .001) continue;
          float a = radians(angle) + (g.y - .5) * TAU * angleR + G_turn(cuv) * TAU;
          vec2 d = rot(-a) * (p - centre) / s / vec2(1. + max(stretch, 0.), 1. - min(stretch, 0.)) * vec2(1. + max(-stretch, 0.), 1. + max(stretch, 0.));
          if (max(abs(d.x), abs(d.y)) > .5) continue;
          vec4 t = S_pattern(d + .5); float b = mix(1., g.z, lum) * m;
          if (mix_ == 0) acc = max(acc, vec4(t.rgb * t.a * b, t.a * m));
          else if (mix_ == 1) acc = vec4(acc.rgb + t.rgb * t.a * b, max(acc.a, t.a * m));
          else { float k = k_pattern == 1 ? smoothstep(0., .1, t.r) * m : t.a * m; acc = vec4(mix(acc.rgb, t.rgb * b, k), max(acc.a, k)); }
        }
      }
      return acc;
    }`,
  },
  {
    type: 'radialarray', label: 'Radial array', category: 'Pattern', keywords: 'circular splatter ring clock magic circle',
    description: 'Copies an image around a circle.',
    inputs: [any('pattern', 'Pattern', 1)], outputs: outAuto,
    params: [int('count', 'Count', 8, 1, 64), float('radius', 'Radius', 0.35, 0, 0.7), float('sx', 'Width', 0.2, 0.01, 1), float('sy', 'Height', 0.2, 0.01, 1), float('spin', 'Ring rotation', 0, -360, 360), float('angle', 'Item rotation', 0, -360, 360), bool('face', 'Face the centre', true), float('vary', 'Size variation', 0, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      vec4 acc = vec4(0, 0, 0, k_pattern == 0 ? 0. : 1.);
      for (int i = 0; i < count; i++) {
        float a = TAU * float(i) / float(count) + radians(spin); vec2 c = .5 + radius * vec2(sin(a), cos(a));
        vec2 d = rot(-((face ? -a : 0.) + radians(angle))) * (uv - c) / (vec2(sx, sy) * mix(1., hash3(ivec3(i, 3, seed)).x, vary));
        if (max(abs(d.x), abs(d.y)) > .5) continue;
        vec4 t = S_pattern(d + .5); acc = max(acc, vec4(t.rgb * t.a, t.a));
      }
      return acc;
    }`,
  },
]

export const VFX: NodeDef[] = [
  {
    type: 'burst', label: 'Burst rays', category: 'VFX', keywords: 'flash muzzle sunburst rays impact explosion',
    description: 'Radiating spikes for flashes and impacts.',
    inputs: [], outputs: outGray,
    params: [int('count', 'Rays', 28, 3, 128), float('len', 'Length', 0.9, 0.05, 1.5), float('lenR', 'Length variation', 0.6, 0, 1), float('width', 'Ray width', 0.6, 0.05, 1), float('core', 'Core size', 0.18, 0, 1), float('soft', 'Falloff', 1.3, 0.2, 5), float('spin', 'Rotation', 0, -180, 180), seed()],
    frag: `vec4 run(vec2 uv) {
      vec2 p = (uv - .5) * 2.; float r = length(p), a = fract(atan(p.y, p.x) / TAU + radians(spin) / TAU + 1.) * float(count), v = 0.;
      for (int k = -1; k <= 1; k++) {
        int id = wrapi(int(floor(a)) + k, count); vec3 h = hash3(ivec3(id, 11, seed));
        float d = abs(fract(a) - float(k) - .5 - (h.y - .5) * .6), L = len * mix(1., h.x, lenR);
        v = max(v, sat(1. - d / (width * mix(.4, 1., h.z) * sat(1. - r / L) + 1e-4)) * pow(sat(1. - r / L), soft));
      }
      return grey(sat(v + pow(sat(1. - r / max(core * 2., 1e-3)), 2.)));
    }`,
  },
  {
    type: 'flare', label: 'Glow star', category: 'VFX', keywords: 'lens flare sparkle light glint point particle',
    description: 'A soft glowing point with optional spikes. The classic particle sprite.',
    inputs: [], outputs: outGray,
    params: [float('size', 'Core size', 0.08, 0.005, 0.5), float('glow', 'Glow', 0.5, 0, 1), int('spikes', 'Spikes', 4, 0, 16), float('len', 'Spike length', 0.9, 0, 1), float('thin', 'Spike thinness', 60, 5, 200), float('angle', 'Rotation', 0, -180, 180)],
    frag: `vec4 run(vec2 uv) {
      vec2 p = rot(-radians(angle)) * (uv - .5) * 2.; float r = length(p), fade = pow(sat(1. - r), 2.);
      float v = exp(-r * r / (size * size)) + glow * fade * size / (r + size);
      if (spikes > 0) { float s = TAU / float(spikes), a = mod(atan(p.y, p.x) + s * .5, s) - s * .5; float d = abs(sin(a)) * r; v += exp(-d * thin) * pow(sat(1. - r / max(len, .01)), 2.) * step(cos(a), 1.); }
      return grey(sat(v));
    }`,
  },
  {
    type: 'lightning', label: 'Lightning beam', category: 'VFX', keywords: 'electric bolt beam arc laser',
    description: 'A jagged horizontal bolt with branches and glow. Tiles left to right.',
    inputs: [], outputs: outGray,
    params: [int('scale', 'Jaggedness', 5, 1, 24), float('amp', 'Wander', 0.35, 0, 1), int('strands', 'Strands', 3, 1, 8), float('width', 'Core width', 0.006, 0.001, 0.05), float('glow', 'Glow', 0.35, 0, 1), float('taper', 'Taper ends', 0, 0, 1), float('evo', 'Evolution', 0, 0, 1), seed()],
    frag: `vec4 run(vec2 uv) {
      float v = 0., t = mix(1., pow(sin(uv.x * PI), .6), taper);
      for (int i = 0; i < strands; i++) {
        float main_ = fbm(vec2(uv.x, .37), ivec2(scale, 1), 7, .6, evo, seed, 0, 0) - .5;
        float own = fbm(vec2(uv.x, .37), ivec2(scale + i, 1), 7, .6, evo, seed + i * 23, 0, 0) - .5;
        float y = .5 + mix(main_, own, i == 0 ? 0. : .55) * amp * t; float d = abs(uv.y - y);
        float k = i == 0 ? 1. : .5 * smoothstep(.35, .6, fbm(vec2(uv.x, .7), ivec2(3, 1), 2, .5, evo, seed + i * 41, 0, 0));
        v += k * t * (smoothstep(width * 1.6, width * .4, d) + glow * (width * 2.5 / (d + width * 2.5)) * sat(1. - d * 2.4));
      }
      return grey(sat(v));
    }`,
  },
  {
    type: 'dissolve', label: 'Dissolve', category: 'VFX', keywords: 'erosion alpha burn fade erode',
    description: 'Eats a shape away using noise, and outputs the burning edge. Animate Amount.',
    inputs: [gray('shape', 'Shape', 1), gray('noise', 'Noise', 0.5)],
    outputs: [{ id: 'mask', label: 'Mask', kind: 'gray' }, { id: 'edge', label: 'Burn edge', kind: 'gray' }],
    params: [float('amount', 'Amount', 0.4, 0, 1), float('soft', 'Softness', 0.08, 0.001, 1), float('width', 'Edge width', 0.12, 0, 1), bool('byshape', 'Eat from the edges', true)],
    frag: `vec4 run(vec2 uv) {
      float s = G_shape(uv), n = G_noise(uv), v = byshape ? sat(n + (s - 1.) * .5) * step(1e-4, s) : n;
      float a = mix(-soft, 1., amount), m = smoothstep(a, a + soft, v);
      if (uOut == 0) return grey(byshape ? m * smoothstep(0., .1, s) : m * s);
      return grey((m - smoothstep(a + width, a + width + soft, v)) * smoothstep(0., .1, s));
    }`,
  },
  {
    type: 'flowmap', label: 'Flow map', category: 'VFX', keywords: 'vector field vortex curl direction distortion',
    description: 'Directions stored in red and green, for Flow distort, Vector warp or your game engine.',
    inputs: [gray('height', 'Height', 0.5)], outputs: outColor,
    params: [choice('kind', 'Type', ['Vortex', 'Outward', 'Curl of height', 'Slope of height', 'Constant']), float('strength', 'Strength', 1, -2, 2), float('angle', 'Turn', 0, -180, 180), bool('fade', 'Fade to edges', true, (p) => p.kind === 0 || p.kind === 1)],
    frag: `vec4 run(vec2 uv) {
      vec2 p = (uv - .5) * 2., v; float r = length(p), e = 1. / 256.;
      vec2 g = vec2(G_height(uv + vec2(e, 0)) - G_height(uv - vec2(e, 0)), G_height(uv + vec2(0, e)) - G_height(uv - vec2(0, e))) * 16.;
      if (kind == 0) v = vec2(-p.y, p.x) / max(r, 1e-3) * min(r * 4., 1.); else if (kind == 1) v = p / max(r, 1e-3) * min(r * 4., 1.);
      else if (kind == 2) v = vec2(g.y, -g.x); else if (kind == 3) v = g; else v = vec2(1, 0);
      if (kind < 2 && fade) v *= smoothstep(1., .5, r);
      v = rot(radians(angle)) * v * strength; float l = length(v); if (l > 1.) v /= l;
      return vec4(.5 + .5 * v, 0., 1.);
    }`,
  },
  {
    type: 'flow', label: 'Flow distort', category: 'VFX', keywords: 'flowmap animate stream river two phase',
    description: 'Moves an image along a flow map without a visible seam. Animate Phase from 0 to 1.',
    inputs: [any('src', 'Image'), any('flow', 'Flow map', 0.5)], outputs: outAuto,
    params: [float('strength', 'Distance', 0.15, 0, 1), float('phase', 'Phase', 0, 0, 1)],
    frag: `vec4 run(vec2 uv) {
      vec2 d = (S_flow(uv).rg * 2. - 1.) * strength; float a = fract(phase), b = fract(phase + .5);
      return mix(S_src(uv - d * (a - .5)), S_src(uv - d * (b - .5) + .5 * vec2(0)), abs(1. - 2. * a));
    }`,
  },
  {
    type: 'glow', label: 'Glow', category: 'VFX', keywords: 'bloom light halo',
    description: 'Adds light bleeding out of bright areas.',
    inputs: [any('src', 'Image')], outputs: outAuto,
    params: [float('radius', 'Radius', 0.06, 0, 0.3), float('amount', 'Amount', 0.7, 0, 4), float('cut', 'Threshold', 0.3, 0, 1)],
    shaders: {
      cut: `vec4 run(vec2 uv) { vec4 c = S_src(uv); return vec4(c.rgb * smoothstep(cut, cut + .2, max(c.r, max(c.g, c.b))) * c.a, c.a); }`,
      blur: BLUR(),
      add: `vec4 run(vec2 uv) { vec4 c = S_src(uv), g = texture(tA, uv) * amount; if (k_src == 1) return grey(c.r + g.r); return vec4(c.rgb + g.rgb, max(c.a, sat(max(g.r, max(g.g, g.b))))); }`,
    },
    passes(c) {
      const f = c.out[0].format
      const w = Math.max(1, c.w >> 1), h = Math.max(1, c.h >> 1)
      const a = c.temp(f, w, h), b = c.temp(f, w, h)
      c.draw('cut', a)
      const r = c.params.radius as number
      for (const s of [0.5, 0.25]) {
        c.draw('blur', b, { a, p: [r * s, 0, 0, 0] })
        c.draw('blur', a, { a: b, p: [0, r * s, 0, 0] })
      }
      c.draw('add', c.out[0], { a })
    },
  },
]

/** One direction of a Gaussian. uP.xy is the sigma in UV units. */
export function BLUR() {
  return `vec4 run(vec2 uv) {
    float px = length(uP.xy * uRes); if (px < .05) return texture(tA, uv);
    int n = int(min(ceil(px * 3.), 40.)); vec4 s = texture(tA, uv); float t = 1.;
    for (int i = 1; i <= n; i++) {
      float x = 3. * float(i) / float(n); if (px * 3. < float(n)) x = float(i) / px;
      float w = exp(-.5 * x * x); vec2 o = uP.xy * x; s += (texture(tA, uv + o) + texture(tA, uv - o)) * w; t += 2. * w;
    }
    return s / t;
  }`
}

export const INPUTS: NodeDef[] = [
  {
    type: 'image', label: 'Image', category: 'Input', keywords: 'photo upload file bitmap picture import',
    description: 'Your own picture. Drop a file on the graph, or choose one here. A sample landscape shows until you do.',
    inputs: [], outputs: outColor,
    params: [{ kind: 'image', id: 'url', label: 'File', default: '' }, choice('fit', 'Fit', ['Fill', 'Contain', 'Stretch'])],
    shaders: {
      show: `vec4 run(vec2 uv) {
        float img = uP.x, frame = uRes.x / uRes.y; vec2 p = uv - .5;
        if (fit != 2) { bool wide = img > frame; if (fit == 1) wide = !wide; p *= wide ? vec2(frame / img, 1.) : vec2(1., img / frame); }
        if (max(abs(p.x), abs(p.y)) > .5) return vec4(0);
        return texture(tA, p + .5);
      }`,
      sample_: `vec4 run(vec2 uv) {
        vec3 c = mix(vec3(.98, .72, .47), vec3(.23, .42, .66), smoothstep(.35, 1., uv.y));
        vec2 s = uv - vec2(.66, .56); c = mix(c, vec3(1., .93, .74), smoothstep(.092, .088, length(s))); c += vec3(.3, .16, .05) * exp(-dot(s, s) * 14.);
        c = mix(c, vec3(1., .86, .76), .55 * smoothstep(.52, .75, fbm(uv, ivec2(2, 7), 6, .5, 0., 4, 0, 0)) * smoothstep(.45, .8, uv.y));
        for (int i = 0; i < 5; i++) {
          float f = float(i), y = .52 - f * .1 + (fbm(vec2(uv.x + f * .23, .3), ivec2(2 + i, 1), 7, .48, 0., 20 + i, 0, 0) - .5) * (.42 - f * .05);
          vec3 m = mix(vec3(.72, .5, .5), vec3(.07, .16, .2), (f + .6) / 5.); m += (fbm(uv, ivec2(12, 20), 4, .6, 0., 31 + i, 0, 0) - .5) * .12;
          c = mix(c, m, smoothstep(y + .002, y - .002, uv.y));
        }
        return vec4(sat(c), 1.);
      }`,
    },
    passes(c) {
      const img = c.params.url ? c.image(c.params.url as string) : null
      if (!img) return c.draw('sample_', c.out[0])
      c.draw('show', c.out[0], { a: c.uploadImage(img, img.width, img.height), p: [img.width / img.height, 0, 0, 0] })
    },
  },
  {
    type: 'text', label: 'Text', category: 'Input', keywords: 'type letters word font symbol rune',
    description: 'Words or symbols as a mask.',
    inputs: [], outputs: outGray,
    params: [{ kind: 'text', id: 'text', label: 'Text', default: 'ProTex' }, choice('font', 'Font', ['Sans', 'Serif', 'Monospace', 'Condensed']), float('size', 'Size', 0.25, 0.02, 1.2), int('weight', 'Weight', 800, 100, 900), float('spacing', 'Letter spacing', 0, -0.2, 1), float('x', 'X', 0.5, 0, 1), float('y', 'Y', 0.5, 0, 1)],
    shaders: { show: `vec4 run(vec2 uv) { return grey(texture(tA, uv).r); }` },
    passes(c) {
      const cv = document.createElement('canvas')
      cv.width = c.w
      cv.height = c.h
      const x = cv.getContext('2d')!
      const p = c.params
      const px = (p.size as number) * c.h
      const family = ['Geist Variable, system-ui, sans-serif', 'Georgia, serif', 'ui-monospace, Menlo, Consolas, monospace', 'Impact, Haettenschweiler, Arial Narrow, sans-serif'][p.font as number]
      x.fillRect(0, 0, c.w, c.h)
      x.fillStyle = '#fff'
      x.font = `${p.weight} ${px}px ${family}`
      if ('letterSpacing' in x) x.letterSpacing = `${(p.spacing as number) * px}px`
      x.textAlign = 'center'
      x.textBaseline = 'middle'
      const lines = String(p.text).split('\n')
      lines.forEach((l, i) => x.fillText(l, (p.x as number) * c.w, (1 - (p.y as number)) * c.h + (i - (lines.length - 1) / 2) * px * 1.05))
      c.draw('show', c.out[0], { a: c.uploadImage(cv, c.w, c.h) })
    },
  },
  {
    type: 'color', label: 'Solid colour', category: 'Input', keywords: 'uniform flat color constant',
    description: 'One flat colour.', inputs: [], outputs: outColor, params: [color('col', 'Colour', [0.8, 0.35, 0.25]), float('alpha', 'Opacity', 1, 0, 1)],
    frag: `vec4 run(vec2 uv) { return vec4(col, alpha); }`,
  },
  {
    type: 'value', label: 'Solid value', category: 'Input', keywords: 'uniform grey gray constant float',
    description: 'One flat grey value, for roughness or metalness.', inputs: [], outputs: outGray, params: [float('v', 'Value', 0.5, 0, 1)],
    frag: `vec4 run(vec2 uv) { return grey(v); }`,
  },
  {
    type: 'atlas', label: 'Flipbook player', category: 'Input', keywords: 'sprite sheet sequence animation subuv',
    description: 'Plays a sprite sheet. Animate Time from 0 to 1.',
    inputs: [any('src', 'Sheet')], outputs: outAuto,
    params: [int('cols', 'Columns', 4, 1, 16), int('rows', 'Rows', 4, 1, 16), float('time', 'Time', 0, 0, 1), bool('blend', 'Blend frames', true)],
    frag: `vec4 cell(vec2 uv, int i) { i = i % (cols * rows); return S_src((vec2(i % cols, rows - 1 - i / cols) + clamp(uv, .002, .998)) / vec2(cols, rows)); }
    vec4 run(vec2 uv) { float f = time * float(cols * rows); int i = int(floor(f)); return blend ? mix(cell(uv, i), cell(uv, i + 1), fract(f)) : cell(uv, i); }`,
  },
]
