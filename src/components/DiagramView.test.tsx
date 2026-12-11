// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ExplainView } from '../api.ts'
import { DiagramView } from './DiagramView.tsx'

afterEach(cleanup)

const view: ExplainView = {
  key: 'GH-92', stepKind: 'spec', head: 'abc', createdAt: '2026-12-04T13:00:00Z', code: [],
  doc: {
    version: 1, title: 'Inbox data flow', summary: 'How the inbox reads the factory.',
    root: {
      id: 'root', label: 'Console', kind: 'app', explain: 'all of it',
      children: [
        { id: 'ui', label: 'Inbox', kind: 'view', explain: 'Lists items by day.' },
        { id: 'proxy', label: 'Proxy', kind: 'server', explain: 'Adds the token.' },
        { id: 'api', label: '<img src=x onerror=alert(1)>', kind: 'service', explain: 'Factory API' },
        { id: 'db', label: 'Postgres', kind: 'store', explain: 'State' },
      ],
      flow: [{ from: 'ui', to: 'proxy', label: 'POST /v1/status' }, { from: 'proxy', to: 'api' }, { from: 'api', to: 'nowhere' }],
    },
  },
}

describe('DiagramView', () => {
  it('draws one box per child and one arrow per flow between known boxes, all as text', () => {
    const { container } = render(<DiagramView explain={{ state: 'ok', view }} />)
    expect(container.textContent).toContain('Inbox data flow')
    expect(container.textContent).toContain('How the inbox reads the factory.')
    expect([...container.querySelectorAll('[data-box]')].map(b => b.getAttribute('data-box'))).toEqual(['ui', 'proxy', 'api', 'db'])
    expect(container.querySelectorAll('[data-arrow]')).toHaveLength(2)
    expect(container.textContent).toContain('POST /v1/status')
    // Text from the document never becomes markup.
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x')
  })

  it('clicking a box shows its explain text', () => {
    const { container } = render(<DiagramView explain={{ state: 'ok', view }} />)
    expect(container.querySelector('[data-diagram-explain]')).toBeNull()
    fireEvent.click(container.querySelector('[data-box="proxy"]')!)
    expect(container.querySelector('[data-diagram-explain]')?.textContent).toContain('Adds the token.')
  })

  it.each([
    ['none', { state: 'none' } as const, 'No design diagram yet'],
    ['unavailable', { state: 'unavailable' } as const, 'Design diagram unavailable'],
    ['missing root', { state: 'ok', view: { doc: { version: 1 } } as unknown as ExplainView } as const, 'Design diagram unavailable'],
    ['version 2', { state: 'ok', view: { doc: { ...view.doc, version: 2 } } as unknown as ExplainView } as const, 'Design diagram unavailable'],
    ['no doc', { state: 'ok', view: {} as unknown as ExplainView } as const, 'Design diagram unavailable'],
  ])('%s renders the empty state without throwing', (_, explain, text) => {
    const { container } = render(<DiagramView explain={explain} />)
    expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe(text)
    expect(container.querySelector('svg')).toBeNull()
  })
})
