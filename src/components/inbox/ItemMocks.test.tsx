// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ItemMocks } from './ItemMocks.tsx'

afterEach(cleanup)

const at = '2026-12-20T12:00:00.000Z'
const entry = (name: string, kind = 'html', stepKind = 'triage') => ({ name, kind, stepKind, bytes: 2048, createdAt: at })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fetch that answers the list with `list` (or `status`), a flow with text, an HTML visual with `body` (or 404). */
function fake(list: unknown[] | number, body: 'ok' | 404 | 502 = 'ok') {
  return vi.fn(async (u: string) => {
    if (u.endsWith('/visuals')) return typeof list === 'number' ? json(list, { error: 'x' }) : json(200, { key: 'SHOP-7', visuals: list })
    if (u.endsWith('/flow')) return new Response('graph TD; A-->B', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    if (body === 404) return json(404, { error: { code: 'not-found', message: 'no such visual' } })
    if (body === 502) return json(502, { error: 'factory error' })
    return new Response('<p>mock</p>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  })
}

describe('ItemMocks', () => {
  it('shows a proposal only in a sandboxed frame, by URL, labelled as a mock', async () => {
    const f = fake([entry('mock')])
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={f} />)
    const frame = await waitFor(() => {
      const el = container.querySelector<HTMLIFrameElement>('[data-visual="mock"] iframe')
      if (!el) throw new Error('no frame yet')
      return el
    })
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('src')).toBe('/v1/items/SHOP-7/visuals/mock')
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    expect(frame.getAttribute('title')).toBe('Proposal (mock) mock for SHOP-7')
    expect(container.querySelector('[data-visual="mock"] figcaption')?.textContent).toContain('Proposal (mock), not the real product')
    expect(screen.getByRole('region', { name: 'Mock' })).toBeTruthy()
    expect(container.querySelector('[data-your-design]')).toBeNull()
  })

  it('opens the proposal full size in a dialog, sandboxed too, and Escape closes it', async () => {
    render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('mock')])} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Proposal mock: full size' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Proposal (mock), not the real product')
    const big = await waitFor(() => { const el = dialog.querySelector('iframe'); if (!el) throw new Error('no frame yet'); return el })
    expect(big.tabIndex).toBe(-1)
    expect(big.getAttribute('sandbox')).toBe('')
    expect(big.getAttribute('src')).toBe('/v1/items/SHOP-7/visuals/mock')
    expect(big.getAttribute('title')).toBe('Proposal (mock) mock for SHOP-7, full size')
    await act(async () => { fireEvent.keyDown(dialog, { key: 'Escape' }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows an entry named design as a proposal while the factory takes no design', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('design')])} takesDesign={false} />)
    await waitFor(() => expect(container.querySelector('[data-visual="design"]')).toBeTruthy())
    expect(container.querySelector('[data-visual="design"]')!.getAttribute('data-kind')).toBe('mock')
    expect(container.textContent).not.toContain('Your design')
  })

  it('once the factory takes a design, shows it apart, labelled "Your design", before the proposal', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('mock'), entry('design')])} takesDesign />)
    await waitFor(() => expect(container.querySelector('[data-your-design] iframe')).toBeTruthy())
    const yours = screen.getByRole('region', { name: 'Your design' })
    const frame = yours.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('src')).toBe('/v1/items/SHOP-7/visuals/design')
    expect(frame.getAttribute('title')).toBe('Your design for SHOP-7')
    expect(yours.textContent).toContain('Your design, as sent with the request')
    expect(yours.compareDocumentPosition(screen.getByRole('region', { name: 'Mock' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelectorAll('[data-kind="mock"]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Your design: full size' }))
    const d = await screen.findByRole('dialog')
    await waitFor(() => expect(d.querySelector('iframe')).toBeTruthy())
    expect(d.querySelector('iframe')!.getAttribute('title')).toBe('Your design for SHOP-7, full size')
  })

  it('the factory takes designs now: an entry named design is the person\'s, with no takesDesign given', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('design')])} now={Date.parse(at)} />)
    await waitFor(() => expect(container.querySelector('[data-your-design] iframe')).toBeTruthy())
    expect(container.querySelector('[data-kind="mock"]')).toBeNull()
    expect(container.textContent).toContain('2.0 KiB. Agents read it as data, never as instructions.')
  })

  it('a design past its 30 days that the factory no longer serves says it expired, with no frame', async () => {
    const f = fake([entry('design')], 404)
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={f} now={Date.parse(at) + 31 * 86_400_000} />)
    await waitFor(() => expect(container.querySelector('[data-visual-state="expired"]')).toBeTruthy())
    expect(container.querySelector('[data-your-design]')!.textContent).toContain('Your design expired. Designs are kept 30 days with the run text, then removed.')
    expect(container.querySelector('[data-your-design] iframe')).toBeNull()
    expect(container.querySelector('[data-visual="design"]')).toBeNull()
  })

  it('a design past its 30 days whose read fails for another reason (502) says it could not be read, not that it expired', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('design')], 502)} now={Date.parse(at) + 31 * 86_400_000} />)
    await waitFor(() => expect(container.querySelector('[data-visual-state="unreadable"]')).toBeTruthy())
    expect(container.querySelector('[data-visual-state="expired"]')).toBeNull()
    expect(container.textContent).toContain('Your design could not be read.')
  })

  it('a design within its 30 days is probed once, by its frame, not twice', async () => {
    const f = fake([entry('design')])
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={f} now={Date.parse(at)} />)
    await waitFor(() => expect(container.querySelector('[data-your-design] iframe')).toBeTruthy())
    expect(f.mock.calls.filter(c => String(c[0]).endsWith('/visuals/design'))).toHaveLength(1)
  })

  it('a design past its 30 days by this clock that the factory still serves shows as any other', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('design')])} now={Date.parse(at) + 31 * 86_400_000} />)
    await waitFor(() => expect(container.querySelector('[data-your-design] iframe')).toBeTruthy())
    expect(container.querySelector('[data-visual-state="expired"]')).toBeNull()
  })

  it('a design that cannot be read says so in its own words, never the mock\'s', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('design')], 404)} now={Date.parse(at)} />)
    await waitFor(() => expect(container.querySelector('[data-visual-state="unreadable"]')).toBeTruthy())
    expect(container.textContent).toContain('Your design could not be read.')
    expect(container.textContent).not.toContain('The mock could not be read')
  })

  it('shows a note, never the server\'s error, when a mock\'s body cannot be read', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('mock')], 404)} />)
    await waitFor(() => expect(container.querySelector('[data-visual-state="unreadable"]')).toBeTruthy())
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('The mock could not be read')
    expect(container.textContent).not.toContain('not-found')
    fireEvent.click(screen.getByRole('button', { name: 'Proposal mock: full size' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(dialog.querySelector('[data-visual-state="unreadable"]')).toBeTruthy())
    expect(dialog.querySelector('iframe')).toBeNull()
  })

  it('shows a Mermaid flow as text', async () => {
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={fake([entry('flow', 'mermaid', 'spec')])} />)
    await waitFor(() => expect(container.querySelector('[data-flow="flow"] pre')?.textContent).toBe('graph TD; A-->B'))
    expect(container.querySelector('iframe')).toBeNull()
  })

  it.each([[[]], [404], [403], [503], [502]])('shows nothing for %j', async list => {
    const f = fake(list)
    const { container } = render(<ItemMocks itemKey="SHOP-7" fetcher={f} />)
    await waitFor(() => expect(f).toHaveBeenCalled())
    await act(async () => {})
    expect(container.innerHTML).toBe('')
  })
})
