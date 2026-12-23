// @vitest-environment jsdom
// Plan item 17: the console's GitHub sign-in UI (the v23 mock). The web button, the account menu with Your access and
// Sign out, the no-access page, a role's disabled action ("Needs write on owner/name") and the sign-in-ended banner.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACT_NEEDS, lacks, needText, roleAtLeast, roleOn, type Access } from './access.ts'
import type { WhoamiView } from './api.ts'
import { Console } from './App.tsx'
import type { AppCard } from './apps/model.ts'
import { CONFIG, NEEDS, NOW, STATUS } from './apps/fixtures.ts'
import { syncFactory } from './apps/sync.ts'
import { NeedsRole, WhyLine } from './components/inbox/RunControl.tsx'
import { Banners } from './components/inbox/Banners.tsx'
import { AccountMenu, NoAccess, YourAccess } from './components/shell/AccountMenu.tsx'
import { SignIn } from './components/SignIn.tsx'
import { DecideContext, fetchSession, GITHUB_AUTHORIZE, LAST_SIGN_IN_KEY, PERSON_CHANGED, PERSON_UNSURE, returnHere, sendAct, SIGNED_IN_KEY, startWebSignIn, useDecideApi, useSignInFlow, type DecideApi } from './decide.ts'
import { toConsoleData } from './live.ts'
import { untilText } from './shell.ts'
import type { Fetch } from './useItemDetail.ts'
import { toViewer, why, whyPause, whyRequest, type Viewer } from './viewer.ts'

afterEach(() => { cleanup(); vi.useRealTimers() })

/** The browser stays where it is. */
const NAV = { go: () => {}, returnTo: () => '/', reload: () => {} }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const AUTH = `${GITHUB_AUTHORIZE}client_id=Iv1.example&state=s`
const OWNER: WhoamiView = { login: 'octo-cat', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }
const ACCESS: Access = { controlRepo: 'acme/factory-control', roles: { 'acme/web-shop': 'write', 'Acme/Factory-Control': 'read', 'acme/docs': 'triage' } }
const signedIn = (extra: Partial<Extract<Viewer, { kind: 'signed-in' }>> = {}): Viewer => ({
  kind: 'signed-in', login: 'octo-cat', level: 'ship', owner: true, canDecide: true, canAct: true, decisions: 'on', freshUntil: null, ...extra,
})

describe('roles (src/access.ts)', () => {
  it("rank GitHub's five roles; no access holds nothing", () => {
    expect(roleAtLeast('admin', 'maintain')).toBe(true)
    expect(roleAtLeast('write', 'write')).toBe(true)
    expect(roleAtLeast('triage', 'write')).toBe(false)
    expect(roleAtLeast(null, 'read')).toBe(false)
  })

  it('read a repo without letter case; a repo not listed is no access', () => {
    expect(roleOn(ACCESS, 'acme/factory-control')).toBe('read')
    expect(roleOn(ACCESS, 'ACME/web-shop')).toBe('write')
    expect(roleOn(ACCESS, 'acme/elsewhere')).toBeNull()
    expect(roleOn(ACCESS, null)).toBeNull()
  })

  it('deciding and run control need write on the app, a request triage, pause and resume maintain on the control repo', () => {
    for (const a of ['accept', 'adjust', 'cancel', 'answer', 'retry', 'close', 'kill'] as const) expect(ACT_NEEDS[a]).toEqual({ role: 'write', on: 'app' })
    expect(ACT_NEEDS.request).toEqual({ role: 'triage', on: 'app' })
    expect(ACT_NEEDS.pause).toEqual({ role: 'maintain', on: 'factory' })
    expect(lacks('accept', ACCESS, 'acme/web-shop')).toBeNull()
    expect(lacks('accept', ACCESS, 'acme/docs')).toEqual({ role: 'write', repo: 'acme/docs' })
    expect(lacks('request', ACCESS, 'acme/docs')).toBeNull()
    expect(lacks('pause', ACCESS, 'acme/web-shop')).toEqual({ role: 'maintain', repo: 'acme/factory-control' })
    // No repo known: nothing on an app is allowed, and the words still name the role.
    expect(lacks('retry', ACCESS, null)).toEqual({ role: 'write', repo: null })
    expect(needText({ role: 'write', repo: null })).toBe("Needs write on this app's repo")
    expect(needText({ role: 'write', repo: 'acme/docs' })).toBe('Needs write on acme/docs')
  })
})

describe('the viewer with and without roles', () => {
  it('whoami sends no roles today, so the viewer has none and every answer is as before', () => {
    const v = toViewer({ decide: 'signed-in', decisions: 'on' }, { viewer: 'signed-in', whoami: OWNER }, false)
    expect(v.kind === 'signed-in' && v.access).toBeUndefined()
    expect(why('accept', v, NOW, 'acme/anything')).toBeNull()
    expect(why('kill', v, NOW, null)).toBeNull()
    expect(whyPause(v, NOW)).toBeNull()
    expect(whyRequest(v, NOW, null)).toBeNull()
  })

  it('with roles, a missing role says which, on which repo, and carries it for the disabled button', () => {
    const v = signedIn({ access: ACCESS })
    expect(why('accept', v, NOW, 'acme/web-shop')).toBeNull()
    expect(why('accept', v, NOW, 'acme/docs')).toEqual({ text: 'Needs write on acme/docs', need: { role: 'write', repo: 'acme/docs' } })
    expect(why('retry', v, NOW, 'acme/docs')?.text).toBe('Needs write on acme/docs')
    expect(whyRequest(v, NOW, 'acme/docs')).toBeNull()
    expect(whyRequest(v, NOW, 'acme/elsewhere')?.text).toBe('Needs triage on acme/elsewhere')
    expect(whyPause(v, NOW)?.text).toBe('Needs maintain on acme/factory-control')
    // Maintain on the control repo is enough: pause names no app, so no app role is asked for.
    expect(whyPause(signedIn({ access: { ...ACCESS, roles: { 'acme/factory-control': 'maintain' } } }), NOW)).toBeNull()
    expect(whyPause(signedIn({ access: { ...ACCESS, roles: { 'acme/factory-control': 'admin', 'acme/web-shop': 'admin' } } }), NOW)).toBeNull()
    // The factory's own flags still count after the role.
    expect(whyPause(signedIn({ access: { ...ACCESS, roles: { 'acme/factory-control': 'admin' } }, canAct: false, level: 'propose' }), NOW)?.text).toBe('Needs Build level')
    // The factory's own flags still count once the role is there.
    expect(why('retry', signedIn({ access: ACCESS, canAct: false, level: 'propose' }), NOW, 'acme/web-shop')?.text).toBe('Needs Build level')
  })

  it('a role the person lacks shows a disabled button with its tip and the same words as a line, and no command', () => {
    const w = why('accept', signedIn({ access: ACCESS }), NOW, 'acme/docs')!
    const { container } = render(<WhyLine why={w} command="factory accept GH-1" label="Accept" />)
    const button = container.querySelector<HTMLButtonElement>('[data-needs-role-button]')!
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Accept')
    expect(button.getAttribute('aria-description')).toBe('Needs write on acme/docs')
    expect(button.parentElement?.getAttribute('data-si-tip')).toBe('Needs write on acme/docs')
    expect(container.querySelector('[data-why-text]')?.textContent).toBe('Needs write on acme/docs')
    expect(container.querySelector('[data-why-command]')).toBeNull()
    // Without a label (a shared line), the words alone.
    const bare = render(<NeedsRole why={w} />)
    expect(bare.container.querySelector('[data-needs-role-button]')).toBeNull()
    expect(bare.container.querySelector('[data-needs-role="write"]')).toBeTruthy()
  })
})

describe('the web sign-in', () => {
  it("reads the session's signIn: 'web', and nothing else as web", async () => {
    expect((await fetchSession(async () => json({ decide: 'signed-out', decisions: 'on', signIn: 'web' }))).signIn).toBe('web')
    expect((await fetchSession(async () => json({ decide: 'signed-out', signIn: 'device' }))).signIn).toBeUndefined()
    expect('signIn' in (await fetchSession(async () => json({ decide: 'signed-out' })))).toBe(false)
  })

  it("goes only to GitHub's authorize page, and comes back to this page", async () => {
    const sent: unknown[] = []
    const f: Fetch = async (_url, init) => { sent.push(JSON.parse(String(init?.body))); return json({ authorizeUrl: AUTH }) }
    expect(await startWebSignIn(f, '/#app/web-shop/inbox')).toEqual({ ok: true, body: { authorizeUrl: AUTH } })
    expect(sent).toEqual([{ returnTo: '/#app/web-shop/inbox' }])
    const evil = await startWebSignIn(async () => json({ authorizeUrl: 'https://github.com.example.com/login/oauth/authorize?x' }), '/')
    expect(evil.ok).toBe(false)
    const refused = await startWebSignIn(async () => json({ error: 'web sign-in is not set up here; use the device sign-in' }, 409), '/')
    expect(refused).toMatchObject({ ok: false, status: 409, message: 'web sign-in is not set up here; use the device sign-in' })
    expect(returnHere({ pathname: '/', search: '', hash: '#app/web-shop/inbox/GH-1' })).toBe('/#app/web-shop/inbox/GH-1')
    expect(returnHere({ pathname: '//evil', search: '', hash: '' })).toBe('/')
    expect(returnHere({ pathname: '/', search: '', hash: '#a b' })).toBe('/')
    expect(returnHere(undefined)).toBe('/')
  })

  it('one click: posts to /_console/signin/web and sends the browser to GitHub; the device path is unchanged', async () => {
    const urls: string[] = []
    const go = vi.fn()
    const f: Fetch = async url => { urls.push(String(url)); return json(String(url).endsWith('/web') ? { authorizeUrl: AUTH } : { userCode: 'AB-CD', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-21T10:00:00Z', interval: 5 }) }
    const nav = { go, returnTo: () => '/#apps', reload: () => {} }
    const web = renderHook(() => useSignInFlow(f, async () => {}, true, nav))
    await act(async () => { await web.result.current.start() })
    expect(urls).toEqual(['/_console/signin/web'])
    expect(go).toHaveBeenCalledWith(AUTH)
    expect(web.result.current.code).toBeNull()
    expect(web.result.current.busy).toBe(true)
    // Back from GitHub restores the page from the cache: the button works again.
    act(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    expect(web.result.current.busy).toBe(false)
    vi.useFakeTimers()
    const device = renderHook(() => useSignInFlow(f, async () => {}, false, nav))
    await act(async () => { await device.result.current.start() })
    expect(urls.at(-1)).toBe('/_console/signin/start')
    expect(device.result.current.code?.userCode).toBe('AB-CD')
    expect(go).toHaveBeenCalledOnce()
  })

  it('the page is loaded again once a device sign-in or a sign-out went through, and not before', async () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const polls = [{ state: 'pending' }, { state: 'signed-in' }]
    let out = json({ error: 'The console server could not sign you out.' }, 502)
    const f: Fetch = async url => url === '/_console/signin/start' ? json({ userCode: 'AB-CD', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-21T10:00:00Z', interval: 5 })
      : url === '/_console/signin/poll' ? json(polls.shift()) : out
    const nav = { go: () => {}, returnTo: () => '/', reload }
    const h = renderHook(() => useSignInFlow(f, async () => {}, false, nav))
    await act(async () => { await h.result.current.start() })
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(reload).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(reload).toHaveBeenCalledTimes(1)
    await act(async () => { await h.result.current.signOut() })
    expect(h.result.current.error).toContain('could not sign you out')
    expect(reload).toHaveBeenCalledTimes(1)
    out = json({ decide: 'signed-out' })
    localStorage.setItem(SIGNED_IN_KEY, '1')
    await act(async () => { await h.result.current.signOut() })
    expect(reload).toHaveBeenCalledTimes(2)
    // Dropped before the page goes, so the next one does not say that the sign-in ended.
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBeNull()
  })

  it('a web sign-in that is refused says so and stays here', async () => {
    const go = vi.fn()
    const f: Fetch = async () => json({ authorizeUrl: 'https://example.com/' })
    const h = renderHook(() => useSignInFlow(f, async () => {}, true, { go, returnTo: () => '/', reload: () => {} }))
    await act(async () => { await h.result.current.start() })
    expect(go).not.toHaveBeenCalled()
    expect(h.result.current.error).toBe('GitHub sent an unexpected address.')
    expect(h.result.current.busy).toBe(false)
  })

  it('the button says "Sign in with GitHub" only when the web sign-in is offered', () => {
    const f: Fetch = async () => json({})
    const web = render(<SignIn session={{ decide: 'signed-out', signIn: 'web' }} fetcher={f} onChange={() => {}} />)
    expect(web.container.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in with GitHub')
    expect(web.container.querySelector('[data-github-mark]')).toBeTruthy()
    cleanup()
    const again = render(<SignIn session={{ decide: 'signed-out', signIn: 'web' }} fetcher={f} onChange={() => {}} again />)
    expect(again.container.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in again')
    cleanup()
    const device = render(<SignIn session={{ decide: 'signed-out' }} fetcher={f} onChange={() => {}} />)
    expect(device.container.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in to decide here')
  })

  it('a web session ends in about 6 months: its end shows as a date, an 8-hour one as a time', () => {
    const now = Date.parse('2026-12-21T10:00:00Z')
    expect(untilText('2026-12-21T18:00:00Z', now)).toMatch(/^\d\d:\d\d$/)
    expect(untilText('2027-06-19T10:00:00Z', now)).toMatch(/^\d{1,2} (Jun|Jul) 2027$/)
    expect(untilText('not a date', now)).toBeNull()
  })
})

describe('when the person changes', () => {
  const who = (login: string | null) => ({ viewer: 'signed-in', whoami: { login, level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] } })
  /** A page on a console server whose session and whoami answers a test sets; `sent` is what else it was asked. */
  const page = async (opts: { login?: string | null } = {}) => {
    const w = {
      session: { decide: 'signed-in', expiresAt: '2099-01-01T00:00:00Z' } as Record<string, unknown>,
      whoami: who(opts.login === undefined ? 'ana-example' : opts.login) as unknown, held: null as Promise<void> | null, sent: [] as string[], reload: vi.fn(),
    }
    const f: Fetch = async url => {
      if (url === '/_console/session') return json(w.session)
      if (url === '/_console/whoami') { const answer = json(w.whoami); await w.held; return answer }
      if (url === '/_console/signin/start') return json({ userCode: 'AB-CD', verificationUri: 'https://github.com/login/device', expiresAt: '2099-01-01T00:00:00Z', interval: 5 })
      if (url === '/_console/signin/poll') { w.session = { decide: 'signed-in', expiresAt: '2099-02-02T00:00:00Z' }; return json({ state: 'signed-in' }) }
      w.sent.push(url)
      return json({})
    }
    const nav = { ...NAV, reload: w.reload }
    const h = renderHook(() => ({ api: useDecideApi(f, nav) }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0); await h.result.current.api.whoami!() })
    const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    return {
      w, h,
      act: () => sendAct(h.result.current.api.fetcher, 'retry', { key: 'GH-1' }),
      /** The sign-in ends by itself, then a device sign-in goes through. */
      signInAgain: async () => {
        w.session = { decide: 'signed-out' }
        await act(async () => { await h.result.current.api.reload() })
        await act(async () => { await h.result.current.api.flow!.start() })
        await settle(5_000)
      },
      /** Another tab signed out or in. */
      otherTab: () => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: SIGNED_IN_KEY })); await vi.advanceTimersByTimeAsync(0) }),
      back: () => act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); await vi.advanceTimersByTimeAsync(0) }),
    }
  }
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear() })

  it('the same person after a device sign-in: no reload, and acts go again', async () => {
    const p = await page()
    await p.signInAgain()
    expect(p.w.reload).not.toHaveBeenCalled()
    expect((await p.act()).ok).toBe(true)
    expect(p.w.sent).toEqual(['/_console/act'])
  })

  it('another person after a device sign-in: a reload, and nothing is sent before it', async () => {
    const p = await page()
    p.w.whoami = who('lee-example')
    await p.signInAgain()
    expect(p.w.reload).toHaveBeenCalledTimes(1)
    // No answer to show either, so their name is never beside the first person's rows.
    expect(await p.h.result.current.api.whoami!()).toBeNull()
    expect(await p.act()).toEqual({ ok: false, status: 409, message: PERSON_CHANGED })
    expect((await syncFactory(p.h.result.current.api.fetcher)).text).toBe(PERSON_CHANGED)
    expect(p.w.sent).toEqual([])
  })

  it('a device sign-in on a page that knew nobody: a reload', async () => {
    const p = await page({ login: null })
    await p.signInAgain()
    expect(p.w.reload).toHaveBeenCalled()
  })

  it('a new sign-in with no access carries no login, so it may be anyone: a reload; without a new sign-in it is not', async () => {
    const p = await page()
    p.w.whoami = { viewer: 'no-access', message: 'not a member' }
    await act(async () => { await p.h.result.current.api.whoami!() })
    expect(p.w.reload).not.toHaveBeenCalled()
    await p.signInAgain()
    expect(p.w.reload).toHaveBeenCalledTimes(1)
  })

  it('another tab: the same person, no reload; another person, a reload; a sign-out leaves the page as it is', async () => {
    const p = await page()
    await p.otherTab()
    p.w.session = { decide: 'signed-out' }
    await p.otherTab()
    expect(p.h.result.current.api.ended).toBe(true)
    p.w.session = { decide: 'signed-in', expiresAt: '2099-02-02T00:00:00Z' }
    await p.otherTab()
    expect(p.w.reload).not.toHaveBeenCalled()
    p.w.whoami = who('lee-example')
    await p.otherTab()
    expect(p.w.reload).toHaveBeenCalledTimes(1)
  })

  it('a change that only the 60 s whoami sees: a reload', async () => {
    const p = await page()
    p.w.whoami = who('lee-example')
    await act(async () => { expect(await p.h.result.current.api.whoami!()).toBeNull() })
    expect(p.w.reload).toHaveBeenCalledTimes(1)
  })

  it('nothing is sent until whoami says who it is: not while it is asked, not on an unreadable answer, not on one asked for before', async () => {
    const p = await page()
    let release = () => {}
    p.w.held = new Promise<void>(ok => { release = ok })
    // Asked before the change, answered after it.
    const old = p.h.result.current.api.whoami!()
    p.w.held = null
    p.w.whoami = { viewer: 'unknown' }
    await p.otherTab()
    await act(async () => { release(); await old })
    expect(await p.act()).toEqual({ ok: false, status: 409, message: PERSON_UNSURE })
    expect(p.w.sent).toEqual([])
    p.w.whoami = who('ana-example')
    await act(async () => { await p.h.result.current.api.whoami!() })
    expect((await p.act()).ok).toBe(true)
    expect(p.w.reload).not.toHaveBeenCalled()
  })

  it('back from the page cache: hidden until it is known whose it is, then shown to the same person or loaded again for another', async () => {
    const p = await page()
    const root = document.documentElement
    let release = () => {}
    p.w.held = new Promise<void>(ok => { release = ok })
    await p.back()
    expect(root.style.visibility).toBe('hidden')
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(0) })
    expect(root.style.visibility).toBe('')
    expect(p.w.reload).not.toHaveBeenCalled()
    p.w.held = null
    p.w.whoami = who('lee-example')
    await p.back()
    expect(p.w.reload).toHaveBeenCalledTimes(1)
    expect(root.style.visibility).toBe('hidden')
    root.style.visibility = ''
  })

  it('back from the page cache with nobody signed in, or no answer: kept when nobody signed in since, else loaded again', async () => {
    for (const session of [{ decide: 'signed-out' }, { decide: 'off', code: 'unavailable' }]) {
      const p = await page()
      p.w.session = session
      // Gone to GitHub and back without signing in.
      await p.back()
      expect(p.w.reload).not.toHaveBeenCalled()
      expect(document.documentElement.style.visibility).toBe('')
      // Somebody signed in on another page, and out again.
      localStorage.setItem(LAST_SIGN_IN_KEY, '2099-03-03T00:00:00Z')
      await p.back()
      expect(p.w.reload).toHaveBeenCalledTimes(1)
      document.documentElement.style.visibility = ''
      p.h.unmount()
    }
  })
})

describe('the sign-in-ended banner', () => {
  const sequence = (answers: unknown[]): Fetch => async url => {
    if (url === '/_console/session') return json(answers.length > 1 ? answers.shift() : answers[0])
    return json({ decide: 'signed-out' })
  }

  it('a sign-in that ends by itself is "ended"; a Sign out is not; a new sign-in clears it', async () => {
    const f = sequence([{ decide: 'signed-in', signIn: 'web' }, { decide: 'signed-out', signIn: 'web' }, { decide: 'signed-in', signIn: 'web' }])
    const h = renderHook(() => useDecideApi(f))
    await vi.waitFor(() => expect(h.result.current.session?.decide).toBe('signed-in'))
    expect(h.result.current.ended).toBe(false)
    await act(async () => { await h.result.current.reload() })
    expect(h.result.current.ended).toBe(true)
    await act(async () => { await h.result.current.reload() })
    expect(h.result.current.ended).toBe(false)

    const g = sequence([{ decide: 'signed-in' }, { decide: 'signed-out' }])
    const k = renderHook(() => useDecideApi(g, NAV))
    await vi.waitFor(() => expect(k.result.current.session?.decide).toBe('signed-in'))
    await act(async () => { await k.result.current.flow!.signOut() })
    expect(k.result.current.session?.decide).toBe('signed-out')
    expect(k.result.current.ended).toBe(false)
  })

  it('shows the amber line with "Sign in again" when ended, and the usual line otherwise', () => {
    const base: DecideApi = { session: { decide: 'signed-out', signIn: 'web' }, fetcher: async () => json({}), load() {}, reload: async () => {} }
    const ended = render(<DecideContext value={{ ...base, ended: true }}><Banners banners={['signed-out']} /></DecideContext>)
    const line = ended.container.querySelector('[data-banner="signed-out"]')!
    expect(line.hasAttribute('data-sign-in-ended')).toBe(true)
    expect(line.textContent).toContain('Your GitHub sign-in ended.')
    expect(line.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in again')
    cleanup()
    const usual = render(<DecideContext value={base}><Banners banners={['signed-out']} /></DecideContext>)
    const l2 = usual.container.querySelector('[data-banner="signed-out"]')!
    expect(l2.hasAttribute('data-sign-in-ended')).toBe(false)
    expect(l2.textContent).toContain('Sign in to decide and act here.')
    expect(l2.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in with GitHub')
  })
})

const APPS: AppCard[] = [
  { id: 'web-shop', repo: 'acme/web-shop' }, { id: 'docs', repo: 'acme/docs' }, { id: 'factory-control', repo: 'acme/factory-control' },
  { id: 'other', repo: 'acme/other' },
].map(a => ({ ...a, color: 'blue' } as unknown as AppCard))

describe('the account menu and Your access', () => {
  it('the sidebar row opens Your access and Sign out', async () => {
    const out = vi.fn()
    const { container } = render(<AccountMenu login="octo-cat" what="Owner · Ship level" avatar="OC" app={null} apps={APPS}
      controlRepo="acme/factory-control" today="Owner · Ship level" onSignOut={out} />)
    const trigger = container.querySelector('[data-account-trigger="side"]')!
    expect(trigger.getAttribute('data-person')).toBe('signed-in')
    expect(trigger.querySelector('b')?.textContent).toBe('octo-cat')
    await act(async () => { fireEvent.click(trigger) })
    const menu = document.querySelector('[data-account-menu]')!
    expect(menu.querySelector('.si-mh b')?.textContent).toBe('@octo-cat')
    expect(menu.querySelector('[data-your-access] em')?.textContent).toBe('Owner · Ship level')
    await act(async () => { fireEvent.click(menu.querySelector('[data-account-sign-out]')!) })
    expect(out).toHaveBeenCalledOnce()
  })

  it('names the role on the app in scope once roles are known', async () => {
    const { container } = render(<AccountMenu login="octo-cat" what="write on web-shop" avatar="OC" access={ACCESS} app={APPS[0]} apps={APPS}
      controlRepo="acme/factory-control" today="Owner" onSignOut={() => {}} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-account-trigger]')!) })
    expect(document.querySelector('[data-your-access] em')?.textContent).toBe('write on web-shop')
  })

  it('Your access lists each app with its repo and role; without roles each says unavailable, never made up', () => {
    render(<YourAccess open onOpenChange={() => {}} login="octo-cat" apps={APPS} controlRepo="acme/factory-control" today="Owner · Ship level" />)
    const rows = [...document.querySelectorAll('[data-access-row]')]
    expect(rows.map(r => r.querySelector('.si-role')?.textContent)).toEqual(['unavailable', 'unavailable', 'unavailable', 'unavailable'])
    expect(document.querySelector('[data-roles-unavailable]')).toBeTruthy()
    expect(document.querySelector('[data-access-row="factory-control"] em')?.textContent).toBe('control repo')
    const link = document.querySelector<HTMLAnchorElement>('[data-access-row="docs"] .si-mg')!
    expect(link.href).toBe('https://github.com/acme/docs/settings/access')
    cleanup()
    render(<YourAccess open onOpenChange={() => {}} login="octo-cat" access={ACCESS} apps={APPS} controlRepo="acme/factory-control" today="" />)
    const roles = [...document.querySelectorAll('[data-access-row] .si-role')].map(r => r.textContent)
    expect(roles).toEqual(['write', 'triage', 'read', 'no access'])
    expect(document.querySelector('[data-roles-unavailable]')).toBeNull()
  })

  it('the no-access page names the person and the repo to ask on, and offers Sign out', async () => {
    const out = vi.fn()
    const { container } = render(<NoAccess app="docs" login="octo-cat" repo="acme/docs" onSignOut={out} />)
    expect(container.querySelector('h2')?.textContent).toBe("You don't have access to docs")
    expect(container.textContent).toContain('@octo-cat')
    expect(container.querySelector<HTMLAnchorElement>('.si-repo')?.href).toBe('https://github.com/acme/docs')
    await act(async () => { fireEvent.click(container.querySelector('[data-no-access-sign-out]')!) })
    expect(out).toHaveBeenCalledOnce()
  })
})

describe('the console with the sign-in', () => {
  const d = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)
  const decideWith = (whoami: unknown): DecideApi => ({
    session: { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2027-06-19T10:00:00Z' },
    fetcher: async url => json(url === '/_console/whoami' ? whoami : {}), load() {}, reload: async () => {},
    flow: { code: null, error: null, busy: false, start: async () => {}, signOut: vi.fn(async () => {}) },
  })

  it('the owner signed in: the account row opens the menu, the app shows as before, and a web session ends on a date', async () => {
    const decide = decideWith({ viewer: 'signed-in', whoami: OWNER })
    const { container } = render(<DecideContext value={decide}><Console view="home" scope={{ app: 'web-shop', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    await vi.waitFor(() => expect(container.querySelector('[data-account-trigger="side"] b')?.textContent).toBe('octo-cat'))
    expect(container.querySelector('[data-account-trigger="side"]')?.getAttribute('title')).toMatch(/^On this computer · until \d{1,2} (Jun|Jul) 2027$/)
    expect(container.querySelector('[data-no-access]')).toBeNull()
    await act(async () => { fireEvent.click(container.querySelector('[data-account-trigger="side"]')!) })
    await act(async () => { fireEvent.click(document.querySelector('[data-account-sign-out]')!) })
    expect(decide.flow!.signOut).toHaveBeenCalledOnce()
  })

  it('a person the factory refuses still reads the app as before: the no-access page waits for roles', async () => {
    const decide = decideWith({ viewer: 'no-access', message: 'not on the people list' })
    const { container } = render(<DecideContext value={decide}><Console view="home" scope={{ app: 'web-shop', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('[data-no-access]')).toBeNull()
    expect(container.querySelector('.ix-chips')).toBeTruthy()
  })
})
