import { useEffect, useRef, useState } from 'react'
import { pick, registerViewport, viewedNode } from '../engine/runtime'
import { DEFAULT_VIEW3D, setState, state, useStore } from '../graph/store'
import { NODE_MAP } from '../nodes'
import type { View3D } from '../engine/viewer'
import { Icon } from './icons'
import { Range } from './Range'

const MESHES: [View3D['mesh'], string][] = [['sphere', 'Sphere'], ['plane', 'Plane'], ['cube', 'Cube'], ['cylinder', 'Cylinder'], ['sprite', 'Glow sprite']]

export function Viewport() {
  const tab = useStore((s) => s.tab), v2 = useStore((s) => s.view2d), v3 = useStore((s) => s.view3d), pinned = useStore((s) => s.pinned)
  const viewed = useStore((s) => viewedNode(s.nodes, s.pinned))
  const name = useStore((s) => { const n = s.nodes.find((x) => x.id === viewed); return n?.type === 'tex' ? NODE_MAP.get(n.data.type)!.label : '' })
  const outs = useStore((s) => s.nodes.some((n) => n.type === 'tex' && n.data.type === 'output'))
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const [info, setInfo] = useState('')

  useEffect(() => {
    const c = canvas.current!
    const fit = () => {
      const dpr = Math.min(2, devicePixelRatio || 1), r = box.current!.getBoundingClientRect()
      c.width = Math.max(1, Math.round(r.width * dpr))
      c.height = Math.max(1, Math.round(r.height * dpr))
      registerViewport(c)
    }
    const ro = new ResizeObserver(fit)
    ro.observe(box.current!)
    // React attaches wheel handlers passively, which would let the page scroll as well.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const s = state(), k = Math.exp(-e.deltaY * 0.0015)
      if (s.tab === '3d') return setState({ view3d: { ...s.view3d, dist: Math.min(12, Math.max(1.6, s.view3d.dist / k)) } })
      const r = c.getBoundingClientRect(), zoom = Math.min(40, Math.max(0.1, s.view2d.zoom * k)), f = zoom / s.view2d.zoom
      const px = e.clientX - r.left - r.width / 2, py = e.clientY - r.top - r.height / 2
      setState({ view2d: { ...s.view2d, zoom, x: px - (px - s.view2d.x) * f, y: py - (py - s.view2d.y) * f } })
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => { ro.disconnect(); c.removeEventListener('wheel', wheel); registerViewport(null) }
  }, [])

  const set2 = (p: Partial<typeof v2>) => setState({ view2d: { ...v2, ...p } }), set3 = (p: Partial<View3D>) => setState({ view3d: { ...v3, ...p } })
  return (
    <section className="viewport" aria-label="Preview">
      <div className="bar">
        <div className="tabs" role="tablist">
          {(['2d', '3d'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setState({ tab: t })}>{t.toUpperCase()}</button>)}
        </div>
        {tab === '2d' ? (
          <>
            <span className="name">{name}</span>
            <button className="icon" aria-pressed={!!pinned} title={pinned ? 'Follow the selection' : 'Keep showing this node'} aria-label="Pin this node" onClick={() => setState({ pinned: pinned ? null : viewed })}><Icon name="pin" /></button>
            <button aria-pressed={v2.tile} onClick={() => set2({ tile: !v2.tile })}>Tile</button>
            <select id="view-channel" aria-label="Channel" value={v2.channel} onChange={(e) => set2({ channel: +e.target.value })}>{['RGB', 'Red', 'Green', 'Blue', 'Alpha'].map((c, i) => <option key={c} value={i}>{c}</option>)}</select>
            <button className="icon" title="Fit" aria-label="Fit" onClick={() => set2({ zoom: 1, x: 0, y: 0 })}><Icon name="fit" /></button>
          </>
        ) : (
          <select id="view-mesh" aria-label="Preview shape" value={v3.mesh} onChange={(e) => set3({ mesh: e.target.value as View3D['mesh'] })}>{MESHES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select>
        )}
      </div>
      <div className="stage" ref={box}>
        <canvas
          ref={canvas} aria-label={tab === '3d' ? 'Lit preview. Drag to turn, Shift-drag to move the light, scroll to zoom.' : 'Flat preview. Drag to pan, scroll to zoom.'}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }) }}
          onPointerMove={(e) => {
            const ps = pointers.current, old = ps.get(e.pointerId), s = state()
            if (!old) {
              if (s.tab !== '2d' || s.playing) return info && setInfo('')
              const r = e.currentTarget.getBoundingClientRect(), p = pick(e.clientX - r.left, e.clientY - r.top)
              return setInfo(p ? `${p.x}, ${p.y}   ${(p.gray ? p.v.slice(0, 1) : p.v).map((n) => n.toFixed(3)).join('  ')}` : '')
            }
            const now = { x: e.clientX, y: e.clientY }, dx = now.x - old.x, dy = now.y - old.y
            if (ps.size === 2) {
              const other = [...ps].find(([id]) => id !== e.pointerId)![1], k = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(old.x - other.x, old.y - other.y))
              if (s.tab === '3d') setState({ view3d: { ...s.view3d, dist: Math.min(12, Math.max(1.6, s.view3d.dist / k)) } })
              else setState({ view2d: { ...s.view2d, zoom: Math.min(40, Math.max(0.1, s.view2d.zoom * k)) } })
            } else if (s.tab === '2d') setState({ view2d: { ...s.view2d, x: s.view2d.x + dx, y: s.view2d.y + dy } })
            else if (e.shiftKey || e.buttons === 2) setState({ view3d: { ...s.view3d, light: s.view3d.light + dx * 0.01 } })
            else setState({ view3d: { ...s.view3d, yaw: s.view3d.yaw - dx * 0.008, pitch: Math.min(1.5, Math.max(-1.5, s.view3d.pitch + dy * 0.008)) } })
            ps.set(e.pointerId, now)
          }}
          onPointerUp={(e) => pointers.current.delete(e.pointerId)} onPointerCancel={(e) => pointers.current.delete(e.pointerId)} onPointerLeave={() => setInfo('')} onContextMenu={(e) => e.preventDefault()}
        />
        {tab === '2d' && info && <output>{info}</output>}
        {tab === '3d' && !outs && <p className="note">Add an Output node to see your maps here.</p>}
      </div>
      {tab === '3d' && (
        <div className="bar tune">
          {v3.mesh === 'sprite' ? (
            <label>Brightness<Range id="v-exp" min={0.1} max={4} step={0.05} value={v3.exposure} reset={DEFAULT_VIEW3D.exposure} onChange={(exposure) => set3({ exposure })} /></label>
          ) : (
            <>
              <label>Depth<Range id="v-disp" min={0} max={0.6} step={0.01} value={v3.displace} reset={DEFAULT_VIEW3D.displace} onChange={(displace) => set3({ displace })} /></label>
              <label>Repeat<Range id="v-tile" min={1} max={6} step={1} value={v3.tile} reset={DEFAULT_VIEW3D.tile} onChange={(tile) => set3({ tile })} /></label>
              <label>Light<Range id="v-light" min={-3.15} max={3.15} step={0.01} value={((v3.light + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI} reset={DEFAULT_VIEW3D.light} onChange={(light) => set3({ light })} /></label>
            </>
          )}
        </div>
      )}
    </section>
  )
}

export function Timeline() {
  const { frames, fps } = useStore((s) => s.settings), frame = useStore((s) => s.frame), playing = useStore((s) => s.playing)
  return (
    <div className="timeline">
      <button className="icon" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (P)' : 'Play (P)'} onClick={() => setState({ playing: !playing })}><Icon name={playing ? 'pause' : 'play'} /></button>
      <input id="scrub" type="range" aria-label="Frame" min={0} max={frames - 1} step={1} value={frame} style={{ '--p': `${(frame / Math.max(1, frames - 1)) * 100}%` } as React.CSSProperties} onChange={(e) => setState({ frame: +e.target.value, playing: false })} />
      <span>{frame + 1} / {frames}</span><span className="fps">{fps} fps</span>
    </div>
  )
}
