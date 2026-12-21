// @vitest-environment jsdom
// The app card's "…" menu and the "Set up deploy" dialog (UI-C): every control is a link to GitHub, and nothing
// asks for or holds a secret.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONFIG, NEEDS, NOW, STATUS } from '../../apps/fixtures.ts'
import { toApps } from '../../apps/model.ts'
import { CLOUDFLARE_WORKERS_YML, DEPLOY_HOOK_YML } from '../../deploy/templates.ts'
import { toConsoleData } from '../../live.ts'
import { AppsBoard } from './AppsBoard.tsx'
import { DeploySetup } from './DeploySetup.tsx'

const apps = toApps(toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW), NOW)

beforeEach(() => vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

const board = (list = apps) => render(<AppsBoard apps={list} now={NOW} onAdd={() => {}} />).container

describe('the app card menu', () => {
  it('sits beside each card link, never inside it, and only in the grid', () => {
    const c = board()
    const more = c.querySelector<HTMLButtonElement>('[data-app-menu="billing-api"]')!
    expect(more.closest('a')).toBeNull()
    expect(more.getAttribute('aria-label')).toBe('More for billing-api')
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    expect(c.querySelectorAll('a.acard [data-app-menu]')).toHaveLength(0)
    fireEvent.click(c.querySelector('[data-view="graph"]')!)
    expect(c.querySelector('[data-app-menu]')).toBeNull()
  })

  it('opens a menu with Set up deploy and App settings; the first item takes focus; arrows move', async () => {
    const c = board()
    await act(async () => { fireEvent.click(c.querySelector('[data-app-menu="billing-api"]')!) })
    const menu = screen.getByRole('menu', { name: 'billing-api menu' })
    const items = within(menu).getAllByRole('menuitem')
    expect(items.map(i => i.textContent)).toEqual(['Set up deploy', 'App settings'])
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(menu, { key: 'End' })
    expect(document.activeElement).toBe(items[1])
    expect(items[1].getAttribute('href')).toBe('#app/billing-api/settings')
  })

  it('has no Set up deploy when the config names no repo', async () => {
    const c = board(apps.map(a => ({ ...a, repo: null })))
    await act(async () => { fireEvent.click(c.querySelector('[data-app-menu="billing-api"]')!) })
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['App settings'])
  })

  it('Set up deploy opens the dialog for that app', async () => {
    const c = board()
    await act(async () => { fireEvent.click(c.querySelector('[data-app-menu="web-shop"]')!) })
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'Set up deploy' })) })
    const dialog = screen.getByRole('dialog', { name: 'Set up deploy · web-shop' })
    expect(dialog.textContent).toContain('acme/web-shop')
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Done' })) })
    expect(screen.queryByRole('dialog')).toBeNull()
    // Focus goes back to the card's "…" button.
    await waitFor(() => expect(document.activeElement).toBe(c.querySelector('[data-app-menu="web-shop"]')))
  })
})

describe('the Set up deploy dialog', () => {
  const open = (repo: string | null = 'example/shop') => render(<DeploySetup app="shop" name="Shop" repo={repo} open onOpenChange={() => {}} />)
  const link = (name: string) => document.querySelector<HTMLAnchorElement>(`[data-deploy-link="${name}"]`)!

  it('links to the environments page, the filled editor, the runs and the guide; each opens GitHub in a new tab', () => {
    open()
    expect(link('environments').href).toBe('https://github.com/example/shop/settings/environments')
    const editor = new URL(link('workflow').href)
    expect(editor.origin + editor.pathname).toBe('https://github.com/example/shop/new/main')
    expect(editor.searchParams.get('filename')).toBe('.github/workflows/deploy.yml')
    expect(editor.searchParams.get('value')).toBe(CLOUDFLARE_WORKERS_YML)
    expect(link('runs').href).toBe('https://github.com/example/shop/actions/workflows/deploy.yml')
    expect(link('docs').href).toMatch(/\/docs\/getting-started\/09-deploy\.md$/)
    for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-deploy-setup] a')) {
      expect(new URL(a.href).origin).toBe('https://github.com')
      expect(a.target).toBe('_blank')
      expect(a.rel).toBe('noopener noreferrer')
    }
  })

  it('names the secret for the chosen host and never asks for its value', () => {
    open()
    expect(document.querySelector('[data-deploy-secret]')?.textContent).toContain('CLOUDFLARE_API_TOKEN')
    expect(document.querySelectorAll('[data-deploy-setup] input, [data-deploy-setup] textarea')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Deploy hook' }))
    expect(screen.getByRole('button', { name: 'Deploy hook' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-deploy-secret]')?.textContent).toContain('DEPLOY_HOOK_URL')
    expect(new URL(link('workflow').href).searchParams.get('value')).toBe(DEPLOY_HOOK_YML)
  })

  it('Show the file shows the template to copy', () => {
    open()
    const show = screen.getByRole('button', { name: 'Show the file' })
    expect(show.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(show)
    expect(show.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-code="workflow file"] pre')?.textContent).toBe(CLOUDFLARE_WORKERS_YML)
  })

  it('without a usable repo, links nothing but the guide', () => {
    open('not a repo')
    expect(document.querySelector('[data-deploy-no-repo]')).toBeTruthy()
    expect([...document.querySelectorAll('[data-deploy-setup] a')].map(a => a.getAttribute('data-deploy-link'))).toEqual([null, 'docs'])
  })
})
