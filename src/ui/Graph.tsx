import { Background, BackgroundVariant, MiniMap, ReactFlow, SelectionMode, useReactFlow, type Edge } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'
import { addNode, canConnect, connect, notify, onEdgesChange, onNodesChange, setState, startDrag, state, useStore, type AppNode } from '../graph/store'
import { pictureToUrl } from '../graph/files'
import { NODE_MAP } from '../nodes'
import { CATEGORY_COLOR } from './colors'
import { openFile } from './TopBar'
import { FrameNodeView, TexNode } from './TexNode'

const nodeTypes = { tex: TexNode, frame: FrameNodeView }
export const DRAG_TYPE = 'application/x-protex-node'

export function Graph() {
  const nodes = useStore((s) => s.nodes), edges = useStore((s) => s.edges), docKey = useStore((s) => s.docKey)
  const flow = useReactFlow<AppNode, Edge>()
  const pointer = useRef({ x: 400, y: 300 })
  const wrap = useRef<HTMLDivElement>(null)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)

  useEffect(() => {
    const t = setTimeout(() => void flow.fitView({ padding: '9%', maxZoom: 1 }), 60)
    return () => clearTimeout(t)
  }, [docKey, flow])

  const openMenu = (x: number, y: number, from?: { node: string; handle: string; side: 'source' | 'target' }) => {
    const g = flow.screenToFlowPosition({ x, y })
    setState({ quickAdd: { x, y, gx: g.x, gy: g.y, from } })
  }
  useEffect(() => {
    const open = () => {
      const r = wrap.current!.getBoundingClientRect(), p = pointer.current
      const inside = p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom
      openMenu(inside ? p.x : r.left + r.width / 2, inside ? p.y : r.top + r.height / 3)
    }
    const fit = () => void flow.fitView({ padding: '9%', maxZoom: 1, duration: 200 })
    window.addEventListener('protex:add', open)
    window.addEventListener('protex:fit', fit)
    return () => {
      window.removeEventListener('protex:add', open)
      window.removeEventListener('protex:fit', fit)
    }
  })

  return (
    <div
      className="graph" ref={wrap}
      onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
      onDoubleClick={(e) => (e.target as Element).classList.contains('react-flow__pane') && openMenu(e.clientX, e.clientY)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault()
        const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), type = e.dataTransfer.getData(DRAG_TYPE)
        if (NODE_MAP.has(type)) return void addNode(type, p.x - 60, p.y - 60)
        const file = e.dataTransfer.files[0]
        if (!file) return
        if (!file.type.startsWith('image/')) return openFile(file)
        try {
          addNode('image', p.x - 60, p.y - 60, undefined, { url: await pictureToUrl(file) })
        } catch {
          notify('That picture could not be read. Try PNG, JPEG or WebP.')
        }
      }}
    >
      <ReactFlow<AppNode, Edge>
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onNodeDragStart={(_, n) => startDrag(n)}
        onSelectionDragStart={(_, n) => n[0] && startDrag(n[0])}
        onConnect={(c) => connect(c.source, c.sourceHandle!, c.target, c.targetHandle!)}
        isValidConnection={(c) => canConnect(c.source, c.sourceHandle, c.target, c.targetHandle)}
        onConnectEnd={(e, c) => {
          if (!c.isValid && c.toHandle && c.fromHandle && c.toNode && c.fromNode && c.toHandle.type !== c.fromHandle.type) {
            const [from, to] = c.fromHandle.type === 'source' ? [c.fromHandle, c.toHandle] : [c.toHandle, c.fromHandle]
            const data = (h: typeof from, side: 'inputs' | 'outputs') => { const n = state().nodes.find((x) => x.id === h.nodeId); return n?.type === 'tex' && NODE_MAP.get(n.data.type)![side].some((p) => p.id === h.id && p.kind === 'data') }
            if (data(from, 'outputs') !== data(to, 'inputs')) notify('Shape data links go from a Flood fill node to the nodes named “Flood fill to…”.')
          }
          if (c.isValid || c.toHandle || !c.fromHandle || !c.fromNode) return
          const p = 'changedTouches' in e ? e.changedTouches[0] : e
          openMenu(p.clientX, p.clientY, { node: c.fromNode.id, handle: c.fromHandle.id!, side: c.fromHandle.type })
        }}
        onNodeClick={() => state().previewOut && setState({ previewOut: 0 })}
        onNodeDoubleClick={(_, n) => n.type === 'tex' && setState({ tab: '2d', pinned: null })}
        deleteKeyCode={null} zoomOnDoubleClick={false} minZoom={0.1} maxZoom={2.5} connectionRadius={28}
        panOnDrag={touch ? true : [1, 2]} selectionOnDrag={!touch} panActivationKeyCode={null} selectionMode={SelectionMode.Partial} elevateNodesOnSelect={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#3a3a3a" />
        <MiniMap<AppNode> pannable zoomable position="bottom-left" nodeColor={(n) => (n.type === 'frame' ? '#2f2f2f' : CATEGORY_COLOR[NODE_MAP.get(n.data.type)!.category])} maskColor="rgba(20,20,20,.65)" bgColor="#1d1d1d" />
      </ReactFlow>
    </div>
  )
}
