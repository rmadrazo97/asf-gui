import { useSignInFlow, type ConsoleSession, type SignInFlow } from '../decide.ts'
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
 * With `flow` (the console-wide one), a sign-in in progress outlives this panel and shows again when it opens.
 * `buttonOnly` (an item card's Sign in): the code and the GitHub link show only in the page's sign-in banner, never
 * inside a card, so while a sign-in waits for GitHub the card shows nothing here.
 */
export function SignIn({ session, fetcher, onChange, flow, buttonOnly = false }: {
  session: ConsoleSession; fetcher: Fetch; onChange: () => void | Promise<void>; flow?: SignInFlow; buttonOnly?: boolean
}) {
  const own = useSignInFlow(fetcher, onChange)
  const { code, error, busy, start, signOut: out } = flow ?? own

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
  if (buttonOnly && code) return null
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
