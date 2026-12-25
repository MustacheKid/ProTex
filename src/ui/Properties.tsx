import { useRef, useState } from 'react'
import { DEFAULT_SETTINGS, EASINGS, type Anim } from '../graph/doc'
import { pictureToUrl } from '../graph/files'
import { connectOutputs, isTex, notify, resetParams, setAnim, setParam, setSettings, setState, useStore, type TexNode } from '../graph/store'
import { NODE_MAP } from '../nodes'
import type { CurvePoint, GradientStop, ParamDef, ParamValue, Vec3 } from '../nodes/types'
import { sampleCurve, sampleGradient } from '../engine/lut'
import { CATEGORY_COLOR, fromHex, toHex } from './colors'
import { Icon } from './icons'
import { Range } from './Range'

export function NumberField({ id, value, min, max, int, onChange, label }: { id: string; value: number; min: number; max: number; int?: boolean; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    const v = parseFloat((text ?? '').replace(',', '.'))
    if (text !== null && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, int ? Math.round(v) : v)))
    setText(null)
  }
  return (
    <input id={id} className="num" inputMode="decimal" aria-label={label} value={text ?? String(+value.toFixed(int ? 0 : 3))}
      onChange={(e) => setText(e.target.value)} onBlur={commit} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
  )
}

function Slider({ id, value, reset, min, max, int, onChange, label }: { id: string; value: number; reset: number; min: number; max: number; int?: boolean; onChange: (v: number) => void; label: string }) {
  // Small ranges near zero get finer control.
  const step = int ? 1 : (max - min) / 1000
  return (
    <div className="slide">
      <Range id={id} aria-label={label} min={min} max={max} step={step} value={value} reset={reset} style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={onChange} />
      <NumberField id={`${id}-n`} label={`${label} value`} {...{ value, min, max, int, onChange }} />
    </div>
  )
}

function CurveEditor({ value, onChange }: { value: CurvePoint[]; onChange: (v: CurvePoint[]) => void }) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef(-1)
  const [sel, setSel] = useState(-1)
  const at = (e: React.PointerEvent): CurvePoint => {
    const r = svg.current!.getBoundingClientRect(), c = (v: number) => Math.min(1, Math.max(0, v))
    return [c((e.clientX - r.left - 8) / (r.width - 16)), c(1 - (e.clientY - r.top - 8) / (r.height - 16))]
  }
  const X = (x: number) => 8 + x * 224, Y = (y: number) => 8 + (1 - y) * 144
  const line = [...sampleCurve(value, 80)].map((y, i) => `${i ? 'L' : 'M'}${X(i / 79)} ${Y(y)}`).join('')
  const remove = (i: number) => { if (value.length > 2) { onChange(value.filter((_, k) => k !== i)); setSel(-1) } }
  return (
    <>
      <svg ref={svg} className="curve" viewBox="0 0 240 160" tabIndex={0} role="application" aria-label="Curve. Click to add a point, drag to move it, press Delete to remove it."
        onKeyDown={(e) => { if (sel >= 0 && (e.key === 'Delete' || e.key === 'Backspace')) { e.stopPropagation(); remove(sel) } }}
        onPointerDown={(e) => {
          const p = at(e), near = value.findIndex((q) => Math.hypot(q[0] - p[0], (q[1] - p[1]) * 0.65) < 0.06)
          e.currentTarget.setPointerCapture(e.pointerId)
          if (near >= 0) drag.current = near
          else {
            const next = [...value, p].sort((a, b) => a[0] - b[0])
            drag.current = next.indexOf(p)
            onChange(next)
          }
          setSel(drag.current)
        }}
        onPointerMove={(e) => {
          const i = drag.current
          if (i < 0) return
          const p = at(e), lo = i ? value[i - 1][0] + 0.005 : 0, hi = i < value.length - 1 ? value[i + 1][0] - 0.005 : 1
          onChange(value.map((q, k) => (k === i ? [Math.min(hi, Math.max(lo, p[0])), p[1]] : q)))
        }}
        onPointerUp={() => (drag.current = -1)} onPointerCancel={() => (drag.current = -1)} onDoubleClick={() => sel >= 0 && remove(sel)}>
        {[0.25, 0.5, 0.75].map((g) => <path key={g} d={`M${X(g)} 8V152M8 ${Y(g)}H232`} className="gridline" />)}
        <path d={line} className="line" />
        {value.map((p, i) => <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={i === sel ? 5.5 : 4} className={i === sel ? 'on' : ''} />)}
      </svg>
      <p className="hint">Click to add a point. Double-click a point to remove it.</p>
    </>
  )
}

const PRESETS: [string, GradientStop[]][] = [
  ['Fire', [[0, 0, 0, 0, 0], [0.25, 0.45, 0.05, 0.02, 0.7], [0.5, 0.95, 0.32, 0.05, 1], [0.75, 1, 0.75, 0.25, 1], [1, 1, 0.98, 0.85, 1]]],
  ['Magic', [[0, 0, 0, 0, 0], [0.35, 0.12, 0.1, 0.5, 0.8], [0.65, 0.25, 0.6, 0.95, 1], [1, 0.93, 1, 1, 1]]],
  ['Poison', [[0, 0, 0, 0, 0], [0.4, 0.06, 0.28, 0.12, 0.8], [0.75, 0.45, 0.85, 0.2, 1], [1, 0.95, 1, 0.7, 1]]],
  ['Smoke', [[0, 0.1, 0.1, 0.11, 0], [0.5, 0.33, 0.32, 0.32, 0.7], [1, 0.82, 0.8, 0.78, 1]]],
  ['Stone', [[0, 0.13, 0.12, 0.12, 1], [0.45, 0.36, 0.34, 0.32, 1], [0.8, 0.56, 0.53, 0.48, 1], [1, 0.72, 0.69, 0.62, 1]]],
  ['Earth', [[0, 0.11, 0.07, 0.05, 1], [0.5, 0.36, 0.23, 0.14, 1], [1, 0.66, 0.5, 0.33, 1]]],
  ['Ocean', [[0, 0.01, 0.06, 0.14, 1], [0.5, 0.03, 0.34, 0.48, 1], [1, 0.75, 0.96, 0.95, 1]]],
].map(([n, s]) => [n as string, (s as number[][]).map(([t, r, g, b, a]) => ({ t, c: [r, g, b, a] }))])

const css = (stops: GradientStop[]) => {
  const g = sampleGradient(stops, 24)
  return `linear-gradient(90deg,${Array.from({ length: 24 }, (_, i) => `rgb(${[0, 1, 2].map((c) => Math.round(g[i * 4 + c] * 255)).join(' ')} / ${g[i * 4 + 3]})`).join()})`
}

function GradientEditor({ id, value, onChange }: { id: string; value: GradientStop[]; onChange: (v: GradientStop[]) => void }) {
  const [sel, setSel] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const drag = useRef(-1)
  const i = Math.min(sel, value.length - 1), s = value[i]
  const at = (e: React.PointerEvent) => { const r = bar.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) }
  const put = (p: Partial<GradientStop>) => onChange(value.map((x, k) => (k === i ? { ...x, ...p } : x)))
  return (
    <>
      <div className="ramp" ref={bar} style={{ backgroundImage: `${css(value)},conic-gradient(#444 25%,#333 0 50%,#444 0 75%,#333 0)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const t = at(e), near = value.findIndex((q) => Math.abs(q.t - t) < 0.035)
          if (near >= 0) { drag.current = near; setSel(near); return }
          const g = sampleGradient(value, 256), k = Math.round(t * 255) * 4
          onChange([...value, { t, c: [g[k], g[k + 1], g[k + 2], g[k + 3]] }])
          drag.current = value.length
          setSel(value.length)
        }}
        onPointerMove={(e) => { if (drag.current >= 0) { const t = at(e); onChange(value.map((x, k) => (k === drag.current ? { ...x, t } : x))) } }}
        onPointerUp={() => (drag.current = -1)} onPointerCancel={() => (drag.current = -1)}>
        {value.map((x, k) => <i key={k} className={k === i ? 'on' : ''} style={{ left: `${x.t * 100}%`, background: toHex(x.c) }} />)}
      </div>
      <div className="stop">
        <input id={`${id}-colour`} type="color" aria-label="Stop colour" value={toHex(s.c)} onChange={(e) => put({ c: [...fromHex(e.target.value), s.c[3]] })} />
        <label>Position<NumberField id={`${id}-pos`} label="Stop position" value={s.t} min={0} max={1} onChange={(t) => put({ t })} /></label>
        <label>Opacity<NumberField id={`${id}-alpha`} label="Stop opacity" value={s.c[3]} min={0} max={1} onChange={(a) => put({ c: [s.c[0], s.c[1], s.c[2], a] })} /></label>
        <button className="icon" title="Remove stop" aria-label="Remove stop" disabled={value.length < 2} onClick={() => { onChange(value.filter((_, k) => k !== i)); setSel(0) }}><Icon name="close" /></button>
      </div>
      <div className="presets">{PRESETS.map(([n, g]) => <button key={n} title={n} aria-label={`${n} preset`} style={{ backgroundImage: css(g) }} onClick={() => { onChange(structuredClone(g)); setSel(0) }} />)}</div>
    </>
  )
}

function Control({ node, def }: { node: TexNode; def: ParamDef }) {
  const v = node.data.params[def.id], id = `p-${def.id}`, set = (x: ParamValue) => setParam(node.id, def.id, x)
  const anim = node.data.anims[def.id]
  if (def.kind === 'float' || def.kind === 'int') {
    const far = v === def.max ? def.min : def.max
    const put = (a: Partial<Anim>) => setAnim(node.id, def.id, { ...anim!, ...a })
    return (
      <div className={`row${anim ? ' animated' : ''}`}>
        <div className="head">
          <label htmlFor={id}>{def.label}</label>
          <button className="icon key" aria-pressed={!!anim} title={anim ? 'Stop animating' : 'Animate over the timeline'} aria-label={`Animate ${def.label}`} onClick={() => setAnim(node.id, def.id, anim ? null : { to: far, ease: 0 })}><Icon name="anim" /></button>
        </div>
        <Slider id={id} label={def.label} value={v as number} reset={def.default} min={def.min} max={def.max} int={def.kind === 'int'} onChange={set} />
        {anim && (
          <div className="anim">
            <label htmlFor={`${id}-to`}>Ends at</label>
            <Slider id={`${id}-to`} label={`${def.label} end`} value={anim.to} reset={far} min={def.min} max={def.max} int={def.kind === 'int'} onChange={(to) => put({ to })} />
            <label htmlFor={`${id}-ease`}>Motion</label>
            <select id={`${id}-ease`} value={anim.ease} onChange={(e) => put({ ease: +e.target.value })}>{EASINGS.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
          </div>
        )}
      </div>
    )
  }
  if (def.kind === 'bool') return <label className="row check" htmlFor={id}>{def.label}<input id={id} type="checkbox" checked={v as boolean} onChange={(e) => set(e.target.checked)} /></label>
  let body
  switch (def.kind) {
    case 'seed':
      body = <div className="seed"><NumberField id={id} label="Seed" value={v as number} min={0} max={99999} int onChange={set} /><button onClick={() => set(1 + Math.floor(Math.random() * 9999))}><Icon name="dice" />Shuffle</button></div>
      break
    case 'enum':
      body = <select id={id} value={v as number} onChange={(e) => set(+e.target.value)}>{def.options.map((o, i) => <option key={o} value={i}>{o}</option>)}</select>
      break
    case 'color':
      body = <input id={id} type="color" value={toHex(v as Vec3)} onChange={(e) => set(fromHex(e.target.value))} />
      break
    case 'curve': body = <CurveEditor value={v as CurvePoint[]} onChange={set} />; break
    case 'gradient': body = <GradientEditor id={id} value={v as GradientStop[]} onChange={set} />; break
    case 'text': body = <textarea id={id} rows={def.id === 'name' ? 1 : 2} value={v as string} placeholder={def.id === 'name' ? 'Same as the map type' : ''} onChange={(e) => set(e.target.value)} />; break
    case 'code': body = <Code id={id} node={node} value={v as string} onChange={set} />; break
    case 'image':
      body = (
        <div className="file">
          <input id={id} type="file" accept="image/*" onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try { set(await pictureToUrl(f)) } catch { notify('That picture could not be read. Try PNG, JPEG or WebP.') }
          }} />
          {v !== '' && <button onClick={() => set('')}>Remove picture</button>}
        </div>
      )
  }
  return <div className="row"><div className="head"><label htmlFor={id}>{def.label}</label></div>{body}</div>
}

function Code({ id, node, value, onChange }: { id: string; node: TexNode; value: string; onChange: (v: string) => void }) {
  const error = useStore((s) => s.errors[node.id])
  const [draft, setDraft] = useState<string | null>(null)
  const apply = () => { if (draft !== null && draft !== value) onChange(draft); setDraft(null) }
  return (
    <>
      <textarea id={id} className="code" spellCheck={false} rows={14} value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onBlur={apply}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply() } }} />
      <button disabled={draft === null || draft === value} onClick={apply}>Run (Ctrl+Enter)</button>
      {error && <pre className="error">{error.replace(/ERROR: 0:/g, 'Line ').trim()}</pre>}
    </>
  )
}

const SIZES = [128, 256, 512, 1024, 2048, 4096]
function GraphSettings() {
  const s = useStore((x) => x.settings)
  const size = (k: 'width' | 'height', label: string) => (
    <div className="row"><div className="head"><label htmlFor={`g-${k}`}>{label}</label></div>
      <select id={`g-${k}`} value={s[k]} onChange={(e) => setSettings({ [k]: +e.target.value })}>{[...new Set([...SIZES, s[k]])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} px</option>)}</select></div>
  )
  return (
    <>
      <header><h2>Graph</h2></header>
      <p className="about">Select a node to edit it. These settings apply to the whole graph.</p>
      {size('width', 'Width')}{size('height', 'Height')}
      <div className="row"><div className="head"><label htmlFor="g-frames">Frames</label></div><Slider id="g-frames" label="Frames" value={s.frames} reset={DEFAULT_SETTINGS.frames} min={1} max={128} int onChange={(frames) => setSettings({ frames })} /></div>
      <div className="row"><div className="head"><label htmlFor="g-fps">Frames per second</label></div><Slider id="g-fps" label="Frames per second" value={s.fps} reset={DEFAULT_SETTINGS.fps} min={1} max={60} int onChange={(fps) => setSettings({ fps })} /></div>
      <label className="row check" htmlFor="g-loop">Seamless loop<input id="g-loop" type="checkbox" checked={s.loop} onChange={(e) => setSettings({ loop: e.target.checked })} /></label>
      <dl className="keys">
        {[['Add a node', 'Space or double-click'], ['Pan', 'Right or middle drag'], ['Show in 2D', 'Double-click a node'], ['Reset a slider', 'Double-click or double-tap'], ['Duplicate', 'Ctrl D'], ['Copy, paste', 'Ctrl C, Ctrl V'], ['Frame nodes', 'Ctrl G'], ['Fit the graph', 'F'], ['Play', 'P']].map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}
      </dl>
    </>
  )
}

export function Properties() {
  const node = useStore((s) => { const sel = s.nodes.filter((n) => n.selected); return sel.length === 1 && isTex(sel[0]) ? sel[0] : null })
  const many = useStore((s) => s.nodes.filter((n) => n.selected).length)
  const out = useStore((s) => s.previewOut), edges = useStore((s) => s.edges)
  if (!node) return <div className="props">{many > 1 ? <><header><h2>{many} nodes selected</h2></header><p className="about">Select one node to edit its settings.</p></> : <GraphSettings />}</div>
  const def = NODE_MAP.get(node.data.type)!, linked = new Set(edges.filter((e) => e.target === node.id).map((e) => e.targetHandle!))
  return (
    <div className="props" key={node.id} style={{ '--cat': CATEGORY_COLOR[def.category] } as React.CSSProperties}>
      <header><h2>{def.label}</h2><button className="icon" title="Reset to defaults" aria-label="Reset to defaults" onClick={() => resetParams(node.id)}><Icon name="reset" /></button></header>
      <p className="about">{def.description}</p>
      {def.outputs.length > 1 && (
        <div className="row"><div className="head"><label htmlFor="p-out">Output shown in 2D</label></div>
          <select id="p-out" value={out} onChange={(e) => setState({ previewOut: +e.target.value, tab: '2d' })}>{def.outputs.map((o, i) => <option key={o.id} value={i}>{o.label}</option>)}</select></div>
      )}
      {def.outputs.some((o) => o.usage !== undefined) && (
        <div className="row"><button onClick={() => { connectOutputs(node.id); setState({ tab: '3d' }); setTimeout(() => dispatchEvent(new Event('protex:fit')), 60) }}>Connect to Output nodes</button></div>
      )}
      {def.params.filter((p) => !p.showIf || p.showIf(node.data.params, linked)).map((p) => <Control key={p.id} node={node} def={p} />)}
      {!def.params.length && <p className="about">This node has no settings.</p>}
    </div>
  )
}
