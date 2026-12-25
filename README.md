# ProTex

A node-based texture and VFX image processor that runs in the browser. Connect noise, shape, filter and warp nodes into a graph, preview the result flat, on a lit 3D mesh or as a glowing sprite, animate it, and export maps or flipbooks. It works in the spirit of Substance 3D Designer and IlluGen.

Everything runs on your GPU through WebGL 2. There is no server, and pictures never leave your machine.

## Run it

```sh
npm install
npm run dev            # development server
npm run build          # static site in dist/
npm run build:single   # one self-contained HTML file in dist-single/
npm run thumbs         # redraw the node menu's thumbnails (also needs Chromium)
npm test               # unit tests
npm run test:e2e       # browser tests (run `npx playwright install chromium` once first)
```

## What it does

- **Over 70 nodes**: tiling noise, patterns, a tile sampler, blending and colour, blurs, distance fields, reaction diffusion, warps, flow maps, lightning, dissolve, normal, AO and curvature. Base material gives a full set of PBR maps from a preset or a few settings. A custom GLSL node covers the rest.
- **Flood fill**: finds every separate shape in a mask, then gives each one its own gradient, random grey or colour, sampled colour, size, position, number, or a picture placed inside it. Link the `Shape data` output to any of the "Flood fill to…" nodes.
- **Animation**: the diamond beside any numeric setting animates it over the timeline. Noise `Evolution` from 0 to 1 loops seamlessly.
- **Sliders**: double-click or double-tap one to put it back to its default. Undo brings the old value back.
- **Preview**: 2D with tiling, channels and pixel values. 3D with displacement and physically based lighting.
- **Export**: 8 or 16-bit PNG maps up to your GPU's limit, frame sequences, and flipbook sheets with optional RGBA packing.
- **Files**: graphs save as `.protex.json` with pictures embedded. Your current graph is also kept in the browser between visits.

## How it is built

| Folder | Contents |
| --- | --- |
| `src/nodes` | The node library. Each node is a small object with its ports, settings and GLSL. |
| `src/engine` | WebGL wrapper, cached graph evaluation, viewers and exporters. |
| `src/graph` | Document format, state with undo, saving and example graphs. |
| `src/ui` | React interface, with React Flow for the canvas. |

### Add a node

Add an entry to one of the lists in `src/nodes`. This is a complete node:

```ts
{
  type: 'invert', label: 'Invert', category: 'Adjust', description: 'Flips light and dark.',
  inputs: [any('src', 'Image')], outputs: outAuto, params: [float('amount', 'Amount', 1, 0, 1)],
  frag: `vec4 run(vec2 uv) { vec4 c = S_src(uv); return vec4(mix(c.rgb, 1.0 - c.rgb, amount), c.a); }`,
}
```

For each input `x`, `S_x(uv)` reads colour, `G_x(uv)` reads greyscale and `has_x` says whether it is connected. Settings become uniforms with the same name. Flood fill nodes take a `data` input and read it with `cell()`; see `src/nodes/flood.ts`. Nodes that need several passes use `shaders` and `passes` instead of `frag`; see `blur`. The browser tests compile every node automatically.

The node menu shows a thumbnail of each node. Add a small sample graph for the new node to `scripts/thumbs.mjs`, run `npm run thumbs`, and commit `src/assets`. Do the same when a change alters how a node looks. The thumbnails are drawn ahead of time so that opening the menu costs no GPU work.
