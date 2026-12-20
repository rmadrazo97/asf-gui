import { highlight } from '../../contextFiles.ts'

/** `text` with each hit of the search in a <mark>; text nodes only. */
export function Hl({ text, q }: { text: string; q: string }) {
  if (!q.trim()) return <>{text}</>
  return <>{highlight(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>
}
