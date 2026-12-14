import type { ReactNode } from 'react'
import type { Tone } from '../data.ts'
import { ageText, statusTone } from '../live.ts'
import type { Read } from '../machines.ts'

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

/** Shown in place of a screen's own read that has no data: loading, not answered, or not read while offline. */
export function ReadState({ what, action, read }: { what: string; action: string; read: Read<unknown> }) {
  return read.state === 'loading'
    ? <div className="card-b sub" data-loading={action}>{what} loading from /v1/{action}…</div>
    : <div className="card-b sub" data-read-unavailable={action}>{what} unavailable: {read.state === 'unreachable' ? "the factory can't be reached" : `/v1/${action} did not answer`}.</div>
}

/** The out-of-date mark, with its age, on a screen's own read whose last good data is kept; nothing on a current one. */
export function OutOfDate({ action, read, now, className }: { action: string; read: Read<unknown>; now: number; className?: string }) {
  if (read.state !== 'ok' || !read.stale) return null
  return <div className={className} data-read-stale={action}>
    <span className="stale">{`Out of date${read.at === undefined ? '' : ` · Last updated ${ageText(Math.max(0, now - read.at))} ago`}`}</span>
  </div>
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
