// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App, { Console } from '../App.tsx'
import { CONFIG, NEEDS, NOW, STATUS } from '../apps/fixtures.ts'
import { SYNC_REFUSED, toApps } from '../apps/model.ts'
import { NO_DATA, toConsoleData } from '../live.ts'
import { AppCard } from './apps/AppCard.tsx'
import { AppsHome } from './AppsHome.tsx'

const d = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)
const apps = toApps(d, NOW)
const one = (id: string) => apps.find(a => a.id === id)!

/** matchMedia that answers `reduce` for prefers-reduced-motion. */
const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
  matches: reduce && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {},
}))

let animate: ReturnType<typeof vi.fn>
beforeEach(() => {
  animate = vi.fn()
  Element.prototype.animate = animate as unknown as Element['animate']
})
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); location.hash = ''
  delete (Element.prototype as { animate?: unknown }).animate
})

describe('app card', () => {
  it('shows the name, repo and state, four counts, the live step, and the linked apps', () => {
    const { container } = render(<AppCard app={one('billing-api')} now={NOW} />)
    const card = container.querySelector<HTMLAnchorElement>('a.acard')!
    expect(card.getAttribute('href')).toBe('#app/billing-api/inbox')
    expect(card.querySelector('.ht b')?.textContent).toBe('billing-api')
    expect(card.querySelector('.ht span')?.textContent).toBe('billing-api')
    expect(card.querySelector('[data-pill]')?.textContent).toBe('Running')
    expect([...card.querySelectorAll('[data-count]')].map(c => [c.getAttribute('data-count'), c.querySelector('b')?.textContent, c.className]))
      .toEqual([['for you', '1', 'nb'], ['running', '1', 'pb'], ['done 7d', '1', 'db'], ['failed', '0', 'z']])
    expect(card.querySelector('.spin')).toBeTruthy()
    expect(card.querySelector('.liveln .txt')?.textContent).toBe('Building · Invoice totals in cents')
    expect(card.querySelector('[data-step]')?.textContent).toBe('3/6')
    expect(card.querySelector('[data-step]')?.getAttribute('title')).toBe('step 3 of 6')
    expect(card.querySelector<HTMLElement>('.bar i')?.style.width).toBe('33%')
    expect([...card.querySelectorAll('[data-related]')].map(c => c.textContent)).toEqual(['web-shop'])
    expect(card.querySelector('.up')?.textContent).toBe('2 min ago')
    expect(card.style.getPropertyValue('--c2')).toBe('#0d9488')
  })

  it('a failed run shows its reason; an app with no links says Independent; unknown counts show a dash', () => {
    const shop = render(<AppCard app={one('web-shop')} now={NOW} />).container
    expect(shop.querySelector('[data-pill]')?.textContent).toBe('Failed run')
    expect(shop.querySelector('.liveln .txt')?.textContent).toBe('CI still red after 2 fix rounds')
    expect(shop.querySelector('.spin')).toBeNull()
    cleanup()
    const unknown = { ...one('docs-site'), counts: { forYou: null, running: 0, done7d: null, failed: null } }
    const docs = render(<AppCard app={unknown} now={NOW} />).container
    expect(docs.querySelector('[data-independent]')?.textContent).toBe('Independent')
    expect([...docs.querySelectorAll('[data-count] b')].map(b => b.textContent)).toEqual(['—', '0', '—', '—'])
    cleanup()
    const floor = render(<AppCard app={{ ...one('billing-api'), doneFloor: true }} now={NOW} />).container
    expect(floor.querySelector('[data-count="done 7d"] b')?.textContent).toBe('1+')
  })
})

describe('the All apps page', () => {
  const page = (props: Partial<Parameters<typeof AppsHome>[0]> = {}) =>
    render(<AppsHome d={d} loaded link="live" now={NOW} {...props} />).container

  it('lists every app and the add tile; hovering one dims the apps it is not linked to', () => {
    motion(false)
    const c = page()
    expect(c.querySelector('h1')?.textContent).toBe('All apps')
    expect(c.querySelector('.lede')?.textContent).toBe('3 apps on this factory. Open one to work in it.')
    expect([...c.querySelectorAll('a.acard')].map(a => a.getAttribute('data-app'))).toEqual(['billing-api', 'web-shop', 'docs-site'])
    expect(c.querySelector('[data-add-app]')?.textContent).toContain('Add an app')
    fireEvent.mouseEnter(c.querySelector('[data-app="billing-api"]')!)
    expect([...c.querySelectorAll('a.acard[data-dim]')].map(a => a.getAttribute('data-app'))).toEqual(['docs-site'])
    fireEvent.mouseLeave(c.querySelector('[data-app="billing-api"]')!)
    expect(c.querySelectorAll('a.acard[data-dim]')).toHaveLength(0)
  })

  it('Graph moves each card with the Web Animations API and draws the hub, spokes and shared context', () => {
    motion(false)
    const c = page()
    fireEvent.click(c.querySelector('[data-view="graph"]')!)
    expect(c.querySelector('.board')?.getAttribute('data-view')).toBe('graph')
    expect(c.querySelector('[data-view="graph"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(animate).toHaveBeenCalledTimes(0) // jsdom lays nothing out: a card with no size is not animated
    expect(c.querySelector('[data-hub]')?.textContent).toContain('This factory')
    expect(c.querySelector('[data-hub] [data-asf-logo]')).toBeTruthy()
    expect(c.querySelectorAll('.rel .spoke')).toHaveLength(3)
    expect([...c.querySelectorAll('[data-edge]')].map(e => e.getAttribute('data-edge'))).toEqual(['billing-api web-shop'])
    expect(c.querySelector('.legend')?.textContent).toBe('shares contextruns on this factory')
    expect(c.querySelector('[data-add-app]')).toBeNull()
    fireEvent.click(c.querySelector('[data-view="grid"]')!)
    expect(c.querySelector('.board')?.getAttribute('data-view')).toBe('grid')
  })

  it('with sizes, Grid to Graph plays each card from where it was (FLIP)', () => {
    motion(false)
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 250, height: 240, right: 260, bottom: 250, x: 10, y: 10, toJSON() {} })
    const c = page()
    fireEvent.click(c.querySelector('[data-view="graph"]')!)
    expect(animate).toHaveBeenCalledTimes(3)
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' })
    rect.mockRestore()
  })

  it('with reduced motion, switching is instant: nothing is animated', () => {
    motion(true)
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 250, height: 240, right: 260, bottom: 250, x: 10, y: 10, toJSON() {} })
    const c = page()
    expect(c.querySelector('.board')?.getAttribute('data-motion')).toBe('reduce')
    fireEvent.click(c.querySelector('[data-view="graph"]')!)
    expect(c.querySelector('.board')?.getAttribute('data-view')).toBe('graph')
    fireEvent.click(c.querySelector('[data-view="grid"]')!)
    expect(animate).not.toHaveBeenCalled()
    rect.mockRestore()
  })

  it('before the first read: a loading skeleton, never sample data; offline says so', () => {
    const c = render(<AppsHome d={NO_DATA} loaded={false} link="connecting" now={NOW} />).container
    expect(c.querySelector('[data-apps-loading]')?.getAttribute('aria-busy')).toBe('true')
    expect(c.querySelectorAll('a.acard')).toHaveLength(0)
    cleanup()
    const off = render(<AppsHome d={NO_DATA} loaded={false} link="offline" now={NOW} />).container
    expect(off.querySelector('[data-not-loaded="offline"]')?.textContent).toBe("Nothing to show: the factory can't be reached.")
  })

  it('a card opens its app: #app/<name>/inbox shows its requests only, with the way back', () => {
    const c = render(<Console view="apps" scope={{ app: 'billing-api', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />).container
    expect(c.querySelector('.crumbs a')?.getAttribute('href')).toBe('#apps')
    expect(c.querySelector('.crumbs b')?.textContent).toBe('billing-api')
    expect(c.querySelector('h1')?.textContent).toBe('billing-api · Inbox')
    const rows = [...c.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(k => k!.startsWith('BILL-'))).toBe(true)
    expect(c.querySelector('input[type="search"]')?.getAttribute('placeholder')).toBe('Search billing-api…')
    cleanup()
    const none = render(<Console view="apps" scope={{ app: 'nope', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />).container
    expect(none.querySelector('[data-no-app="nope"]')).toBeTruthy()
  })

  it('the header Sync posts to the console server and says what happened; a refusing factory gives the command instead', async () => {
    const calls: string[] = []
    let answer: Response = new Response(JSON.stringify({ synced: false, refused: true, status: 403 }), { status: 200 })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { calls.push(`${init?.method} ${url} ${init?.body}`); return answer })
    const c = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />).container
    // One Sync, in the header: the page has none of its own.
    expect(c.querySelectorAll('[data-sync="page"]')).toHaveLength(1)
    expect(c.querySelector('header.strip [data-sync="page"]')).toBeTruthy()
    await act(async () => { fireEvent.click(c.querySelector('[data-sync="page"]')!) })
    expect(calls).toEqual(['POST /_console/sync {}'])
    expect(c.querySelector('[data-toast]')?.textContent).toBe(SYNC_REFUSED)
    answer = new Response(JSON.stringify({ synced: true, appliedCommit: 'e89d48f37caa080845a0efb82595c6c17c0f242f', apps: 3 }), { status: 200 })
    await act(async () => { fireEvent.click(c.querySelector('[data-sync="page"]')!) })
    expect(c.querySelector('[data-toast]')?.textContent).toBe('Synced · applied .factory @ e89d48f · 3 apps')
  })
})

describe('the add-an-app dialog', () => {
  const live = () => vi.stubGlobal('fetch', async (url: string) => {
    const body = url === '/v1/status' ? STATUS : url === '/v1/needs-you' ? NEEDS : url === '/v1/config' ? CONFIG : url === '/_console.json' ? { apiPort: 7461 } : {}
    return new Response(JSON.stringify(body), { status: 200 })
  })

  it('opens at #apps/add, copies exactly the text it shows, and Escape closes it back to #apps', async () => {
    live()
    const writes: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t) } } })
    location.hash = '#apps/add'
    render(<App />)
    const dialog = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-add-dialog]')
      expect(el).toBeTruthy()
      return el!
    })
    const q = within(dialog)
    expect(q.getByRole('heading', { name: 'Add an app to this factory' })).toBeTruthy()
    // Step 1, prompt tab: what is shown is what is copied.
    const prompt = dialog.querySelector('[data-code="prompt"] pre')!.textContent!
    expect(prompt).toContain('Add the GitHub repo acme/billing-api to my software factory as a new app.')
    await act(async () => { fireEvent.click(dialog.querySelector('[data-code="prompt"] .cp')!) })
    expect(writes).toEqual([prompt])
    // The CLI tab.
    fireEvent.mouseDown(q.getByRole('tab', { name: 'CLI' }))
    const cli = dialog.querySelector('[data-code="CLI command"] pre')!.textContent!
    expect(cli).toBe('factory onboard https://github.com/acme/billing-api --name billing-api --color green --related web-shop')
    await act(async () => { fireEvent.click(dialog.querySelector('[data-code="CLI command"] .cp')!) })
    expect(writes.at(-1)).toBe(cli)
    expect(dialog.querySelector('[data-code="YAML"] pre')?.textContent).toContain('display: { color: green }')
    expect(dialog.querySelector('[data-code="refresh command"] pre')?.textContent).toBe('factory config --refresh')

    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
    expect(document.querySelector('[data-add-dialog]')).toBeNull()
    expect(location.hash).toBe('#apps')
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it('the Add an app tile opens it, and the Close button closes it', async () => {
    live()
    location.hash = '#apps'
    const { container } = render(<App />)
    const tile = await vi.waitFor(() => {
      const el = container.querySelector<HTMLButtonElement>('[data-add-app]')
      expect(el).toBeTruthy()
      return el!
    })
    await act(async () => {
      fireEvent.click(tile)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(location.hash).toBe('#apps/add')
    const dialog = document.querySelector<HTMLElement>('[data-add-dialog]')!
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })) })
    expect(document.querySelector('[data-add-dialog]')).toBeNull()
    expect(location.hash).toBe('#apps')
  })

  it('Console renders All apps for the apps view', () => {
    const c = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />).container
    expect(c.querySelector('h1')?.textContent).toBe('All apps')
    expect(c.querySelector('nav.sb-nav a[aria-current="page"]')?.getAttribute('href')).toBe('#apps')
  })
})
