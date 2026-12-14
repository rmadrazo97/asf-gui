import { useEffect, useRef, useState } from 'react'
import { pollSignIn, signOut, startSignIn, type ConsoleSession, type DeviceCode } from '../decide.ts'
import type { Fetch } from '../useItemDetail.ts'
import { Button } from './ui/button.tsx'

const hhmm = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * GitHub device sign-in, as the CLI does it: "Sign in to decide here" shows a short code and the
 * GitHub link, then waits until GitHub says yes. Shown only where sign-in is possible (signed-out),
 * or as "Signed in until HH:MM" with Sign out. The GitHub token stays on the console server.
 */
export function SignIn({ session, fetcher, onChange }: { session: ConsoleSession; fetcher: Fetch; onChange: () => void | Promise<void> }) {
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const poll = (interval: number) => {
    timer.current = setTimeout(async () => {
      const r = await pollSignIn(fetcher)
      if (!r.ok) { setError(r.message); setCode(null); return }
      if (r.body.state === 'pending') { poll(interval); return }
      setCode(null)
      if (r.body.state === 'signed-in') { await onChange(); return }
      setError(r.body.state === 'denied' ? 'Sign-in was denied on GitHub.' : 'The code expired. Start again.')
    }, Math.max(1, interval) * 1000)
  }

  const start = async () => {
    setError(null)
    setBusy(true)
    const r = await startSignIn(fetcher)
    setBusy(false)
    if (!r.ok) { setError(r.message); return }
    // Only GitHub's own address is ever shown as the link.
    if (!r.body.verificationUri.startsWith('https://github.com/')) { setError('GitHub sent an unexpected address.'); return }
    setCode(r.body)
    poll(r.body.interval)
  }

  const out = async () => {
    setError(null)
    const r = await signOut(fetcher)
    if (!r.ok) { setError(r.message); return }
    await onChange()
  }

  if (session.decide === 'signed-in') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px]" data-signed-in>
        <span>Signed in{session.expiresAt ? ` until ${hhmm(session.expiresAt)}` : ''}</span>
        <Button variant="outline" size="sm" onClick={out} data-sign-out>Sign out</Button>
        {error && <span role="alert" className="text-bad" data-error="signout">{error}</span>}
      </div>
    )
  }
  if (session.decide !== 'signed-out') return null
  return (
    <div className="grid gap-2 text-[13px]" data-sign-in>
      {code ? (
        <p className="m-0" data-device-code>
          Enter <code className="mono" data-user-code>{code.userCode}</code> at{' '}
          <a href={code.verificationUri} target="_blank" rel="noreferrer" data-verification-uri>{code.verificationUri}</a>. Waiting for GitHub…
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={start} disabled={busy} data-sign-in-button>Sign in to decide here</Button>
          {error && <span role="alert" className="text-bad" data-error="signin">{error}</span>}
        </div>
      )}
    </div>
  )
}
