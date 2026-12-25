import { useEffect, useMemo, useRef, useState } from 'react'
import { addNode, setState, useStore } from '../graph/store'
import { CATEGORIES, NODE_MAP, searchNodes } from '../nodes'
import type { NodeDef } from '../nodes/types'
import { CATEGORY_COLOR } from './colors'
import { DRAG_TYPE } from './Graph'
import { NodeThumb } from './NodeThumb'

export function Library() {
  const [q, setQ] = useState('')
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const found = useMemo(() => searchNodes(q), [q])
  const add = (n: NodeDef) => {
    // Clicking adds beside the selected node, already connected where that makes sense.
    const sel = useStore.getState().nodes.find((x) => x.selected && x.type === 'tex')
    const from = sel && n.inputs.length && sel.type === 'tex' && sel.data.type !== 'output' ? { node: sel.id, handle: '', side: 'source' as const } : undefined
    if (from && sel?.type === 'tex') from.handle = firstOutput(sel.data.type)
    const p = sel?.position ?? centre()
    addNode(n.type, p.x + (sel ? 190 : 0), p.y, from)
  }
  return (
    <aside className="library">
      <input id="library-search" type="search" placeholder="Search nodes" aria-label="Search nodes" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list">
        {CATEGORIES.map((c) => {
          const items = found.filter((n) => n.category === c)
          if (!items.length) return null
          const open = q !== '' || !closed.has(c)
          return (
            <section key={c} style={{ '--cat': CATEGORY_COLOR[c] } as React.CSSProperties}>
              <h2>
                <button aria-expanded={open} onClick={() => setClosed((s) => { const n = new Set(s); if (!n.delete(c)) n.add(c); return n })}>{c}</button>
              </h2>
              {open && items.map((n) => (
                <button key={n.type} className="item" title={n.description} draggable onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, n.type)} onClick={() => add(n)}><NodeThumb type={n.type} /><span>{n.label}</span></button>
              ))}
            </section>
          )
        })}
        {!found.length && <p className="empty">No node matches “{q}”.</p>}
      </div>
    </aside>
  )
}

const firstOutput = (type: string) => NODE_MAP.get(type)!.outputs[0].id
const centre = () => {
  const m = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')!).transform), r = document.querySelector('.graph')!.getBoundingClientRect()
  return { x: (r.width / 2 - m.e) / m.a - 60, y: (r.height / 2 - m.f) / m.a - 70 }
}

/** The searchable menu that opens under the pointer, or where a link was dropped. */
export function QuickAdd() {
  const menu = useStore((s) => s.quickAdd)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { setQ(''); setAt(0) }, [menu])
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  if (!menu) return null
  const found = searchNodes(q).filter((n) => (menu.from?.side === 'source' ? n.inputs.length > 0 : menu.from ? n.type !== 'output' : true))
  const close = () => setState({ quickAdd: null })
  const pick = (n?: NodeDef) => {
    close()
    if (n) addNode(n.type, menu.gx - (menu.from?.side === 'target' ? 125 : 0), menu.gy - 70, menu.from)
  }
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="quick" role="dialog" aria-label="Add a node" style={{ left: Math.max(8, Math.min(menu.x, innerWidth - 268)), top: Math.max(8, Math.min(menu.y, innerHeight - 348)) }}>
        <input
          id="quick-search" autoFocus placeholder={menu.from ? 'Connect to a new node' : 'Add a node'} aria-label="Search nodes" value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
            else if (e.key === 'Enter') pick(found[at])
            else if (e.key === 'ArrowDown') setAt((i) => Math.min(found.length - 1, i + 1))
            else if (e.key === 'ArrowUp') setAt((i) => Math.max(0, i - 1))
            else if (e.key !== 'Tab') return
            e.preventDefault()
          }}
        />
        <div className="list" ref={list}>
          {found.map((n, i) => (
            <button key={n.type} className={i === at ? 'on' : ''} onPointerMove={() => setAt(i)} onClick={() => pick(n)} style={{ '--cat': CATEGORY_COLOR[n.category] } as React.CSSProperties}>
              <NodeThumb type={n.type} /><span>{n.label}</span><small>{n.category}</small>
            </button>
          ))}
          {!found.length && <p className="empty">Nothing matches.</p>}
        </div>
      </div>
    </div>
  )
}
