import { parseDoc, type Doc } from './doc'

interface Downloads {
  save(f: { filename: string; data: Blob }): Promise<unknown>
}
declare global {
  interface Window {
    claude?: { use?: (name: string) => Promise<unknown> }
  }
}

/** Saves through the host page when embedded in one that blocks ordinary downloads. */
export async function saveFile(filename: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type })
  const host = window.claude?.use
  if (host) {
    const d = (await host('downloads')) as Downloads | null
    if (!d) throw new Error('This page cannot save files here. Run ProTex on its own to export.')
    await d.save({ filename, data: blob })
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
export const slug = (s: string) => s.trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'untitled'

/** Embeds a picture in the graph, shrinking very large ones so files stay a sensible size. */
export async function pictureToUrl(file: Blob, max = 2048): Promise<string> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  if (k === 1 && file.size < 1_500_000 && /png|jpeg|webp/.test(file.type))
    return new Promise((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(r.result as string)
      r.onerror = () => rej(r.error)
      r.readAsDataURL(file)
    })
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/webp', 0.94)
}

// The working graph is kept in IndexedDB, since pictures easily outgrow localStorage.
const db = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('protex', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
export async function autosave(doc: Doc) {
  const d = await db()
  d.transaction('kv', 'readwrite').objectStore('kv').put(JSON.stringify(doc), 'current')
  d.close()
}
export async function restore(): Promise<Doc | null> {
  try {
    const d = await db()
    const text = await new Promise<string | undefined>((res, rej) => {
      const r = d.transaction('kv').objectStore('kv').get('current')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    d.close()
    return text ? parseDoc(JSON.parse(text)) : null
  } catch {
    return null
  }
}
