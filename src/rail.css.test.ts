import { describe, expect, it } from 'vitest'

describe('rail and drawer CSS', () => {
  it('animates only transform or opacity, and turns motion off under prefers-reduced-motion', async () => {
    // Vitest serves CSS ?raw imports empty, so read the file; src/ has no Node types, hence the narrow local type.
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
    const start = css.indexOf('/* ---------- rail:')
    expect(start).toBeGreaterThan(0)
    const section = css.slice(start, css.indexOf('\n.main {', start)).replace(/\/\*[\s\S]*?\*\//g, '')
    const transitions = [...section.matchAll(/transition:\s*([^;}]+)/g)].map(m => m[1].trim()).filter(t => t !== 'none')
    expect(transitions.length).toBeGreaterThan(0)
    for (const t of transitions) for (const part of t.split(',')) expect(part.trim().split(/\s+/)[0]).toMatch(/^(transform|opacity)$/)
    for (const [, body] of section.matchAll(/@keyframes [\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
      for (const [, prop] of body.matchAll(/([\w-]+)\s*:/g)) expect(prop).toMatch(/^(transform|opacity)$/)
    }
    expect(section).not.toMatch(/transition[^;]*\b(width|all)\b/)
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(section)?.[1] ?? ''
    expect(reduced).toMatch(/\.rail, \.scrim \{ transition: none; \}/)
    expect(reduced).toMatch(/\.rail-tip \{ animation: none; \}/)
  })

  it('in the 56px collapsed rail the theme menu opens beside its trigger, inside the viewport', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
    const wide = /@media \(min-width: 1024px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(wide).toMatch(/\.shell\[data-rail="collapsed"\] \{ grid-template-columns: 56px /)
    const rule = /\.shell\[data-rail="collapsed"\] \.theme-list \{([^}]*)\}/.exec(wide)?.[1] ?? ''
    // Right of the 56px rail (which starts at the viewport's left edge), bottom-aligned with the trigger, never wider than the room left.
    expect(rule).toMatch(/left: calc\(100% \+ \d+px\);/)
    expect(rule).toMatch(/bottom: 0;/)
    expect(rule).toMatch(/max-width: calc\(100vw - 56px - \d+px\);/)
  })
})

describe('expanded detail panel CSS', () => {
  it('the expanded panel hides the list only above 900 px; at 900 px and below Expand only changes the state', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const hide = /\.inbox-split\[data-panel-size="full"\] > \[data-list\] \{ display: none; \}/g
    const all = [...css.matchAll(hide)]
    expect(all).toHaveLength(1)
    const wide = /@media \(min-width: 901px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(wide).toMatch(hide)
  })
})
