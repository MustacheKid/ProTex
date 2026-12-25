import sheet from '../assets/thumbs.json'
import url from '../assets/thumbs.webp'

const rows = Math.ceil(sheet.types.length / sheet.columns)

/** A small picture of what a node does, cut from the sheet that `npm run thumbs` draws. */
export function NodeThumb({ type }: { type: string }) {
  const i = sheet.types.indexOf(type)
  const style = i < 0 ? undefined : {
    backgroundImage: `url(${url})`,
    backgroundSize: `${sheet.columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${((i % sheet.columns) / (sheet.columns - 1)) * 100}% ${(Math.floor(i / sheet.columns) / (rows - 1)) * 100}%`,
  }
  return <i className="node-thumb" aria-hidden style={style} />
}
