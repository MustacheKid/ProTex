import { useRef } from 'react'
import { DEFAULT_SETTINGS, parseDoc } from '../graph/doc'
import { EXAMPLES } from '../graph/examples'
import { saveFile, slug } from '../graph/files'
import { checkpoint, frameSelected, notify, openDoc, redo, setState, state, tidy, toDoc, undo, useStore } from '../graph/store'
import { Icon } from './icons'

export async function openFile(f: File) {
  try {
    openDoc(parseDoc(JSON.parse(await f.text())))
  } catch (e) {
    notify(e instanceof SyntaxError ? 'That file is not a ProTex graph.' : e instanceof Error ? e.message : 'That file could not be opened.')
  }
}
export async function saveGraph() {
  try {
    await saveFile(`${slug(state().name)}.protex.json`, JSON.stringify(toDoc()), 'application/json')
  } catch (e) {
    notify(e instanceof Error ? e.message : 'The graph was not saved.')
  }
}

export function TopBar() {
  const name = useStore((s) => s.name), past = useStore((s) => s.past.length), future = useStore((s) => s.future.length)
  const file = useRef<HTMLInputElement>(null)
  return (
    <header className="top">
      <h1>ProTex</h1>
      <input id="doc-name" aria-label="Graph name" value={name} onChange={(e) => { checkpoint('name'); setState({ name: e.target.value }) }} />
      <nav>
        <select id="examples" aria-label="New graph or example" value="" onChange={(e) => {
          const x = EXAMPLES[+e.target.value - 1]
          if (e.target.value === '0') openDoc({ app: 'protex', version: 1, name: 'Untitled', settings: DEFAULT_SETTINGS, nodes: [], edges: [] })
          else if (x) openDoc(x.build(), x.view)
        }}>
          <option value="" disabled>New</option>
          <option value="0">Empty graph</option>
          <optgroup label="Examples">{EXAMPLES.map((x, i) => <option key={x.name} value={i + 1}>{x.name}</option>)}</optgroup>
        </select>
        <button onClick={() => file.current!.click()}><Icon name="open" /><span>Open</span></button>
        <button onClick={saveGraph}><Icon name="save" /><span>Save</span></button>
        <input ref={file} id="open-file" type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = '' }} />
      </nav>
      <nav>
        <button className="icon" disabled={!past} title="Undo (Ctrl Z)" aria-label="Undo" onClick={undo}><Icon name="undo" /></button>
        <button className="icon" disabled={!future} title="Redo (Ctrl Shift Z)" aria-label="Redo" onClick={redo}><Icon name="redo" /></button>
        <button className="icon" title="Add a node (Space)" aria-label="Add a node" onClick={() => dispatchEvent(new Event('protex:add'))}><Icon name="plus" /></button>
        <button className="icon" title="Tidy the layout" aria-label="Tidy the layout" onClick={tidy}><Icon name="tidy" /></button>
        <button className="icon" title="Frame selected nodes (Ctrl G)" aria-label="Frame selected nodes" onClick={frameSelected}><Icon name="frame" /></button>
        <button className="icon" title="Fit the graph (F)" aria-label="Fit the graph" onClick={() => dispatchEvent(new Event('protex:fit'))}><Icon name="fit" /></button>
      </nav>
      <button className="primary" onClick={() => setState({ exportOpen: true, playing: false })}>Export</button>
    </header>
  )
}
