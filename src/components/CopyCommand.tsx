import { useState } from 'react'

/** Copies a text to the clipboard; the console never runs it. */
export function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy')
  const copy = () => {
    const done = navigator.clipboard?.writeText(text)
    if (!done) { setLabel('Select the text'); return }
    done.then(
      () => { setLabel('Copied'); setTimeout(() => setLabel('Copy'), 1400) },
      () => setLabel('Select the text'),
    )
  }
  return <button className="btn" type="button" onClick={copy} aria-label={`Copy: ${text}`}>{label}</button>
}

/** An exact CLI command with a Copy button. */
export function Cmd({ text, max }: { text: string; max?: number }) {
  return <div className="cmd" style={max ? { maxWidth: max } : undefined}><code>{text}</code><Copy text={text} /></div>
}
