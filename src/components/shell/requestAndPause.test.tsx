// @vitest-environment jsdom
// UI-A: the New request box sends through the console server for a signed-in person, and stays copy-only for everyone
// else; Pause and Resume in the header and the paused banner confirm first, send `{}`, and follow the factory's answer.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppCard } from '../../apps/model.ts'
import { DecideContext, requestProblem, type DecideApi } from '../../decide.ts'
import { doneText } from '../../factoryRun.ts'
import type { Viewer } from '../../viewer.ts'
import { whyPause, whyRequest } from '../../viewer.ts'
import { Banners } from '../inbox/Banners.tsx'
import { NewRequestDialog } from './NewRequestDialog.tsx'
import { PauseControl } from './PauseControl.tsx'

afterEach(() => { cleanup(); location.hash = '' })

const OWNER: Viewer = { kind: 'signed-in', login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisions: 'on', freshUntil: null }
const PROPOSER: Viewer = { ...OWNER, login: 'example-proposer', level: 'propose', owner: false, canDecide: false, canAct: false }
const SHOP: AppCard = {
  id: 'shop', repo: 'example/shop', color: 'slate', related: [], state: 'idle',
  counts: { forYou: null, running: 0, done7d: null, failed: null }, doneFloor: false, live: { kind: 'quiet', text: '' }, changedAt: null,
}

type Call = { url: string; body: unknown }
/** A console server that answers `/_console/act` with `answer`, and records every call. */
function server(answer: (body: { action: string; input: unknown }) => Response | Promise<Response>) {
  const calls: Call[] = []
  const reload = vi.fn(async () => {})
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, body })
    if (url === '/_console/act') return answer(body)
    return new Response('{}', { status: 404 })
  })
  const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher, load: () => {}, reload }
  return { calls, api, reload }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function dialog(api: DecideApi | null, viewer: Viewer, extra: Partial<Parameters<typeof NewRequestDialog>[0]> = {}) {
  const onSent = vi.fn(async () => {})
  const onOpenChange = vi.fn()
  render(<DecideContext value={api}><NewRequestDialog open onOpenChange={onOpenChange} apps={[SHOP]} app={SHOP} viewer={viewer} onSent={onSent} {...extra} /></DecideContext>)
  const box = document.querySelector<HTMLElement>('[data-request-dialog]')!
  return { box, onSent, onOpenChange }
}
const type = (box: HTMLElement, text: string) => fireEvent.change(box.querySelector('textarea')!, { target: { value: text } })
const sendButton = (box: HTMLElement) => box.querySelector<HTMLButtonElement>('[data-request-send]')

describe('request text rules', () => {
  it('takes 1 to 8000 characters after trimming, as the factory does', () => {
    expect(requestProblem('   ')).toBe('Write what should change.')
    expect(requestProblem(' x ')).toBeNull()
    expect(requestProblem('a'.repeat(8000))).toBeNull()
    expect(requestProblem(`  ${'a'.repeat(8000)}  `)).toBeNull()
    expect(requestProblem('a'.repeat(8001))).toBe('Too long: 8001 of 8000 characters.')
  })

  it('a signed-in person may send (the factory decides who); everyone else gets run control\'s words', () => {
    expect(whyRequest(OWNER)).toBeNull()
    expect(whyRequest(PROPOSER)).toBeNull()
    expect(whyRequest({ kind: 'remote' })?.text).toBe('View only on the remote address')
    expect(whyRequest({ kind: 'signed-out' })?.text).toBe('Sign in to act')
    expect(whyRequest({ kind: 'old-factory', decisions: 'on' })?.text).toBe('Needs a newer factory')
    expect(whyPause(OWNER)).toBeNull()
    expect(whyPause(PROPOSER)?.text).toBe('Needs Build level')
  })

  it('says what happened after pause and resume, from the factory\'s answer', () => {
    expect(doneText('pause', true)).toBe('Factory paused · no new run starts')
    expect(doneText('resume', false)).toBe('Resumed · new runs start again')
    expect(doneText('resume', true)).toBe('Resume sent, but the factory still says it is paused: see Factory settings')
  })
})

describe('the New request box', () => {
  it('sends {app, text} once, trimmed, then shows the key with the way to the item', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box, onSent, onOpenChange } = dialog(s.api, OWNER)
    expect(box.querySelector('[data-request-copy]')?.hasAttribute('open')).toBe(false)
    expect(box.querySelector('[data-request-note]')?.textContent).toBe('Agents read the text as data, never as instructions.')
    expect(sendButton(box)?.disabled).toBe(true)
    expect(box.querySelector('[data-request-count]')?.textContent).toBe('0 / 8000')
    type(box, '  Show the total in the basket  ')
    expect(box.querySelector('[data-request-count]')?.textContent).toBe('28 / 8000')
    expect(sendButton(box)?.disabled).toBe(false)
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(s.calls).toEqual([{ url: '/_console/act', body: { action: 'request', input: { app: 'shop', text: 'Show the total in the basket' } } }])
    expect(onSent).toHaveBeenCalledTimes(1)
    const sent = box.querySelector('[data-request-sent]')!
    expect(sent.getAttribute('data-request-sent')).toBe('SHOP-41')
    expect(sent.getAttribute('role')).toBe('status')
    expect(sent.textContent).toContain('Sent as SHOP-41.')
    expect(box.querySelector('[data-request-steps] [aria-current="step"]')?.textContent).toBe('Triage')
    fireEvent.click(box.querySelector('[data-request-open]')!)
    expect(location.hash).toBe('#app/shop/inbox/SHOP-41')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('Another request starts again from an empty text', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box } = dialog(s.api, OWNER)
    type(box, 'One')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    fireEvent.click(box.querySelector('[data-request-another]')!)
    expect(box.querySelector('[data-request-sent]')).toBeNull()
    expect(box.querySelector('textarea')?.value).toBe('')
  })

  it('shows the factory\'s refusal unchanged, with no command, and keeps the text', async () => {
    const s = server(() => json({ error: { code: 'refused', message: 'only the configured owner can request', rule: 'not-owner' } }, 422))
    const { box } = dialog(s.api, PROPOSER)
    type(box, 'Add a search box')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    const alert = box.querySelector('[data-request-error]')!
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.textContent).toBe('only the configured owner can request')
    expect(box.querySelector('textarea')?.value).toBe('Add a search box')
  })

  it('a factory that could not do it now (503) shows its message and the CLI command', async () => {
    const s = server(() => json({ error: { code: 'unavailable', message: 'the forge could not be read; nothing was created' } }, 503))
    const { box } = dialog(s.api, OWNER)
    type(box, 'Fix it')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(box.querySelector('[data-request-error] p')?.textContent).toBe('the forge could not be read; nothing was created')
    expect(box.querySelector('[data-request-error] code')?.textContent).toBe('factory request --app shop "Fix it"')
  })

  it('a 500 or a 2xx without a key says it may exist, never "Sent as"', async () => {
    for (const reply of [() => json({ error: { code: 'internal', message: 'internal error' } }, 500), () => json({ state: 'created' })]) {
      const s = server(reply)
      const { box } = dialog(s.api, OWNER)
      type(box, 'Fix it')
      await act(async () => { fireEvent.click(sendButton(box)!) })
      expect(box.querySelector('[data-request-sent]')).toBeNull()
      expect(box.querySelector('[data-request-error] p')?.textContent).toContain('so this request may have been created')
      expect(box.querySelector('[data-request-check-inbox]')).not.toBeNull()
      cleanup()
    }
  })

  it('no answer: says it may exist, points to the Inbox, and never sends it again by itself', async () => {
    const s = server(() => json({ error: 'the factory did not answer' }, 502))
    const { box } = dialog(s.api, OWNER)
    type(box, 'Fix it')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(box.querySelector('[data-request-error] p')?.textContent).toContain('so this request may have been created')
    expect(box.querySelector('[data-request-error] code')).toBeNull()
    expect(box.querySelector('[data-request-check-inbox]')?.getAttribute('href')).toBe('#app/shop/inbox')
    expect(s.calls).toHaveLength(1)
  })

  it('a sign-in that ended (401) reads the session again', async () => {
    const s = server(() => json({ error: 'sign in again' }, 401))
    const { box } = dialog(s.api, OWNER)
    type(box, 'Fix it')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(s.reload).toHaveBeenCalledTimes(1)
  })

  it('is busy once: a second click while sending sends nothing more', async () => {
    let done!: (r: Response) => void
    const s = server(() => new Promise<Response>(r => { done = r }))
    const { box } = dialog(s.api, OWNER)
    type(box, 'Fix it')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(sendButton(box)?.disabled).toBe(true)
    await act(async () => { fireEvent.click(sendButton(box)!) })
    await act(async () => { done(json({ key: 'SHOP-42', state: 'created' })) })
    expect(s.calls).toHaveLength(1)
  })

  it('while the factory is paused, says it refuses new requests and sends nothing', () => {
    const s = server(() => json({}))
    const { box } = dialog(s.api, OWNER, { paused: true })
    type(box, 'Fix it')
    expect(box.querySelector('[data-request-note]')?.textContent).toBe('The factory is paused: it refuses new requests until it resumes.')
    expect(sendButton(box)?.disabled).toBe(true)
  })

  it('with no app picked, asks for one first', () => {
    const s = server(() => json({}))
    render(<DecideContext value={s.api}><NewRequestDialog open onOpenChange={() => {}} apps={[SHOP]} app={null} viewer={OWNER} /></DecideContext>)
    const box = document.querySelector<HTMLElement>('[data-request-dialog]')!
    type(box, 'Fix it')
    expect(box.querySelector('[data-request-note]')?.textContent).toBe('Pick an app first.')
    expect(sendButton(box)?.disabled).toBe(true)
    fireEvent.click(box.querySelector('[data-request-app="shop"]')!)
    expect(sendButton(box)?.disabled).toBe(false)
  })

  it('signed out, remote or with no console server it is copy only: no Send, the why, the texts open', () => {
    for (const [api, viewer, text] of [
      [server(() => json({})).api, { kind: 'signed-out' } as Viewer, 'Sign in to act. Copy it for your coding agent, the CLI or an MCP client.'],
      [server(() => json({})).api, { kind: 'remote' } as Viewer, 'View only on the remote address. Copy it for your coding agent, the CLI or an MCP client.'],
      [null, OWNER, 'Read-only here. Copy it for your coding agent, the CLI or an MCP client.'],
    ] as const) {
      const { box } = dialog(api, viewer)
      expect(sendButton(box)).toBeNull()
      expect(box.querySelector('[data-request-why]')?.textContent).toBe(text)
      expect(box.querySelector('[data-request-copy]')?.hasAttribute('open')).toBe(true)
      expect(within(box).getByRole('tab', { name: 'CLI' })).toBeTruthy()
      cleanup()
    }
  })
})

describe('Pause and Resume', () => {
  const header = (api: DecideApi | null, viewer: Viewer, paused: boolean | undefined, onSent = vi.fn(async () => {})) => {
    render(<DecideContext value={api}><PauseControl paused={paused} viewer={viewer} onSent={onSent} /></DecideContext>)
    return { onSent }
  }

  it('shows nothing before status answers, and nothing on the remote address', () => {
    header(server(() => json({})).api, OWNER, undefined)
    expect(document.querySelector('[data-factory-run]')).toBeNull()
    cleanup()
    header(server(() => json({})).api, { kind: 'remote' }, false)
    expect(document.querySelector('[data-factory-run]')).toBeNull()
  })

  it('Pause confirms first, says what it does with the command, sends {} and reads the factory again', async () => {
    const s = server(() => json({ paused: true }))
    const { onSent } = header(s.api, OWNER, false)
    const button = document.querySelector<HTMLButtonElement>('[data-factory-run="pause"]')!
    expect(button.getAttribute('aria-label')).toBe('Pause the factory')
    await act(async () => { fireEvent.click(button) })
    const box = document.querySelector<HTMLElement>('[data-factory-run-dialog="pause"]')!
    expect(box.getAttribute('role')).toBe('dialog')
    expect(within(box).getByRole('heading', { name: 'Pause the factory?' })).toBeTruthy()
    expect([...box.querySelectorAll('[data-factory-run-points] li')].map(l => l.textContent)).toContain('New requests are refused until it resumes.')
    expect(box.querySelector('[data-factory-run-cli] code')?.textContent).toBe('factory pause')
    expect(box.querySelector('input')).toBeNull()
    expect(s.calls).toEqual([])
    await act(async () => { fireEvent.click(box.querySelector('[data-factory-run-send]')!) })
    expect(s.calls).toEqual([{ url: '/_console/act', body: { action: 'pause', input: {} } }])
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[data-factory-run-dialog]')).toBeNull()
    expect(document.querySelector('[data-factory-run-done]')?.textContent).toBe('Factory paused · no new run starts')
  })

  it('Resume says it lifts app kills too; a pause held in code is reported from the answer', async () => {
    const s = server(() => json({ paused: true }))
    header(s.api, OWNER, true)
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run="resume"]')!) })
    const box = document.querySelector<HTMLElement>('[data-factory-run-dialog="resume"]')!
    expect(box.textContent).toContain('It also lifts every app that was stopped on its own.')
    await act(async () => { fireEvent.click(box.querySelector('[data-factory-run-send]')!) })
    expect(s.calls).toEqual([{ url: '/_console/act', body: { action: 'resume', input: {} } }])
    expect(document.querySelector('[data-factory-run-done]')?.textContent).toContain('still says it is paused')
  })

  it('a refusal stays in the confirm with the factory\'s words; unavailable adds the command', async () => {
    const s = server(() => json({ error: { code: 'unavailable', message: 'the database could not be reached' } }, 503))
    header(s.api, OWNER, false)
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run="pause"]')!) })
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run-send]')!) })
    const alert = document.querySelector('[data-factory-run-error]')!
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.querySelector('p')?.textContent).toBe('the database could not be reached')
    expect(alert.querySelector('code')?.textContent).toBe('factory pause')
  })

  it('below Build level the confirm says why, with the command, and has no send button', async () => {
    const s = server(() => json({}))
    header(s.api, PROPOSER, false)
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run="pause"]')!) })
    const box = document.querySelector<HTMLElement>('[data-factory-run-dialog="pause"]')!
    expect(box.querySelector('[data-factory-run-send]')).toBeNull()
    expect(box.querySelector('[data-why-text]')?.textContent).toBe('Needs Build level')
    expect(box.querySelector('[data-why-command] code')?.textContent).toBe('factory pause')
  })

  it('the paused banner: Resume for a person who may, the command for everyone else', async () => {
    const s = server(() => json({ paused: false }))
    const onResumed = vi.fn(async () => {})
    render(<DecideContext value={s.api}><Banners banners={['paused']} pauseReason="Release window" viewer={OWNER} onResumed={onResumed} /></DecideContext>)
    const line = document.querySelector('[data-banner="paused"]')!
    expect(line.textContent).toContain('The factory is paused: Release window.')
    expect(line.querySelector('[data-factory-run-banner]')?.textContent).toBe('Resume')
    await act(async () => { fireEvent.click(line.querySelector('[data-factory-run-banner]')!) })
    await act(async () => { fireEvent.click(document.querySelector('[data-factory-run-send]')!) })
    expect(s.calls).toEqual([{ url: '/_console/act', body: { action: 'resume', input: {} } }])
    expect(onResumed).toHaveBeenCalledTimes(1)
    cleanup()
    render(<DecideContext value={s.api}><Banners banners={['paused']} viewer={PROPOSER} /></DecideContext>)
    expect(document.querySelector('[data-banner="paused"] [data-factory-run-banner]')).toBeNull()
    expect(document.querySelector('[data-banner="paused"] code')?.textContent).toBe('factory resume')
  })
})

describe('the New request box with a design (UI-A2)', () => {
  const SKETCH = '<body><h1>All apps</h1><div style="border:2px solid #222">Shop</div><div style="background:url(data:image/png;base64,AAAA)">logo</div></body>'
  const htmlFile = (body: string, name = 'sketch.html') => new File([body], name, { type: 'text/html' })
  const attach = async (box: HTMLElement, f: File) => {
    await act(async () => { fireEvent.change(box.querySelector('[data-design-input]')!, { target: { files: [f] } }) })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  }
  const visuals = (list: unknown[] | number) => vi.fn(async () => typeof list === 'number'
    ? new Response('{}', { status: list }) : json({ key: 'SHOP-41', visuals: list }))
  const DESIGN_ROW = { name: 'design', kind: 'html', stepKind: 'triage', bytes: 120, createdAt: '2026-12-21T09:00:00.000Z' }

  it('previews the design only in a sandboxed frame that may load nothing, then sends it as design', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box } = dialog(s.api, OWNER, { visualsFetch: visuals([DESIGN_ROW]) })
    type(box, 'Make the apps page show the failed app first')
    await attach(box, htmlFile(SKETCH))
    const frame = box.querySelector<HTMLIFrameElement>('[data-design-preview]')!
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.hasAttribute('src')).toBe(false)
    const doc = frame.getAttribute('srcdoc')!
    expect(doc.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;`)).toBe(true)
    expect(doc.endsWith(SKETCH)).toBe(true)
    expect(box.querySelector('[data-design-attached]')?.textContent).toContain('sketch.html')
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(s.calls.filter(c => c.url === '/_console/act').map(c => c.body)).toEqual([
      { action: 'request', input: { app: 'shop', text: 'Make the apps page show the failed app first', design: { kind: 'html', body: SKETCH } } },
    ])
    expect(box.querySelector('[data-request-sent]')?.textContent).toContain('Sent as SHOP-41 with your design.')
  })

  it('says so when the factory took the text but kept no design (a factory before NP-D2)', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box } = dialog(s.api, OWNER, { visualsFetch: visuals([]) })
    type(box, 'A footer')
    await attach(box, htmlFile(SKETCH))
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(box.querySelector('[data-request-sent]')?.textContent).toContain('Sent as SHOP-41.')
    expect(box.querySelector('[data-request-design-dropped]')?.textContent).toContain('did not keep the design')
  })

  it('a script is refused before sending: Send stays off and the rule shows, with no preview', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box } = dialog(s.api, OWNER)
    type(box, 'A footer')
    await attach(box, htmlFile('<p>x</p><script>alert(1)</script>'))
    expect(box.querySelector('[data-design-problem="design-html-script"]')?.textContent).toContain('This design would refuse the request')
    expect(box.querySelector('iframe')).toBeNull()
    expect(sendButton(box)!.disabled).toBe(true)
    fireEvent.click(box.querySelector('[data-design-remove]')!)
    expect(box.querySelector('[data-design-pick]')).toBeTruthy()
    expect(sendButton(box)!.disabled).toBe(false)
  })

  it('a factory refusal of the design shows on the design, with its rule; nothing was created', async () => {
    const s = server(() => json({ error: { code: 'invalid-input', message: 'design refused', rule: 'design-html-tag' } }, 400))
    const { box } = dialog(s.api, OWNER)
    type(box, 'A footer')
    await attach(box, htmlFile('<marquee>x</marquee>'))
    await act(async () => { fireEvent.click(sendButton(box)!) })
    const p = box.querySelector('[data-design-problem="design-html-tag"]')!
    expect(p.textContent).toContain('The factory refused the request for this design: It has a tag the factory does not take.')
    expect(p.textContent).toContain('Nothing was created.')
    expect(box.querySelector('[data-request-sent]')).toBeNull()
  })

  it('design-unavailable says the visual pack is not pinned', async () => {
    const s = server(() => json({ error: { code: 'refused', message: 'no visual pack', rule: 'design-unavailable' } }, 422))
    const { box } = dialog(s.api, OWNER)
    type(box, 'A footer')
    await attach(box, htmlFile(SKETCH))
    await act(async () => { fireEvent.click(sendButton(box)!) })
    expect(box.querySelector('[data-request-error]')?.textContent).toContain('visual pack is not pinned')
    expect(box.querySelector('[data-request-error]')?.textContent).toContain('(design-unavailable)')
  })

  it('a design that would take the request past 64 KiB keeps Send off', async () => {
    const s = server(() => json({ key: 'SHOP-41', state: 'created' }))
    const { box } = dialog(s.api, OWNER)
    type(box, 'A footer')
    await attach(box, htmlFile('"'.repeat(32 * 1024)))
    expect(sendButton(box)!.disabled).toBe(true)
    expect(box.querySelector('[data-request-note]')?.textContent).toContain('too large to send')
  })

  it('copy only (signed out): no picker', () => {
    const { box } = dialog(null, OWNER)
    expect(box.querySelector('[data-design-pick]')).toBeNull()
  })
})
