import '@fontsource-variable/geist/wght.css'
import '@xyflow/react/style.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { draw, probe, start } from './engine/runtime'
import { restore, autosave } from './graph/files'
import { openDoc, toDoc, useStore } from './graph/store'
import { EXAMPLES } from './graph/examples'
import { NODES } from './nodes'
import { App } from './ui/App'

const root = createRoot(document.getElementById('root')!)

async function boot() {
  try {
    start()
  } catch (e) {
    root.render(
      <div className="fatal">
        <h1>ProTex needs a newer graphics setup</h1>
        <p>{e instanceof Error ? e.message : String(e)} Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.</p>
      </div>,
    )
    return
  }
  const saved = await restore()
  if (saved?.nodes.length) openDoc(saved)
  else openDoc(EXAMPLES[0].build(), EXAMPLES[0].view)
  root.render(<App />)
  let timer = 0
  useStore.subscribe((s, p) => {
    if (s.nodes === p.nodes && s.edges === p.edges && s.settings === p.settings && s.name === p.name) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void autosave(toDoc()).catch(() => undefined), 600)
  })
}
void boot()

// Used by the browser tests to check that every shader compiles and gives sane values, and by scripts/thumbs.mjs.
Object.assign(window, { protexTest: { types: NODES.map((n) => n.type), probe, draw } })
