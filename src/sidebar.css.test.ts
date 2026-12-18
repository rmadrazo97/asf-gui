import { describe, expect, it } from 'vitest'

/** styles.css as text: Vitest serves CSS ?raw imports empty, and src/ has no Node types, hence the narrow local type. */
async function stylesCss(): Promise<string> {
  const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
  return fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
}

/** The sidebar's section of styles.css, comments removed. */
async function sidebarCss(): Promise<string> {
  const css = await stylesCss()
  const start = css.indexOf('/* ---------- sidebar:')
  expect(start).toBeGreaterThan(0)
  return css.slice(start, css.indexOf('\n.main {', start)).replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('sidebar and drawer CSS', () => {
  it('animates only transform or opacity, and turns motion off under prefers-reduced-motion', async () => {
    const section = await sidebarCss()
    const transitions = [...section.matchAll(/transition:\s*([^;}]+)/g)].map(m => m[1].trim()).filter(t => t !== 'none')
    expect(transitions.length).toBeGreaterThan(0)
    for (const t of transitions) for (const part of t.split(',')) expect(part.trim().split(/\s+/)[0]).toMatch(/^(transform|opacity)$/)
    for (const [, body] of section.matchAll(/@keyframes [\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
      for (const [, prop] of body.matchAll(/([\w-]+)\s*:/g)) expect(prop).toMatch(/^(transform|opacity)$/)
    }
    // Collapsing is instant: the grid columns and widths never transition.
    expect(section).not.toMatch(/transition[^;]*\b(width|all|grid-template-columns)\b/)
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(section)?.[1] ?? ''
    expect(reduced).toMatch(/\.sidebar, \.scrim \{ transition: none; \}/)
    expect(reduced).toMatch(/\.sb-tip, \.sb-menu \{ animation: none; \}/)
    // Every animation in the section is turned off there.
    const animated = [...section.matchAll(/([^{}]+)\{[^{}]*\banimation:(?!\s*none)[^;]+;/g)].flatMap(m => m[1].split(',').map(x => x.trim()))
    expect(animated.sort()).toEqual(['.sb-menu', '.sb-tip'])
  })

  it('collapsed above 1024 px it is a 72px rail that hides labels, badges and tags', async () => {
    const section = await sidebarCss()
    const wide = /@media \(min-width: 1024px\) \{([\s\S]*?)\n\}/.exec(section)?.[1] ?? ''
    expect(wide).toMatch(/\.shell\[data-rail="collapsed"\] \{ grid-template-columns: 72px /)
    const hidden = /([^{}]*)\{ display: none; \}/.exec(wide)?.[1] ?? ''
    for (const part of ['.sb-lbl', '.sb-chev', '.sb-tag', '.sb-badge']) expect(hidden).toContain(`.shell[data-rail="collapsed"] ${part}`)
    expect(section).toMatch(/\.shell \{ display: grid; grid-template-columns: 260px /)
    // Collapsed it still scrolls on a short screen; the tooltips are fixed, so the scroll box never clips them.
    expect(wide).not.toMatch(/overflow:\s*visible/)
    expect(section).toMatch(/\.sidebar \{[^}]*overflow-y: auto;/)
    expect(section).toMatch(/\.sb-tip \{ position: fixed;/)
  })

  it('the page has no body margin, so the sidebar sits flush with the window', async () => {
    const css = (await stylesCss()).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toMatch(/\nbody \{ margin: 0;/)
  })

  it('the scope menu is portalled and drawn in the sidebar colours', async () => {
    const section = await sidebarCss()
    expect(section).toMatch(/\.sb-menu \{[^}]*background: var\(--sb-raised\);[^}]*color: var\(--sb-fg\);/)
  })
})

describe('expanded detail panel CSS', () => {
  it('the expanded panel hides the list from 1024 px; below, the pane already replaces the list and Expand only changes the state', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const hide = /\.inbox-split\[data-panel-size="full"\] > \[data-list\] \{ display: none; \}/g
    const all = [...css.matchAll(hide)]
    expect(all).toHaveLength(1)
    const wide = [...css.matchAll(/@media \(min-width: 1024px\) \{([\s\S]*?)\n\}/g)].map(m => m[1])
    expect(wide.some(b => new RegExp(hide.source).test(b))).toBe(true)
  })

  it('below 1024 px the open pane replaces the list and shows its Back button, which is hidden from 1024 px', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toMatch(/\n\.inbox-back \{ display: none; \}/)
    const narrow = [...css.matchAll(/@media \(max-width: 1023px\) \{([\s\S]*?)\n\}/g)].map(m => m[1]).find(b => b.includes('.inbox-split')) ?? ''
    expect(narrow).toMatch(/\.inbox-split \{ grid-template-columns: minmax\(0, 1fr\); \}/)
    expect(narrow).toMatch(/\.inbox-split > \[data-list\] \{ display: none; \}/)
    expect(narrow).toMatch(/\.inbox-back \{ display: inline-flex; \}/)
  })
})

describe('header CSS', () => {
  it('a narrow header stays tidy: labels give way to icons, the pill before the app name, and at most two rows', async () => {
    const css = (await stylesCss()).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toMatch(/\.strip \{ container: strip \/ inline-size;/)
    expect(css).toMatch(/\.strip \.hp \{ flex-shrink: 1000; min-width: 96px; \}/)
    // The labels are hidden from sight only: Sync and New request keep their names for screen readers.
    const narrow = /@container strip \(max-width: 860px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(narrow).toMatch(/\.strip \.btn-lbl \{ position: absolute;[^}]*clip-path: inset\(50%\)/)
    expect(narrow).not.toMatch(/display: none/)
    // Phone width: row one is the menu and the crumbs, row two the pill (which shrinks), Local, Sync and New request.
    const phone = /@media \(max-width: 760px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(phone).toMatch(/\.strip \.crumbs \{ flex: 1 0 calc\(100% - 48px\); \}/)
    expect(phone).toMatch(/\.strip \.hp \{ flex: 1 1 0; min-width: 0; \}/)
    expect(phone).not.toMatch(/hd-local[^}]*display: none/)
  })
})
