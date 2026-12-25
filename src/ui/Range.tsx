import { useRef, type ComponentProps } from 'react'

const TAP_MS = 350, SLOP = 24

type Props = Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & { value: number; reset: number; onChange: (v: number) => void }

/** A slider that returns to `reset` when it is double-clicked or double-tapped. */
export function Range({ reset, onChange, ...rest }: Props) {
  // Taps are counted by hand because dblclick does not fire reliably for touch on a native slider.
  const down = useRef({ x: 0, y: 0, t: -Infinity, moved: false })
  const last = useRef({ x: 0, y: 0, t: -Infinity })
  const quiet = useRef(-Infinity)
  return (
    <input {...rest} type="range"
      // Touch browsers can move the thumb after the finger lifts, which would undo the reset.
      onChange={(e) => { if (e.timeStamp > quiet.current) onChange(+e.target.value) }}
      onPointerDown={(e) => {
        quiet.current = -Infinity
        down.current = { x: e.clientX, y: e.clientY, t: e.isPrimary && e.button === 0 ? e.timeStamp : -Infinity, moved: false }
      }}
      onPointerMove={(e) => { const d = down.current; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true }}
      onPointerCancel={() => { down.current.t = last.current.t = -Infinity }}
      onPointerUp={(e) => {
        const d = down.current, l = last.current
        const tap = !d.moved && e.timeStamp - d.t < TAP_MS
        if (tap && d.t - l.t < TAP_MS && Math.hypot(d.x - l.x, d.y - l.y) < SLOP) {
          last.current = { x: 0, y: 0, t: -Infinity }
          quiet.current = e.timeStamp + TAP_MS
          onChange(reset)
        } else last.current = { x: d.x, y: d.y, t: tap ? e.timeStamp : -Infinity }
      }} />
  )
}
