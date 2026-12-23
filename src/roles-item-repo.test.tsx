// @vitest-environment jsdom
// Before roles go on: every gate checks the item's own app repo. The pane's decidesHere, the selection bar's bulk offer,
// and the cards' RunControl and CancelControl all ask about the repo of the item they act on, so a role on one app never
// opens another app's items. With no roles (today, `access.fromGitHub` off) every answer is exactly as before.
// Plus the sign-in follow-ups: the ended line after a tab closed through the end, a Sign out that fails in the menu, and
// a revoked grant seen by a page other than the Inbox.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Access } from './access.ts'
import { ItemRepoContext } from './access.ts'
import type { WhoamiView } from './api.ts'
import { Console } from './App.tsx'
import { AppRepoContext } from './apps/label.ts'
import { CONFIG, NEEDS, NOW, STATUS } from './apps/fixtures.ts'
import { ActionCards, type CardEnv } from './components/inbox/ActionCard.tsx'
import { cardsRepo } from './components/inbox/cards.ts'
import { CancelControl, RunControl } from './components/inbox/RunControl.tsx'
import { AccountMenu, NoAccess } from './components/shell/AccountMenu.tsx'
import type { AppCard } from './apps/model.ts'
import type { Item, Need } from './data.ts'
import { DecideContext, SIGNED_IN_KEY, useDecideApi, type DecideApi } from './decide.ts'
import { bulkActions, type InboxLine } from './inbox.ts'
import { toConsoleData } from './live.ts'
import type { Fetch } from './useItemDetail.ts'
import { decidesHere, itemRepo, type Viewer } from './viewer.ts'

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear() })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// Two made-up apps on two made-up repos: the person holds write on the first only.
const REPOS: Record<string, string> = { garden: 'example-org/garden', orchard: 'example-org/orchard' }
const repoOf = (app: string): string | null => REPOS[app] ?? null
const ACCESS: Access = { controlRepo: 'example-org/control', roles: { 'example-org/garden': 'write', 'example-org/orchard': 'read' } }
const PLAIN: Viewer = { kind: 'signed-in', login: 'sample-user', level: 'ship', owner: true, canDecide: true, canAct: true, decisions: 'on', freshUntil: null }
const ROLES: Viewer = { ...PLAIN, access: ACCESS }

const need = (kind: string, key: string, app: string | null): Need => ({ kind, key, app, text: `${kind} on ${key}`, cmd: `factory status ${key}`, sev: 'warn' })
const line = (n: Need): Pick<InboxLine, 'need' | 'item'> => ({ need: n, item: null })

describe('decidesHere checks the item\'s own repo', () => {
  const brief = [need('brief', 'GDN-1', 'garden')]
  const question = [need('question', 'ORC-2', 'orchard')]

  it('with no roles (today), the answer is the same with or without a repo', () => {
    for (const v of [PLAIN, { ...PLAIN, owner: false, canDecide: false } as Viewer, { kind: 'signed-out' } as Viewer]) {
      for (const needs of [brief, question]) {
        const bare = decidesHere(needs, v, NOW)
        expect(decidesHere(needs, v, NOW, 'example-org/garden')).toBe(bare)
        expect(decidesHere(needs, v, NOW, 'example-org/orchard')).toBe(bare)
        expect(decidesHere(needs, v, NOW, null)).toBe(bare)
      }
    }
    expect(decidesHere(brief, PLAIN, NOW)).toBe(true)
  })

  it('with roles, write on the item\'s repo decides here; another app\'s write does not, and no repo fails closed', () => {
    expect(decidesHere(brief, ROLES, NOW, cardsRepo(brief, null, repoOf))).toBe(true)
    expect(decidesHere(question, ROLES, NOW, cardsRepo(question, null, repoOf))).toBe(false)
    expect(decidesHere(brief, ROLES, NOW, 'example-org/orchard')).toBe(false)
    expect(decidesHere(brief, ROLES, NOW)).toBe(false)
  })

  it('the repo is the first row that names an app, else the item\'s app; unknown apps have none', () => {
    const item = { app: 'orchard' }
    expect(itemRepo([need('brief', 'K', null), need('raised', 'K', 'garden')], item, repoOf)).toBe('example-org/garden')
    expect(itemRepo([need('brief', 'K', null)], item, repoOf)).toBe('example-org/orchard')
    expect(itemRepo([], null, repoOf)).toBeNull()
    expect(itemRepo([need('brief', 'K', 'nowhere')], null, repoOf)).toBeNull()
    // The cards' order: a budget line never names the repo.
    expect(cardsRepo([need('budget', 'K', 'orchard'), need('brief', 'K', 'garden')], null, repoOf)).toBe('example-org/garden')
  })
})

describe('the bulk offer checks every selected request\'s own repo', () => {
  const gdn = [line(need('failed-run', 'GDN-3', 'garden'))]
  const orc = [line(need('failed-run', 'ORC-4', 'orchard'))]

  it('with no roles (today), the offer is the same with or without the repo lookup', () => {
    for (const v of [PLAIN, { ...PLAIN, canAct: false } as Viewer, { kind: 'signed-out' } as Viewer]) {
      expect(bulkActions([gdn, orc], v, NOW, repoOf)).toEqual(bulkActions([gdn, orc], v, NOW))
    }
    expect(bulkActions([gdn, orc], PLAIN, NOW, repoOf)).toEqual({ actions: ['retry'], why: null })
  })

  it('with roles, rows of an app the person writes to are offered; one row of another app holds the action and names it', () => {
    expect(bulkActions([gdn], ROLES, NOW, repoOf)).toEqual({ actions: ['retry'], why: null })
    expect(bulkActions([gdn, orc], ROLES, NOW, repoOf)).toEqual({
      actions: [], why: { text: 'Needs write on example-org/orchard', need: { role: 'write', repo: 'example-org/orchard' } },
    })
    // A row whose app has no repo, or no lookup at all: fails closed.
    expect(bulkActions([[line(need('failed-run', 'X-5', 'nowhere'))]], ROLES, NOW, repoOf).actions).toEqual([])
    expect(bulkActions([gdn], ROLES, NOW).actions).toEqual([])
  })
})

describe('RunControl and CancelControl check the item\'s own repo', () => {
  const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: async () => json({}), load() {}, reload: async () => {} }
  const controls = (repo: string | null, viewer: Viewer) => render(
    <DecideContext value={api}><ItemRepoContext value={repo}>
      <RunControl action="retry" itemKey="GDN-6" viewer={viewer} now={NOW} onSent={async () => {}} />
      <CancelControl itemKey="GDN-6" viewer={viewer} now={NOW} detail={{ state: 'loading' }} onSent={async () => {}} onReload={async () => {}} />
    </ItemRepoContext></DecideContext>,
  )

  it('write on the item\'s repo offers both; the same person on another app\'s item gets the disabled buttons', () => {
    const mine = controls('example-org/garden', ROLES)
    expect(mine.container.querySelector('[data-act="retry"] [data-needs-role]')).toBeNull()
    expect(mine.container.querySelector('[data-act-open="retry"]')).toBeTruthy()
    expect(mine.container.querySelector('[data-act="cancel"][data-act-gated]')).toBeNull()
    cleanup()
    const theirs = controls('example-org/orchard', ROLES)
    expect([...theirs.container.querySelectorAll('[data-needs-role-button]')].map(b => b.textContent)).toEqual(['Retry', 'Cancel'])
    expect(theirs.container.querySelector('[data-why-text]')?.textContent).toBe('Needs write on example-org/orchard')
  })

  it('with no roles (today), the repo changes nothing', () => {
    const a = controls('example-org/orchard', PLAIN).container.innerHTML
    cleanup()
    expect(controls(null, PLAIN).container.innerHTML).toBe(a)
  })

  it('the cards give them the open item\'s repo: a blocked run of each app', () => {
    const env: CardEnv = { viewer: ROLES, now: NOW, detail: { state: 'loading' }, onSent: async () => {}, onReload: async () => {} }
    const cards = (app: string) => render(
      <AppRepoContext value={repoOf}><DecideContext value={api}>
        <ActionCards itemKey="K-7" needs={[need('blocked', 'K-7', app)]} item={null} history={null} env={env} />
      </DecideContext></AppRepoContext>,
    )
    expect(cards('garden').container.querySelector('[data-act-open="kill"]')).toBeTruthy()
    cleanup()
    const c = cards('orchard').container
    expect(c.querySelector('[data-act-open="kill"]')).toBeNull()
    expect(c.querySelector('[data-needs-role-button]')?.textContent).toBe('Stop this run')
  })

  it('a working item with no needs-you row is checked on its own app', () => {
    const env: CardEnv = { viewer: ROLES, now: NOW, detail: { state: 'loading' }, onSent: async () => {}, onReload: async () => {} }
    const item = { key: 'K-8', app: 'orchard', state: 'in_progress', run: 'running', title: 'Prune the rows' } as unknown as Item
    const { container } = render(
      <AppRepoContext value={repoOf}><DecideContext value={api}>
        <ActionCards itemKey="K-8" needs={[]} item={item} history={null} env={env} />
      </DecideContext></AppRepoContext>,
    )
    expect(container.querySelector('[data-why-text]')?.textContent).toBe('Needs write on example-org/orchard')
  })
})

describe('the ended line after the tab was closed through the end', () => {
  /** The browser stays where it is. */
  const NAV = { go: () => {}, returnTo: () => '/', reload: () => {} }
  const sessions = (answers: unknown[]): Fetch => async url => json(url === '/_console/session' ? (answers.length > 1 ? answers.shift() : answers[0]) : { decide: 'signed-out' })
  /** One page: its own fetcher, made once, answering the session reads in turn. */
  const hook = (answers: unknown[]) => { const f = sessions(answers); return renderHook(() => useDecideApi(f, NAV)) }

  it('a page that opens signed out after a sign-in here, with no Sign out, says it ended', async () => {
    const a = hook([{ decide: 'signed-in', signIn: 'web' }])
    await vi.waitFor(() => expect(a.result.current.session?.decide).toBe('signed-in'))
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBe('1')
    a.unmount()
    // The tab is closed; the sign-in ends; a new page opens.
    const b = hook([{ decide: 'signed-out', signIn: 'web' }])
    await vi.waitFor(() => expect(b.result.current.session?.decide).toBe('signed-out'))
    expect(b.result.current.ended).toBe(true)
    // Said once: the next page reads a plain signed-out.
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBeNull()
    b.unmount()
    const c = hook([{ decide: 'signed-out', signIn: 'web' }])
    await vi.waitFor(() => expect(c.result.current.session?.decide).toBe('signed-out'))
    expect(c.result.current.ended).toBe(false)
  })

  it('after a Sign out, a new page is not "ended"; a first visit is not either; an unreadable session keeps the mark', async () => {
    const first = hook([{ decide: 'signed-out' }])
    await vi.waitFor(() => expect(first.result.current.session?.decide).toBe('signed-out'))
    expect(first.result.current.ended).toBe(false)
    first.unmount()

    const a = hook([{ decide: 'signed-in' }, { decide: 'signed-out' }])
    await vi.waitFor(() => expect(a.result.current.session?.decide).toBe('signed-in'))
    await act(async () => { await a.result.current.flow!.signOut() })
    expect(a.result.current.ended).toBe(false)
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBeNull()
    a.unmount()
    const b = hook([{ decide: 'signed-out' }])
    await vi.waitFor(() => expect(b.result.current.session?.decide).toBe('signed-out'))
    expect(b.result.current.ended).toBe(false)
    b.unmount()

    // A Sign out whose session read comes back unreadable still drops the mark.
    const c = hook([{ decide: 'signed-in' }, { decide: 'off', code: 'unavailable' }])
    await vi.waitFor(() => expect(c.result.current.session?.decide).toBe('signed-in'))
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBe('1')
    await act(async () => { await c.result.current.flow!.signOut() })
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBeNull()
    c.unmount()

    localStorage.setItem(SIGNED_IN_KEY, '1')
    const off = hook([{ decide: 'off', code: 'door-closed' }])
    await vi.waitFor(() => expect(off.result.current.session?.decide).toBe('off'))
    expect(localStorage.getItem(SIGNED_IN_KEY)).toBe('1')
  })
})

const APPS: AppCard[] = [{ id: 'garden', repo: 'example-org/garden', color: 'blue' } as unknown as AppCard]

describe('a Sign out that fails is said where it was pressed', () => {
  it('the account menu stays open and says why; a Sign out that goes through says nothing', async () => {
    let error: string | null = null
    const out = vi.fn(async () => { error = 'The console server did not answer.' })
    const menu = (e: string | null) => <AccountMenu login="sample-user" what="Owner" avatar="SU" app={null} apps={APPS} controlRepo={null} today="Owner"
      onSignOut={out} signOutError={e} />
    const { container, rerender } = render(menu(error))
    await act(async () => { fireEvent.click(container.querySelector('[data-account-trigger]')!) })
    expect(document.querySelector('[data-account-sign-out-error]')).toBeNull()
    await act(async () => { fireEvent.click(document.querySelector('[data-account-sign-out]')!) })
    rerender(menu(error))
    expect(out).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-account-menu]')).toBeTruthy()
    const alert = document.querySelector('[data-account-sign-out-error]')!
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.textContent).toBe('Sign out did not go through: The console server did not answer.')
  })

  it('an error from before this menu was used is not shown', async () => {
    const { container } = render(<AccountMenu login="sample-user" what="Owner" avatar="SU" app={null} apps={APPS} controlRepo={null} today="Owner"
      onSignOut={() => {}} signOutError="an older failure" />)
    await act(async () => { fireEvent.click(container.querySelector('[data-account-trigger]')!) })
    expect(document.querySelector('[data-account-sign-out-error]')).toBeNull()
  })

  it('the no-access page says it too', async () => {
    const out = vi.fn()
    const { container, rerender } = render(<NoAccess app="garden" login="sample-user" repo="example-org/garden" onSignOut={out} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-no-access-sign-out]')!) })
    rerender(<NoAccess app="garden" login="sample-user" repo="example-org/garden" onSignOut={out} signOutError="Could not sign out." />)
    expect(container.querySelector('[data-no-access-sign-out-error]')?.textContent).toBe('Sign out did not go through: Could not sign out.')
  })
})

describe('a revoked grant, seen from a page other than the Inbox', () => {
  const OWNER: WhoamiView = { login: 'sample-user', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }
  const d = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)

  it('whoami says signed out: the session is read again, so the page stops showing Signed in', async () => {
    const reload = vi.fn(async () => {})
    const decide: DecideApi = {
      session: { decide: 'signed-in', decisions: 'on', expiresAt: '2027-06-19T10:00:00Z' },
      fetcher: async url => json(url === '/_console/whoami' ? { viewer: 'signed-out' } : {}), load() {}, reload,
      flow: { code: null, error: null, busy: false, start: async () => {}, signOut: async () => {} },
    }
    render(<DecideContext value={decide}><Console view="dashboard" d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
  })

  it('whoami still signed in: nothing is read again', async () => {
    const reload = vi.fn(async () => {})
    const decide: DecideApi = {
      session: { decide: 'signed-in', decisions: 'on' },
      fetcher: async url => json(url === '/_console/whoami' ? { viewer: 'signed-in', whoami: OWNER } : {}), load() {}, reload,
      flow: { code: null, error: null, busy: false, start: async () => {}, signOut: async () => {} },
    }
    const { container } = render(<DecideContext value={decide}><Console view="dashboard" d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    await vi.waitFor(() => expect(container.querySelector('[data-account-trigger="side"] b')?.textContent).toBe('sample-user'))
    expect(reload).not.toHaveBeenCalled()
  })
})

