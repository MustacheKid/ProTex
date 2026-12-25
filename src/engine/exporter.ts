import { zipSync } from 'fflate'
import { frameTime, type DocNode } from '../graph/doc'
import { slug } from '../graph/files'
import { docEdges, docNodes, state } from '../graph/store'
import { NODE_MAP } from '../nodes'
import { USAGE_KEYS } from '../nodes/filters'
import type { Surface } from '../nodes/types'
import { Evaluator } from './evaluator'
import { encodePng, type PngMode } from './png'
import { gpu, setBusy } from './runtime'

export interface ExportJob {
  kind: 'maps' | 'node' | 'flipbook' | 'sequence'
  /** Node to export for everything except `maps`. */
  node: string | null
  out: number
  width: number
  height: number
  bits: 8 | 16
  cols: number
  rows: number
  /** Stores four times as many greyscale frames by using each colour channel as its own sheet. */
  pack: boolean
}
export interface ExportResult {
  filename: string
  data: Uint8Array
  type: string
}
const pause = () => new Promise((r) => setTimeout(r))

export function outputNodes(): DocNode[] {
  return [...docNodes(state().nodes).values()].filter((n) => n.type === 'output')
}
export function mapName(n: DocNode) {
  return slug(String(n.params.name || '')) !== 'untitled' ? slug(String(n.params.name)) : USAGE_KEYS[n.params.usage as number]
}

export async function runExport(job: ExportJob, progress: (f: number) => void): Promise<ExportResult> {
  const s = state(), g = gpu(), nodes = docNodes(s.nodes), edges = docEdges(s.edges), base = slug(s.name)
  if (Math.max(job.width, job.height) > g.maxSize) throw new Error(`This GPU can export up to ${g.maxSize} pixels.`)
  const ev = new Evaluator(g)
  setBusy(true)
  const png = (surf: Surface) => {
    const data = g.read(surf)
    let mode: PngMode = 'gray'
    if (surf.format !== 'gray') {
      mode = 'rgb'
      for (let i = 3; i < data.length; i += 4) if (data[i] < 0.999) { mode = 'rgba'; break }
    }
    return encodePng(data, surf.w, surf.h, mode, job.bits)
  }
  const render = (time: number, roots: string[]) => {
    ev.run(nodes, edges, job.width, job.height, time, roots)
    for (const r of roots) if (ev.get(r)?.error) throw new Error(`${NODE_MAP.get(nodes.get(r)!.type)!.label} has an error, so it cannot be exported.`)
  }
  try {
    progress(0)
    await pause()
    if (job.kind === 'maps') {
      const outs = outputNodes()
      if (!outs.length) throw new Error('Add at least one Output node to export maps.')
      const files: Record<string, Uint8Array> = {}
      for (const [i, n] of outs.entries()) {
        render(frameTime(s.frame, s.settings), [n.id])
        let name = `${base}_${mapName(n)}`
        if (files[`${name}.png`]) name += `_${i + 1}`
        files[`${name}.png`] = png(ev.get(n.id)!.out[0])
        progress((i + 1) / outs.length)
        await pause()
      }
      const names = Object.keys(files)
      if (names.length === 1) return { filename: names[0], data: files[names[0]], type: 'image/png' }
      return { filename: `${base}_maps.zip`, data: zipSync(files, { level: 0 }), type: 'application/zip' }
    }
    const node = job.node && nodes.get(job.node)
    if (!node) throw new Error('Pick a node to export.')
    const label = node.type === 'output' ? mapName(node) : slug(NODE_MAP.get(node.type)!.label)
    if (job.kind === 'node') {
      render(frameTime(s.frame, s.settings), [node.id])
      return { filename: `${base}_${label}.png`, data: png(ev.get(node.id)!.out[job.out]), type: 'image/png' }
    }
    if (job.kind === 'sequence') {
      const files: Record<string, Uint8Array> = {}
      for (let f = 0; f < s.settings.frames; f++) {
        render(frameTime(f, s.settings), [node.id])
        files[`${base}_${label}_${String(f + 1).padStart(4, '0')}.png`] = png(ev.get(node.id)!.out[job.out])
        progress((f + 1) / s.settings.frames)
        await pause()
      }
      return { filename: `${base}_${label}_frames.zip`, data: zipSync(files, { level: 0 }), type: 'application/zip' }
    }
    const { cols, rows, pack, width: w, height: h } = job, W = cols * w, H = rows * h
    if (W * H > 16384 * 8192) throw new Error('That sheet is too large. Use fewer or smaller frames.')
    const total = cols * rows * (pack ? 4 : 1), sheet = new Uint8Array(W * H * 4)
    let alpha = false, colour = pack
    for (let f = 0; f < total; f++) {
      // Spread the timeline over the sheet, whatever its frame count is.
      render(frameTime(f, { ...s.settings, frames: total }), [node.id])
      const surf = ev.get(node.id)!.out[job.out], d = g.read(surf), cell = pack ? f % (cols * rows) : f, ch = pack ? Math.floor(f / (cols * rows)) : 0
      if (surf.format !== 'gray') colour = true
      const ox = (cell % cols) * w, oy = (rows - 1 - Math.floor(cell / cols)) * h
      const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255)
      for (let y = 0; y < h; y++)
        for (let x = 0, i = y * w * 4, o = ((oy + y) * W + ox) * 4; x < w; x++, i += 4, o += 4) {
          if (pack) sheet[o + ch] = byte(surf.format === 'gray' ? d[i] : 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])
          else {
            for (let c = 0; c < 4; c++) sheet[o + c] = byte(d[i + c])
            if (d[i + 3] < 0.999) alpha = true
          }
        }
      progress((f + 1) / total)
      await pause()
    }
    const mode: PngMode = pack || alpha ? 'rgba' : colour ? 'rgb' : 'gray'
    return { filename: `${base}_${label}_${cols}x${rows}${pack ? '_packed' : ''}.png`, data: encodePng(sheet, W, H, mode, 8), type: 'image/png' }
  } finally {
    ev.dispose()
    g.drainPool()
    setBusy(false)
  }
}
