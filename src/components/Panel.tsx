import type { ReactNode } from 'react'
import type { Tone } from '../data.ts'
import { statusTone } from '../live.ts'

/** Shared card and status parts for the Health, Configuration, Machines and Context screens. */

export function Card({ title, hint, children, className, ...rest }: {
  title?: string; hint?: ReactNode; children: ReactNode; className?: string; [data: `data-${string}`]: string | undefined
}) {
  return (
    <section className={`card ${className ?? ''}`} {...rest}>
      {title && <div className="card-h"><h2>{title}</h2>{hint && <span className="hint">{hint}</span>}</div>}
      {children}
    </section>
  )
}

const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', bad: 'p-bad', acc: 'p-acc running', mute: 'p-mute' }

/** A status pill in one of the console's tones. */
export function Status({ tone, label }: { tone: Tone; label: string }) {
  return <span className={`pill ${TONE[tone]}`} data-tone={tone}>{label}</span>
}

/** Shown for a field the factory did not send; never replaced by a made-up value. */
export function NotReported() {
  return <span className="sub" data-not-reported>not reported</span>
}

/** A status pill for a factory status word (ok, fail, unknown, broken, …); "not reported" when it is missing. */
export function StatusWord({ status, label }: { status: string | null | undefined; label?: string }) {
  if (!status) return <NotReported />
  return <Status tone={status === 'broken' ? 'bad' : statusTone(status)} label={label ?? status} />
}

/** One named status line: name, pill and a detail, as `factory status` prints it. */
export function StatusRow({ name, children, detail, ...rest }: { name: string; children: ReactNode; detail?: ReactNode; [data: `data-${string}`]: string | undefined }) {
  return <div className="hl" {...rest}><span className="name">{name}</span>{children}<span className="detail">{detail}</span></div>
}
