import { useEffect, useId, useRef, useState } from 'react'
import type { HealthLine } from '../../data.ts'
import { ageText, OFFLINE_FAILS, OFFLINE_MS, REFRESH_MS, type Link } from '../../live.ts'
import { healthWord, pillText } from '../../shell.ts'
import type { VersionItem } from '../../versions.ts'

const LINK_TITLE: Record<Link, string> = {
  live: `Age of the oldest data on screen. Status, needs-you and config are read every ${REFRESH_MS / 1000} s.`,
  stale: `A read from the factory failed; this is the last data it sent. Offline after ${OFFLINE_FAILS} failed status reads in a row or ${OFFLINE_MS / 1000} s without an answer.`,
  offline: "The factory can't be reached.",
  connecting: 'No read from the factory has answered yet.',
  'signed-out': 'The factory answers, but shows its data only to people signed in with GitHub.',
}
const COUNTS_TITLE = 'Need you: decisions, answers and blocked work waiting on you. Failed: runs and triage that failed.'

/**
 * The header's one health pill ("Healthy · 3 need you · 2 failed · 1 running"). Pressed, it opens the technical detail the
 * header used to show: the link and its age, read-only or signed in, local mode, the owner and control repo, the
 * console's address and API port, and the versions. The detail stays in the DOM while closed (hidden, so out of the
 * accessibility tree until opened). It closes on Escape, a press outside, focus moving out of it, or navigation.
 */
export function HealthPill({ link, ageMs, loaded, health, paused = false, counts, running, signedIn, until = null, away = false, owner, controlRepo, settings, settingsWhy, host, apiPort, versions }: {
  link: Link; ageMs: number | null; loaded: boolean
  health: readonly HealthLine[]
  /** The factory is paused (status.paused): the pill never says Healthy then. */
  paused?: boolean
  /** The Inbox rows that need the person and those that failed (`inboxSplit`); null while that is not known. */
  counts: { need: number; failed: number } | null
  running: number
  signedIn: boolean
  /** When the sign-in here ends (HH:MM); null when not known or not signed in. */
  until?: string | null
  /** The remote address with deciding on: the words name it, and what is not available there. */
  away?: boolean
  owner: string; controlRepo: string
  /** What to say in place of the owner and control repo when /v1/config has not answered; null when it has. */
  settings: string | null; settingsWhy?: 'loading' | 'failed'
  host: string; apiPort: number | null
  versions?: VersionItem[]
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); button.current?.focus() } }
    const moved = () => setOpen(false)
    // Tabbing out of the pill and its detail closes it; a focus move inside it (or to nowhere) keeps it open.
    const left = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (to && !box.current?.contains(to)) setOpen(false) }
    const el = box.current
    document.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    window.addEventListener('hashchange', moved)
    el?.addEventListener('focusout', left)
    return () => {
      document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key); window.removeEventListener('hashchange', moved)
      el?.removeEventListener('focusout', left)
    }
  }, [open])

  const place = away ? 'the remote address' : 'this computer'
  const word = healthWord(link, health, ageMs, loaded, paused)
  const tone = link === 'live' ? (word === 'Needs attention' ? 'bad' : word === 'Paused' ? 'warn' : 'ok') : link === 'stale' ? 'warn' : link === 'offline' ? 'bad' : 'mute'
  const linkText = link === 'live' ? (ageMs === null ? 'Live' : `Live · ${ageText(ageMs)}`) : word
  return (
    <div className="hp" ref={box}>
      <button ref={button} type="button" className="hp-pill" data-link={link} data-tone={tone} aria-expanded={open} aria-controls={id}
        title={link === 'live' && counts ? `${LINK_TITLE.live}\n${COUNTS_TITLE}` : LINK_TITLE[link]} onClick={() => setOpen(o => !o)}>
        <i aria-hidden="true" /><span className="hp-txt">{pillText(word, link, counts, running)}</span>
      </button>
      <div className="hp-pop" id={id} role="group" aria-label="This factory's connection" hidden={!open} data-health-detail>
        <div className="hp-rows">
          <span className="hp-k">Link</span><div className="hp-v"><span className="hp-link" data-tone={tone} title={LINK_TITLE[link]}>{linkText}</span></div>
          <span className="hp-k">Access</span><div className="hp-v">{signedIn
            ? <><span className="ro" title={`Signed in on ${place}: you can answer, accept, adjust, cancel, request, retry, close, stop, pause and resume here, as far as your role allows. Undo, replay and takeover stay in your terminal.`} data-strip-signed-in>signed in</span>{until && <small className="hp-until" data-signed-in-until>{away ? 'On the remote address' : 'On this computer'} · until {until}</small>}</>
            : <span className="ro" title={`Read-only until you sign in on ${place}. Undo, replay and takeover stay in your terminal.`}>read-only</span>}
            {away && <small data-remote-limits>Pull request review, Sync and mocks are not available on the remote address.</small>}</div>
          <span className="hp-k">Mode</span><div className="hp-v"><span className="mode" title="Seat route, your own repos only.">LOCAL MODE</span>
            <small>No microVM (every run shares one Lima VM, poc-vm), open egress (no run proxy), the claude login sits in the same VM as agent commands.</small></div>
          <span className="hp-k">Factory</span><div className="hp-v"><span className="factory" title="The factory this console is connected to: its owner and control repo (from /v1/config), the address this console is served on and the factory API port. Run one console per factory.">
            {settings
              ? <><span data-settings-unavailable={settingsWhy}>{settings}</span> · </>
              : <>{owner} · factory <span className="mono">{controlRepo}</span> · </>}console <span className="mono" data-console-host>{host || '—'}</span> · API <span className="mono">:{apiPort ?? '—'}</span>
          </span></div>
          {!!versions?.length && <><span className="hp-k">Versions</span><div className="hp-v"><div className="hp-versions" aria-label="Versions" data-versions>
            {versions.map(v => v.href
              ? <a key={v.label} className="ver" href={v.href} target="_blank" rel="noopener noreferrer" title={v.title}><span className="ver-k">{v.label}</span> {v.text}</a>
              : <span key={v.label} className="ver" title={v.title}><span className="ver-k">{v.label}</span> {v.text}</span>)}
          </div></div></>}
        </div>
        <a className="hp-more" href="#health">Health checks</a>
      </div>
    </div>
  )
}
