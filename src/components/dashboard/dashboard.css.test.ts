import { describe, expect, it } from 'vitest'

// The Dashboard's own colours (./dashboard.css) against the console tokens they sit on (src/styles.css), in light and
// dark: the text pairs reach WCAG AA (4.5:1), the marks a line chart needs to be read reach 3:1 on the panel (WCAG
// 1.4.11). jsdom does not compute colours, so the check reads both files, as src/contrast.test.ts does.
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const page = strip(fs.readFileSync(new URL('./dashboard.css', import.meta.url), 'utf8'))
const shell = strip(fs.readFileSync(new URL('../../styles.css', import.meta.url), 'utf8'))

function block(selector: string, from: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^{}]*)\\}`).exec(from)
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]
}
const tokens = (body: string): Record<string, string> =>
  Object.fromEntries([...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim().toLowerCase()]))

const shellLight = tokens(block(':root', shell))
const shellDark = { ...shellLight, ...tokens(block(':root[data-theme="dark"]', shell)) }
const pageLight = tokens(block('.dashboard', page))
const pageDark = { ...pageLight, ...tokens(block(':root[data-theme="dark"] .dashboard', page)) }
const mediaAt = page.indexOf('@media (prefers-color-scheme: dark)')
const pageMedia = tokens(block(':root:not([data-theme="light"]) .dashboard', page.slice(mediaAt)))

/** A token's hex, following `var(--x)` into the page's tokens, then the console's. */
function hex(name: string, own: Record<string, string>, base: Record<string, string>): string {
  const v = own[name] ?? base[name]
  if (!v) throw new Error(`--${name} not found`)
  const ref = /^var\(--([\w-]+)\)$/.exec(v)
  if (ref) return hex(ref[1], own, base)
  const m = /^#([0-9a-f]{6})$/.exec(v)
  if (!m) throw new Error(`--${name} is not a 6-digit hex colour (${v})`)
  return m[1]
}

function luminance(h: string): number {
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Text on its own background: the delta pills, the "new field" chip, the waiting split's two parts and the tab picked.
const textPairs: [string, string][] = [
  ['d-up', 'd-up-bg'], ['d-down', 'd-down-bg'], ['d-new', 'd-new-bg'],
  ['d-wait-fg', 'd-wait-a'], ['d-wait-fg', 'd-wait-b'], ['d-rest-fg', 'd-rest'], ['bg', 'd-ink'],
]
// Marks on the panel: the line colours and a quiet week's hollow point.
const markPairs: [string, string][] = [['d-violet', 'panel'], ['d-red', 'panel'], ['d-quiet', 'panel'], ['d-ink', 'panel']]

describe('Dashboard colours (dashboard.css)', () => {
  for (const [name, own, base] of [['light', pageLight, shellLight], ['dark', pageDark, shellDark]] as const) {
    it.each(textPairs)(`${name}: --%s on --%s reaches 4.5:1`, (t, b) => {
      expect(contrast(hex(t, own, base), hex(b, own, base))).toBeGreaterThanOrEqual(4.5)
    })
    it.each(markPairs)(`${name}: --%s on --%s reaches 3:1`, (t, b) => {
      expect(contrast(hex(t, own, base), hex(b, own, base))).toBeGreaterThanOrEqual(3)
    })
  }

  // In light the other weeks are the mock's light grey and carry value pills; in dark the bar itself must show.
  it('dark: --d-bar on --panel reaches 3:1', () => {
    expect(contrast(hex('d-bar', pageDark, shellDark), hex('panel', pageDark, shellDark))).toBeGreaterThanOrEqual(3)
  })

  it('the system dark theme sets the same colours as the dark choice', () => {
    expect(pageMedia).toEqual(tokens(block(':root[data-theme="dark"] .dashboard', page)))
  })
})
