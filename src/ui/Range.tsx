import { useRef, type ComponentProps } from 'react'
import { extendCheckpoint } from '../graph/store'

const TAP_MS = 350, SLOP = 24

type Props = Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & { value: number; reset: number; onChange: (v: number) => void }

/** A slider that returns to `reset` when it is double-clicked or double-tapped. */
export function Range({ reset, onChange, ...rest }: Props) {
  // Taps are counted by hand because dblclick does not fire reliably for touch on a native slider.
  const down = useRef({ x: 0, y: 0, t: -Infinity, moved: false })
  const last = useRef({ x: 0, y: 0, t: -Infinity })
  const quiet = useRef(-Infinity)
  // Both taps and the reset are one undo step, even when a slow device handles them far apart.
  const second = useRef(false), changed = useRef(false)
  const change = (v: number) => {
    if (second.current && changed.current) extendCheckpoint()
    changed.current = true
    onChange(v)
  }
  return (
    <input {...rest} type="range"
      // Touch browsers can move the thumb after the finger lifts, which would undo the reset.
      onChange={(e) => { if (e.timeStamp > quiet.current) change(+e.target.value) }}
      onPointerDown={(e) => {
        quiet.current = -Infinity
        down.current = { x: e.clientX, y: e.clientY, t: e.isPrimary && e.button === 0 ? e.timeStamp : -Infinity, moved: false }
        const l = last.current
        second.current = down.current.t - l.t < TAP_MS && Math.hypot(e.clientX - l.x, e.clientY - l.y) < SLOP
        if (!second.current) changed.current = false
      }}
      onPointerMove={(e) => { const d = down.current; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true }}
      onPointerCancel={() => { down.current.t = last.current.t = -Infinity; second.current = false }}
      onPointerUp={(e) => {
        const d = down.current
        const tap = !d.moved && e.timeStamp - d.t < TAP_MS
        if (tap && second.current) {
          last.current = { x: 0, y: 0, t: -Infinity }
          quiet.current = e.timeStamp + TAP_MS
          change(reset)
        } else last.current = { x: d.x, y: d.y, t: tap ? e.timeStamp : -Infinity }
        second.current = false
      }} />
  )
}
