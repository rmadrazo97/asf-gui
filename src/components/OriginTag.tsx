/** Who asked for an item, as a small tag: "by you" (person) or "by agent"; nothing when not said. */
export function OriginTag({ origin }: { origin: 'person' | 'agent' | null }) {
  if (!origin) return null
  return <span className="tag origin" data-f="origin">{origin === 'person' ? 'by you' : 'by agent'}</span>
}
