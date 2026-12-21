// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AppRepoContext } from '../../apps/label.ts'
import { DeployLine } from './DeployLine.tsx'

afterEach(cleanup)

const SHA = '4f2a9c1'.padEnd(40, '0')
const REPO = 'example-org/example-shop'
const withRepo = (ui: React.ReactNode, repo: string | null = REPO) => <AppRepoContext value={() => repo}>{ui}</AppRepoContext>

describe('DeployLine', () => {
  it('passed: the label, the short commit, the checks and Run again on GitHub, in new tabs', () => {
    const { container } = render(withRepo(<DeployLine deploy={{ state: 'passed', sha: SHA }} app="shop" />))
    const line = container.querySelector('[data-deploy="passed"]')!
    expect(line.textContent).toContain('Deploy passed')
    expect(line.textContent).toContain('The deploy check passed on merge commit 4f2a9c1. The factory reports the check; it does not test the live site.')
    const checks = container.querySelector<HTMLAnchorElement>('[data-deploy-checks]')!
    expect(checks.href).toBe(`https://github.com/${REPO}/commit/${SHA}/checks`)
    expect(checks.target).toBe('_blank')
    expect(checks.rel).toBe('noopener noreferrer')
    expect(container.querySelector<HTMLAnchorElement>('[data-deploy-run-again]')!.href).toBe(`https://github.com/${REPO}/actions/workflows/deploy.yml`)
  })

  it('none: Set up deploy opens the setup dialog for the app\'s repo', async () => {
    const { container } = render(withRepo(<DeployLine deploy={{ state: 'none', sha: SHA }} app="shop" />))
    expect(container.textContent).toContain('No deploy set up')
    expect(container.querySelector('[data-deploy-checks]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Set up deploy' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(REPO)
    expect(dialog.querySelector('input')).toBeNull()
  })

  it('unknown: says the console cannot tell, with no Run again', () => {
    const { container } = render(withRepo(<DeployLine deploy={{ state: 'unknown', sha: SHA }} app="shop" />))
    expect(container.textContent).toContain('Deploy state unknown')
    expect(container.textContent).toContain('It is never shown as passed.')
    expect(container.querySelector('[data-deploy-run-again]')).toBeNull()
  })

  it('without the app\'s repo: the state, and no links', () => {
    const { container } = render(withRepo(<DeployLine deploy={{ state: 'failed', sha: SHA }} app="shop" />, null))
    expect(container.textContent).toContain('Deploy failed or cancelled')
    expect(container.querySelector('a')).toBeNull()
  })

  it.each([[undefined], [null], [{ state: 'live', sha: SHA }], [{ state: 'passed', sha: 'short' }]])('shows nothing for %j', deploy => {
    const { container } = render(withRepo(<DeployLine deploy={deploy} app="shop" />))
    expect(container.innerHTML).toBe('')
  })

  it('the six states each render', async () => {
    for (const state of ['passed', 'failed', 'pending', 'skipped', 'none', 'unknown']) {
      const { container, unmount } = render(withRepo(<DeployLine deploy={{ state, sha: SHA }} app="shop" />))
      await waitFor(() => expect(container.querySelector(`[data-deploy="${state}"]`)).toBeTruthy())
      unmount()
    }
  })
})
