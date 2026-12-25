import { ReactFlowProvider } from '@xyflow/react'
import { useEffect } from 'react'
import { copySelected, duplicate, frameSelected, paste, redo, removeSelected, setState, state, undo, useStore } from '../graph/store'
import { ExportDialog } from './ExportDialog'
import { Graph } from './Graph'
import { Library, QuickAdd } from './Library'
import { Properties } from './Properties'
import { saveGraph, TopBar } from './TopBar'
import { Timeline, Viewport } from './Viewport'

function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey
      if (cmd && k === 's') { e.preventDefault(); return void saveGraph() }
      // Sliders and checkboxes do not take text, so shortcuts still work while one has focus.
      const typing = t.matches?.('textarea,select,[contenteditable]') || (t instanceof HTMLInputElement && !['range', 'checkbox', 'color'].includes(t.type))
      if (typing || state().quickAdd || state().exportOpen) return
      const run = (f: () => void) => { e.preventDefault(); f() }
      if (cmd) {
        if (k === 'z') run(e.shiftKey ? redo : undo)
        else if (k === 'y') run(redo)
        else if (k === 'c' && !getSelection()?.toString()) run(copySelected)
        else if (k === 'x') run(() => { copySelected(); removeSelected() })
        else if (k === 'v') run(() => paste())
        else if (k === 'd') run(duplicate)
        else if (k === 'g') run(frameSelected)
        else if (k === 'a') run(() => setState({ nodes: state().nodes.map((n) => ({ ...n, selected: true }) as typeof n) }))
        return
      }
      if (k === 'delete' || k === 'backspace') run(removeSelected)
      else if ((k === ' ' && !t.matches?.('button,input')) || k === 'tab' && t === document.body) run(() => dispatchEvent(new Event('protex:add')))
      else if (k === 'f') run(() => dispatchEvent(new Event('protex:fit')))
      else if (k === 'p') run(() => setState({ playing: !state().playing }))
    }
    // A mouse click should not leave a button holding the keyboard, or Space would press it again.
    const click = (e: MouseEvent) => e.detail > 0 && (e.target as Element).closest?.('button')?.blur()
    addEventListener('keydown', down)
    addEventListener('click', click)
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('click', click)
    }
  }, [])
}

export function App() {
  useShortcuts()
  const toast = useStore((s) => s.toast)
  return (
    <ReactFlowProvider>
      <div className="app">
        <TopBar />
        <Library />
        <Graph />
        <Timeline />
        <Viewport />
        <Properties />
      </div>
      <QuickAdd />
      <ExportDialog />
      <div className="toast" role="status" data-on={!!toast}>{toast}</div>
    </ReactFlowProvider>
  )
}
