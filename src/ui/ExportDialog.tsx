import { useEffect, useRef, useState } from 'react'
import { mapName, outputNodes, runExport, type ExportJob } from '../engine/exporter'
import { gpu, viewedNode } from '../engine/runtime'
import { saveFile } from '../graph/files'
import { notify, setState, state, useStore } from '../graph/store'
import { NODE_MAP } from '../nodes'

const KINDS: [ExportJob['kind'], string, string][] = [
  ['maps', 'All output maps', 'One PNG for every Output node.'],
  ['flipbook', 'Flipbook sheet', 'The whole animation on one PNG, in rows.'],
  ['sequence', 'Frame sequence', 'One PNG per frame, in a zip.'],
  ['node', 'One node', 'A single PNG of any node.'],
]

export function ExportDialog() {
  const open = useStore((s) => s.exportOpen)
  return open ? <Dialog /> : null
}

function Dialog() {
  const s = state(), settings = s.settings
  const animated = s.nodes.some((n) => n.type === 'tex' && Object.keys(n.data.anims).length > 0)
  const outs = outputNodes(), viewed = viewedNode(s.nodes, s.pinned)
  const grid = Math.ceil(Math.sqrt(settings.frames))
  const [kind, setKind] = useState<ExportJob['kind']>(animated ? 'flipbook' : outs.length ? 'maps' : 'node')
  const [node, setNode] = useState(outs.find((o) => o.params.usage === 6)?.id ?? outs[0]?.id ?? viewed ?? '')
  const [size, setSize] = useState(settings.width), [frameSize, setFrameSize] = useState(256)
  const [bits, setBits] = useState<8 | 16>(8), [cols, setCols] = useState(grid), [rows, setRows] = useState(Math.ceil(settings.frames / grid)), [pack, setPack] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const close = () => setState({ exportOpen: false })
  const ratio = settings.height / settings.width, w = kind === 'flipbook' ? frameSize : size, h = Math.max(1, Math.round(w * ratio))
  const out = node === viewed ? s.previewOut : 0
  const nodes = s.nodes.filter((n) => n.type === 'tex')
  const go = async () => {
    setProgress(0)
    try {
      const r = await runExport({ kind, node, out, width: w, height: h, bits, cols, rows, pack }, setProgress)
      await saveFile(r.filename, r.data, r.type)
      notify(`Saved ${r.filename}.`)
      close()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'The export did not finish.')
      setProgress(null)
    }
  }
  return (
    <dialog ref={dialog} className="export" aria-labelledby="export-title" onClose={close} onCancel={(e) => progress !== null && e.preventDefault()}>
      <h2 id="export-title">Export</h2>
      <fieldset disabled={progress !== null}>
        <div className="kinds">{KINDS.map(([k, l, d]) => <label key={k} className={k === kind ? 'on' : ''}><input id={`kind-${k}`} type="radio" name="kind" checked={k === kind} onChange={() => setKind(k)} /><b>{l}</b><span>{d}</span></label>)}</div>
        <div className="grid">
          {kind !== 'maps' && <label>Node<select id="x-node" value={node} onChange={(e) => setNode(e.target.value)}>{nodes.map((n) => n.type === 'tex' && <option key={n.id} value={n.id}>{n.data.type === 'output' ? `Output: ${mapName({ id: n.id, type: 'output', x: 0, y: 0, params: n.data.params })}` : NODE_MAP.get(n.data.type)!.label}</option>)}</select></label>}
          {kind === 'flipbook' ? (
            <>
              <label>Frame width<select id="x-frame" value={frameSize} onChange={(e) => setFrameSize(+e.target.value)}>{[64, 128, 256, 512, 1024].map((n) => <option key={n} value={n}>{n} px</option>)}</select></label>
              <label>Columns<input id="x-cols" type="number" min={1} max={32} value={cols} onChange={(e) => setCols(Math.min(32, Math.max(1, +e.target.value || 1)))} /></label>
              <label>Rows<input id="x-rows" type="number" min={1} max={32} value={rows} onChange={(e) => setRows(Math.min(32, Math.max(1, +e.target.value || 1)))} /></label>
              <label className="wide"><input id="x-pack" type="checkbox" checked={pack} onChange={(e) => setPack(e.target.checked)} />Pack greyscale frames into R, G, B and A (four times the frames)</label>
            </>
          ) : (
            <>
              <label>Width<select id="x-size" value={size} onChange={(e) => setSize(+e.target.value)}>{[...new Set([256, 512, 1024, 2048, 4096, 8192, settings.width])].filter((n) => n <= gpu().maxSize).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} px</option>)}</select></label>
              <label>Depth<select id="x-bits" value={bits} onChange={(e) => setBits(+e.target.value as 8 | 16)}><option value={8}>8 bit</option><option value={16}>16 bit (best for height)</option></select></label>
            </>
          )}
        </div>
      </fieldset>
      <p className="about">{kind === 'flipbook' ? `${cols * rows * (pack ? 4 : 1)} frames on a ${cols * w} × ${rows * h} sheet.` : `${w} × ${h} pixels${kind === 'sequence' ? `, ${settings.frames} frames` : kind === 'maps' ? `, ${outs.length} ${outs.length === 1 ? 'map' : 'maps'}` : ''}.`}</p>
      {progress !== null && <progress value={progress} max={1} aria-label="Export progress" />}
      <footer><button disabled={progress !== null} onClick={close}>Cancel</button><button className="primary" disabled={progress !== null || (kind === 'maps' ? !outs.length : !node)} onClick={go}>{progress === null ? 'Export' : 'Working'}</button></footer>
    </dialog>
  )
}
