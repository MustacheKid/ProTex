import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react'
import { memo, useCallback } from 'react'
import { registerThumb, THUMB } from '../engine/runtime'
import { setFrameTitle, useStore, checkpoint, type FrameNode, type TexNode as TexNodeT } from '../graph/store'
import { NODE_MAP } from '../nodes'
import { USAGE_KEYS } from '../nodes/filters'
import { CATEGORY_COLOR } from './colors'

const spread = (i: number, n: number) => `${((i + 1) / (n + 1)) * 100}%`

export const TexNode = memo(({ id, data, selected }: NodeProps<TexNodeT>) => {
  const def = NODE_MAP.get(data.type)!
  const error = useStore((s) => s.errors[id])
  const pinned = useStore((s) => s.pinned === id)
  const ref = useCallback((c: HTMLCanvasElement | null) => registerThumb(id, c), [id])
  const usage = data.type === 'output' ? def.params[0] : null
  const label = usage?.kind === 'enum' ? usage.options[data.params.usage as number] : def.label
  return (
    <div className={`node${selected ? ' selected' : ''}${error ? ' bad' : ''}`} style={{ '--cat': CATEGORY_COLOR[def.category] } as React.CSSProperties} title={error} data-usage={usage ? USAGE_KEYS[data.params.usage as number] : undefined}>
      <header>
        <span>{label}</span>
        {Object.keys(data.anims).length > 0 && <i title="Animated">◆</i>}
        {pinned && <i title="Pinned in the 2D view">●</i>}
      </header>
      <div className="thumb">
        <canvas ref={ref} width={THUMB} height={THUMB} />
        {error && <b>Shader error</b>}
        {def.inputs.map((p, i) => (
          <Handle key={p.id} id={p.id} type="target" position={Position.Left} style={{ top: spread(i, def.inputs.length) }} className={p.kind}>
            <span>{p.label}</span>
          </Handle>
        ))}
        {data.type !== 'output' && def.outputs.map((p, i) => (
          <Handle key={p.id} id={p.id} type="source" position={Position.Right} style={{ top: spread(i, def.outputs.length) }} className={p.kind}>
            <span>{p.label}</span>
          </Handle>
        ))}
      </div>
    </div>
  )
})

export const FrameNodeView = memo(({ id, data, selected }: NodeProps<FrameNode>) => (
  <div className={`frame${selected ? ' selected' : ''}`}>
    <NodeResizer isVisible={!!selected} minWidth={160} minHeight={120} onResizeStart={() => checkpoint()} />
    <input id={`frame-${id}`} className="nodrag" aria-label="Frame title" value={data.title} onChange={(e) => setFrameTitle(id, e.target.value)} />
  </div>
))
