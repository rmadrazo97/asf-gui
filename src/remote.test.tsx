// @vitest-environment jsdom
// The remote address with deciding there on (`remoteDecisions: "on"`), off, and with a console server that never says it:
// signed out, the owner, not the owner, a sign-in that ended, and what is never served there. Made-up names only.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Console } from './App.tsx'
import { SAMPLE } from './data.ts'
import {
  DecideContext, NOT_OWNER_ENDED, sendDecision, sendFactoryAct, UNREADABLE, useDecideApi, type ConsoleSession, type ConsoleWhoami, type DecideApi, type SignInFlow,
} from './decide.ts'
import { RUN_PR_CONFLICT, WHOAMI_OWNER } from './fixtures/v1-inbox.ts'
import { CARD_READY, REVIEW_KEY } from './fixtures/v1-review.ts'
import { fetchConsoleInfo, REFRESH_MS, toNeed } from './live.ts'
import { RemoteLimits, remotePlace } from './remote.ts'
import { REMOTE_REVIEW, REMOTE_WORDS, toReviewCard } from './review.ts'
import { useWhoami } from './useWhoami.ts'
import { toViewer, why, type Viewer } from './viewer.ts'
import { DecisionPanel } from './components/DecisionPanel.tsx'
import { AddAppDialog } from './components/apps/AddAppDialog.tsx'
import { inboxBanners } from './components/inbox/banners.ts'
import { ItemMocks } from './components/inbox/ItemMocks.tsx'
import { ReviewRunPr } from './components/inbox/ReviewCard.tsx'
import { PauseControl } from './components/shell/PauseControl.tsx'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear() })

const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const EMAIL = 'owner@example.test'
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2026-12-20T18:00:00.000Z' }
const OUT: ConsoleSession = { decide: 'signed-out', decisions: 'on', signIn: 'web' }
const NOT_OWNER: ConsoleSession = { ...OUT, code: 'not-owner' }
const OFF: ConsoleSession = { decide: 'off', code: 'remote', reason: 'decisions are only possible on this computer' }
const UNAVAILABLE: ConsoleSession = { decide: 'off', code: 'unavailable', reason: 'the factory config could not be read' }
const AWAY: ConsoleWhoami = { viewer: 'remote' }
const ME: ConsoleWhoami = { viewer: 'signed-in', whoami: WHOAMI_OWNER }
const OWNER = toViewer(ON, ME, false)
const REFUSED = { error: 'only the factory’s owner decides and acts from the remote address', code: 'not-owner' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const flowOf = (start = vi.fn(async () => {})): SignInFlow => ({ code: null, error: null, busy: false, start, signOut: async () => {} })

function page(session: ConsoleSession, whoami: ConsoleWhoami, opts: { decides?: boolean; ended?: boolean } = {}) {
  const flow = flowOf()
  const api: DecideApi = {
    session, load: () => {}, reload: vi.fn(async () => {}), flow, ended: opts.ended,
    fetcher: async url => url === '/_console/whoami' ? json(whoami) : json({}, 404),
  }
  vi.stubGlobal('fetch', async () => json({}, 404))
  const view = render(<DecideContext value={api}><Console view="home" d={SAMPLE} link="live" ageMs={0} now={NOW} remoteEmail={EMAIL}
    {...(opts.decides === false ? {} : { remoteDecisions: 'on' as const })} /></DecideContext>)
  return { ...view, flow, q: (s: string) => view.container.querySelector(s) }
}
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })

describe('the two facts: being on the remote address, and deciding there', () => {
  it('only an email with remoteDecisions exactly "on" decides; an email without it is view only; no email is local', () => {
    const at = (email: string | null, remoteDecisions?: 'on') => remotePlace({ apiPort: 7001, email, remoteDecisions }, 'console.example.test')
    expect(at(null)).toEqual({ away: false, viewOnly: false, decides: false, limited: false })
    expect(at(null, 'on')).toEqual({ away: false, viewOnly: false, decides: false, limited: false })
    expect(at(EMAIL)).toEqual({ away: true, viewOnly: true, decides: false, limited: false })
    expect(at(EMAIL, 'on')).toEqual({ away: true, viewOnly: false, decides: true, limited: true })
  })

  it('until the console info is read, a page that is not at a local address offers no review, Sync or mocks', () => {
    const at = (host: string) => remotePlace({ apiPort: null, email: null }, host).limited
    expect(at('console.example.test')).toBe(true)
    for (const h of ['127.0.0.1:5174', 'localhost:5174', '127.0.0.1', '']) expect(at(h)).toBe(false)
  })

  it('console info: "on" is read; anything else is off', async () => {
    const info = (remoteDecisions?: unknown) => fetchConsoleInfo(async () => json({ apiPort: 7001, email: EMAIL, remoteDecisions }))
    expect(await info('on')).toEqual({ apiPort: 7001, email: EMAIL, remoteDecisions: 'on' })
    for (const v of [undefined, 'off', true, 'ON', 1]) expect(await info(v)).toEqual({ apiPort: 7001, email: EMAIL })
  })

  it('the viewer comes from the session once deciding is on, and stays view only while it is off', () => {
    expect(toViewer(OUT, AWAY, false)).toEqual({ kind: 'signed-out' })
    expect(toViewer(ON, ME, false).kind).toBe('signed-in')
    expect(toViewer(ON, ME, true)).toEqual({ kind: 'remote' })
    // The console server ended the session before the page read it again: never the owner's buttons, never "view only".
    expect(toViewer(ON, AWAY, false)).toEqual({ kind: 'signed-out' })
    expect(toViewer(UNAVAILABLE, null, false).kind).toBe('off')
    const other = toViewer(NOT_OWNER, AWAY, false)
    expect(other).toEqual({ kind: 'remote', notOwner: true })
    expect(why('accept', other, NOW)).toEqual({ text: "View only on the remote address: only the factory's owner can decide" })
  })

  it('banners: signed out offers sign-in; off and not the owner do not; unavailable is not shown as view only', () => {
    const b = (viewOnly: boolean, session: ConsoleSession | null) => inboxBanners({ viewOnly, session, paused: false, needsPartial: false })
    expect(b(false, OUT)).toEqual(['signed-out'])
    expect(b(false, ON)).toEqual([])
    expect(b(true, OFF)).toEqual(['remote'])
    expect(b(false, NOT_OWNER)).toEqual(['remote'])
    expect(b(false, UNAVAILABLE)).not.toContain('remote')
  })
})

describe('the page at the remote address', () => {
  it("today's server answers (no remoteDecisions): view only, no sign-in, Sync as before, no new line", async () => {
    const { q, container } = page(OFF, AWAY, { decides: false })
    await settle()
    expect(q('[data-banner="remote"]')?.textContent).toBe('View only on the remote address. Actions are commands to copy.')
    expect(container.querySelector('[data-sign-in], [data-sign-in-button], [data-sign-in-other], [data-mocks-not-shown], [data-remote-limits]')).toBeNull()
    expect(q('[data-sync="page"]')).toBeTruthy()
    expect(q('[data-person="remote"]')?.textContent).toContain('read-only')
    expect(document.documentElement.dataset.remote).toBeUndefined()
  })

  it('signed out: the banner and the sidebar offer the sign-in; no Sync button', async () => {
    const { q, flow } = page(OUT, AWAY)
    await settle()
    const button = q('[data-banner="signed-out"] [data-sign-in-button]')!
    expect(button.textContent).toBe('Sign in with GitHub')
    fireEvent.click(button)
    expect(flow.start).toHaveBeenCalledTimes(1)
    expect(q('[data-person="signed-out"]')?.textContent).toContain('To decide here')
    expect(q('[data-banner="remote"]')).toBeNull()
    expect(q('[data-sync]')).toBeNull()
    expect(document.documentElement.dataset.remote).toBe('decides')
  })

  it('the owner: signed in with the account menu, no view-only banner, no Sync', async () => {
    const { q } = page(ON, ME)
    await settle()
    expect(q('[data-banner="remote"], [data-banner="signed-out"]')).toBeNull()
    expect(q('[data-account-trigger="side"]')?.textContent).toContain(WHOAMI_OWNER.login!)
    expect(q('[data-sync]')).toBeNull()
  })

  it('not the owner: the view-only text, one line why, a small way to use another account, and no other prompt', async () => {
    const { q, container, flow } = page(NOT_OWNER, AWAY)
    await settle()
    const banner = q('[data-banner="remote"]')!
    expect(banner.textContent).toContain('View only on the remote address. Actions are commands to copy.')
    expect(banner.querySelector('[data-not-owner]')?.textContent).toBe("Only the factory's owner can decide.")
    fireEvent.click(banner.querySelector('[data-sign-in-other]')!)
    expect(flow.start).toHaveBeenCalledTimes(1)
    expect(container.querySelectorAll('[data-sign-in]')).toHaveLength(1)
    expect(q('[data-sign-in-button], [data-person="signed-out"], [data-factory-run]')).toBeNull()
  })

  it('ended: "Sign in again" in the banner', async () => {
    const { q } = page(OUT, AWAY, { ended: true })
    await settle()
    expect(q('[data-banner="signed-out"][data-sign-in-ended]')?.textContent).toContain('Your GitHub sign-in ended.')
    expect(q('[data-banner="signed-out"] [data-sign-in-button]')?.textContent).toBe('Sign in again')
  })
})

describe('a sign-in that ends at the remote address', () => {
  it('whoami `remote` while the session says signed in reads the session again', async () => {
    const reload = vi.fn(async () => {})
    const fetcher = async () => json(AWAY)
    const api: DecideApi = { session: ON, fetcher, load: () => {}, reload }
    renderHook(() => useWhoami(ON, false, fetcher), { wrapper: ({ children }) => <DecideContext value={api}>{children}</DecideContext> })
    await settle()
    expect(reload).toHaveBeenCalled()
  })

  it('signed in, then signed out, is ended; then `not-owner` is not', async () => {
    let session = ON
    const fetcher = async () => json(session)
    const { result } = renderHook(() => useDecideApi(fetcher))
    await act(async () => { await result.current.reload() })
    session = OUT
    await act(async () => { await result.current.reload() })
    expect(result.current.ended).toBe(true)
    session = NOT_OWNER
    await act(async () => { await result.current.reload() })
    expect(result.current.ended).toBe(false)
  })

  it('a 403 `not-owner` says nothing was done and ends the sign-in; a factory refusal by that name does not', async () => {
    expect(await sendDecision(async () => json(REFUSED, 403), 'accept', {}, null)).toMatchObject({ ok: false, status: 403, message: NOT_OWNER_ENDED, ended: true })
    expect(await sendFactoryAct(async () => json(REFUSED, 403), 'pause', {})).toMatchObject({ ok: false, message: NOT_OWNER_ENDED, ended: true })
    expect(await sendFactoryAct(async () => json({ error: { code: 'refused', rule: 'not-owner', message: 'no' } }, 403), 'pause', {})).not.toHaveProperty('ended')
    expect(await sendFactoryAct(async () => json({ error: 'sign in again' }, 401), 'pause', {})).toMatchObject({ ok: false, ended: true })
  })

  it('a 200 that is not an answer (a login page in between) is never shown as done', async () => {
    expect(await sendFactoryAct(async () => new Response('<!doctype html><title>Log in</title>'), 'pause', {})).toMatchObject({ ok: false, message: UNREADABLE })
  })

  it('accept refused as `not-owner`: the message says nothing was done, no Done line, and the session is read again', async () => {
    const onSignedOut = vi.fn()
    const { container } = render(<Accept fetcher={async () => json(REFUSED, 403)} onSignedOut={onSignedOut} />)
    fireEvent.change(container.querySelector('[data-confirm="accept"]')!, { target: { value: 'SHOP-60' } })
    await act(async () => { fireEvent.click(container.querySelector('[data-send="accept"]')!) })
    expect(container.querySelector('[data-decide="accept"] [role="alert"]')?.textContent).toContain('Nothing was done')
    expect(container.textContent).not.toContain('Sent.')
    expect(onSignedOut).toHaveBeenCalledTimes(1)
  })

  it('pause refused as `not-owner`: the open question stays and says so, even once the viewer is view only', async () => {
    const reload = vi.fn(async () => {})
    const api: DecideApi = { session: ON, fetcher: async () => json(REFUSED, 403), load: () => {}, reload }
    const ui = (viewer: Viewer) => <DecideContext value={api}><PauseControl paused={false} viewer={viewer} onSent={async () => {}} /></DecideContext>
    const { rerender } = render(ui(OWNER))
    fireEvent.click(document.querySelector('[data-factory-run]')!)
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run-send]')!) })
    expect(reload).toHaveBeenCalled()
    rerender(ui({ kind: 'remote', notOwner: true }))
    expect(document.body.textContent).toContain('Nothing was done')
  })
})

const BRIEF = { title: 'Round totals', intent: 'Round half up.', acceptance: ['10.005 shows 10.01'], questions: ['Which places? [two]'], version: 1, status: 'draft', sha256: 'a'.repeat(64), acceptable: true }
function Accept({ fetcher = async () => json({}), onSignedOut }: { fetcher?: () => Promise<Response>; onSignedOut?: () => void }) {
  return <DecisionPanel itemKey="SHOP-60" title="Round totals" state="triaged" wait="accept" brief={BRIEF as never} asked={[]} adjustShown fetcher={fetcher} locked={false} onSignedOut={onSignedOut} />
}

describe('what is never served at the remote address', () => {
  const PR = 'https://github.com/example/shop/pull/63'
  const need = toNeed({ ...RUN_PR_CONFLICT, key: REVIEW_KEY, app: 'shop', prNumber: 63, prUrl: PR } as never)
  const env = { viewer: OWNER, now: NOW, detail: { state: 'loading' as const }, onSent: async () => {}, onReload: async () => {} }
  const review = (remote: boolean) => render(<RemoteLimits value={remote}>
    <ReviewRunPr need={need} env={env} card={toReviewCard({ ...CARD_READY, pr: { ...CARD_READY.pr, number: 63, url: PR } }, REVIEW_KEY)!} reload={async () => {}} /></RemoteLimits>).container

  it('review: no Approve or Request changes, a plain line and the pull request on GitHub', () => {
    const c = review(true)
    const row = c.querySelector('[data-review-acts="remote"]')!
    expect(row.textContent).toContain(REMOTE_REVIEW)
    expect(row.querySelector('a')?.getAttribute('href')).toBe(PR)
    expect(c.querySelector('[data-review-open]')).toBeNull()
    expect(c.textContent).not.toContain(REMOTE_WORDS)
    cleanup()
    expect(review(false).querySelector('[data-review-open="approve"]')).toBeTruthy()
  })

  it('mocks: nothing is read, and the line shows where the panel would be', () => {
    const f = vi.fn(async () => json({}, 403))
    const { container } = render(<RemoteLimits value><ItemMocks itemKey="SHOP-60" fetcher={f} /></RemoteLimits>)
    expect(container.querySelector('[data-mocks-not-shown="panel"]')?.textContent).toBe("Mocks are not shown here. See them on the factory's computer.")
    expect(f).not.toHaveBeenCalled()
  })

  it('the accept form says it again just before each Accept, and never on the local address', () => {
    const { container, unmount } = render(<RemoteLimits value><Accept /></RemoteLimits>)
    for (const id of ['accept', 'adjust']) {
      const line = container.querySelector(`[data-mocks-not-shown="${id}"]`)!
      expect(line.textContent).toBe("Mocks are not shown here. Check for them on the factory's computer before you accept.")
      expect(line.nextElementSibling?.querySelector(`[data-send="${id}"]`)).toBeTruthy()
    }
    unmount()
    expect(render(<Accept />).container.querySelector('[data-mocks-not-shown]')).toBeNull()
  })

  it('the add-an-app dialog has no Sync now, and keeps the command', () => {
    const ui = (on: boolean) => <RemoteLimits value={on}><AddAppDialog open onOpenChange={() => {}} onSync={() => {}} syncing={false} apps={[]} /></RemoteLimits>
    const { rerender } = render(ui(true))
    expect(document.querySelector('[data-sync="dialog"]')).toBeNull()
    expect(document.querySelector('[data-sync-remote]')?.textContent).toContain('Sync is not available on the remote address.')
    expect(document.body.textContent).toContain('factory config --refresh')
    rerender(ui(false))
    expect(document.querySelector('[data-sync="dialog"]')).toBeTruthy()
  })
})

it('an unavailable session is read again by itself', async () => {
  vi.useFakeTimers()
  let session = UNAVAILABLE
  const fetcher = async () => json(session)
  const { result } = renderHook(() => useDecideApi(fetcher))
  await act(async () => { result.current.load(); await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.session).toEqual(UNAVAILABLE)
  session = OUT
  await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS + 1000) })
  expect(result.current.session).toEqual(OUT)
})
