import { describe, expect, it } from 'vitest'

// PRD §6 and AC 13: every Beautiful UI file names its registry item and licence, and none brings in what the registry
// items do not fit here (foundation.css, iconoir or central icons, the sidebar-nav item). Read as src/contrast.test.ts does.
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as {
  readFileSync(p: URL, enc: 'utf8'): string; readdirSync(p: URL): string[]
}
const dir = new URL('./', import.meta.url)
const files = fs.readdirSync(dir).filter(f => f.endsWith('.tsx'))

describe('src/components/bui', () => {
  it('holds the B1, B2 and B3 items', () => {
    expect(files.sort()).toEqual([
      'agent-ask.tsx', 'approval-card.tsx', 'approval-expired.tsx', 'chat-composer.tsx', 'entity-chip.tsx', 'loading-state.tsx',
      'segmented-control.tsx', 'selection-actions.tsx', 'shimmer.tsx', 'task-rows.tsx', 'thinking-state.tsx',
    ])
  })

  it.each(files)('%s starts with its registry URL and the MIT licence', file => {
    const src = fs.readFileSync(new URL(file, dir), 'utf8')
    const name = file.replace(/\.tsx$/, '')
    const header = src.split('\n').slice(0, 2).join('\n')
    expect(header).toContain(`https://www.beautifului.dev/r/${name}.json`)
    expect(header).toContain('MIT')
  })

  it.each(files)('%s uses relative imports and lucide icons only, and no foundation.css', file => {
    const src = fs.readFileSync(new URL(file, dir), 'utf8')
    const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map(m => m[1])
    for (const i of imports) expect(i.startsWith('.') || ['react', 'lucide-react'].includes(i), i).toBe(true)
    for (const banned of ['@central-icons-react', 'iconoir', 'foundation.css', 'sidebar-nav', '@/']) expect(src).not.toContain(banned)
  })
})
