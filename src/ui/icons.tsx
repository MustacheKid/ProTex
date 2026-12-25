const P: Record<string, string> = {
  play: 'M5 3.5v9l7-4.5z', pause: 'M5 3.5v9M11 3.5v9', undo: 'M6 3 3 6l3 3M3 6h6a4 4 0 0 1 0 8H6', redo: 'M10 3l3 3-3 3M13 6H7a4 4 0 0 0 0 8h3',
  open: 'M2 12.5v-9h4l1.5 2H14v7z', save: 'M8 2v8M5 7l3 3 3-3M3 13h10', plus: 'M8 3v10M3 8h10', frame: 'M3 5V3h2M11 3h2v2M13 11v2h-2M5 13H3v-2',
  tidy: 'M2 3h4v3H2zM2 10h4v3H2zM10 6.5h4v3h-4zM6 4.5h2v7H6M8 8h2', pin: 'M6 2h4l-.5 4L12 8.5H4L6.5 6zM8 8.5V14', anim: 'M8 2l6 6-6 6-6-6z', close: 'M4 4l8 8M12 4l-8 8', dice: 'M3 3h10v10H3zM6 6h.01M10 10h.01M10 6h.01M6 10h.01', fit: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4', reset: 'M3 8a5 5 0 1 0 1.5-3.5L3 6M3 2.5V6h3.5',
}
export const Icon = ({ name }: { name: keyof typeof P | string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={P[name]} />
  </svg>
)
