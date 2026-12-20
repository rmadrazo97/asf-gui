import { describe, expect, it } from 'vitest'
import { PILL } from './chips'
import { BAR_FILL_UNLABELLED } from './components/dashboard/chart.ts'

// Runs rows: every text/background token pair must reach WCAG AA (4.5:1) in both themes.
// jsdom does not compute colours, so the check reads the token values from styles.css.
// Read the file as src/metrics.test.ts does: Vitest serves CSS ?raw imports empty, and src/ has no Node types.
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The declarations of the first rule whose selector is exactly `selector`. Fails loudly when it is missing. */
function block(selector: string, from = css): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^{}]*)\\}`).exec(from)
  if (!m) throw new Error(`styles.css: no rule for ${selector}`)
  return m[1]
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim().toLowerCase()
  return out
}

function mediaDarkBody(): string {
  const at = css.indexOf('@media (prefers-color-scheme: dark)')
  if (at < 0) throw new Error('styles.css: no prefers-color-scheme: dark block')
  return block(':root:not([data-theme="light"])', css.slice(at))
}

const light = tokens(block(':root'))
const dark = tokens(block(':root[data-theme="dark"]'))
const mediaDark = tokens(mediaDarkBody())

function hex(theme: Record<string, string>, name: string): string {
  const v = theme[name]
  if (!v) throw new Error(`styles.css: token --${name} not found`)
  const m = /^#([0-9a-f]{6}|[0-9a-f]{3})$/.exec(v)
  if (!m) throw new Error(`styles.css: --${name} is not a hex colour (${v})`)
  return m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1]
}

function luminance(h: string): number {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// What a Runs row can show. Plain texts (title, sentence, app badge, time) sit on the row's rest, hover and
// selected backgrounds; tags and pills sit on their own background.
const rowBackgrounds = ['panel', 'sunk', 'accent-soft']
const rowTexts = ['fg', 'muted', 'faint']
const ownPairs: [string, string][] = [
  ['muted', 'sunk'], // key tag, origin tag, p-mute pill
  ['ok', 'ok-soft'], ['warn', 'warn-soft'], ['bad', 'bad-soft'], ['info', 'info-soft'], ['accent', 'accent-soft'],
]
// Menus and buttons on the page: rest, hover/open and focus, labels on the menu surface, checked item.
const menuPairs: [string, string][] = [['muted', 'panel'], ['fg', 'sunk'], ['fg', 'panel'], ['accent', 'accent-soft']]
// The Inbox: group dividers and counts, empty lines, notes and the app filter's label sit on the page background.
// The pane's cards (B2): the "changed while you looked" notice's text on its warn tint, the composer's send button.
const inboxPairs: [string, string][] = [['fg', 'bg'], ['muted', 'bg'], ['faint', 'bg'], ['fg', 'warn-soft'], ['bg', 'fg']]
const pairs: [string, string][] = [
  ...menuPairs, ...rowTexts.flatMap((t) => rowBackgrounds.map((b): [string, string] => [t, b])), ...ownPairs, ...inboxPairs,
]

// The sidebar (dark in both themes): entry labels at rest, hover and current; the scope menu and the This factory
// panel on their raised surface; the badges, the CMS tag and the tooltips.
const sidebarSurfaces = ['sb', 'sb-raised', 'sb-hover', 'sb-current']
const sidebarPairs: [string, string][] = [
  ...['sb-fg', 'sb-muted', 'sb-tag'].flatMap((t) => sidebarSurfaces.map((b): [string, string] => [t, b])),
  ['sb-badge-fg', 'sb-badge'], ['sb-tip-fg', 'sb-tip'],
]

// PILL classes that only add motion to a colour class and set no colour of their own.
const pillModifiers = ['running']

/** One message per PILL class whose text/background token pair is not among `checked`. */
function uncheckedPillClasses(pill: Record<string, string>, checked: [string, string][], from = css): string[] {
  const classes = [...new Set(Object.values(pill).flatMap((v) => v.split(/\s+/).filter(Boolean)))]
  const out: string[] = []
  for (const cls of classes) {
    if (pillModifiers.includes(cls)) {
      const esc = cls.replace(/[-]/g, '\\-')
      for (const m of from.matchAll(new RegExp(`\\.${esc}\\b[^{}]*\\{([^{}]*)\\}`, 'g')))
        if (/(?:^|[;\s])(?:color|background(?:-color)?)\s*:\s*(?!currentcolor)/i.test(m[1])) out.push(`PILL class ${cls} is a modifier but sets a colour`)
      continue
    }
    let body: string
    try {
      body = block(`.${cls}`, from)
    } catch {
      out.push(`PILL class ${cls} has no rule in styles.css, so no checked contrast pair`)
      continue
    }
    const fg = /(?:^|[;\s])color\s*:\s*var\(--([\w-]+)\)/.exec(body)?.[1]
    const bg = /(?:^|[;\s])background(?:-color)?\s*:\s*var\(--([\w-]+)\)/.exec(body)?.[1]
    if (!fg || !bg || !checked.some(([t, b]) => t === fg && b === bg))
      out.push(`PILL class ${cls} (--${fg ?? '?'} on --${bg ?? '?'}) has no checked contrast pair`)
  }
  return out
}

describe('Runs row and sidebar contrast', () => {
  it('contrast helper follows WCAG', () => {
    expect(contrast('000000', 'ffffff')).toBeCloseTo(21, 5)
    expect(contrast('777777', '777777')).toBe(1)
  })

  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it.each(pairs)(`${name}: --%s on --%s reaches 4.5:1`, (text, bg) => {
      expect(contrast(hex(theme, text), hex(theme, bg))).toBeGreaterThanOrEqual(4.5)
    })
  }

  it('checks a contrast pair for every PILL class', () => {
    const missing = uncheckedPillClasses(PILL, pairs)
    expect(missing, missing.join('; ')).toEqual([])
  })

  it('names a PILL class that has no checked contrast pair', () => {
    const extra = `${css}\n.p-new { color: var(--faint); background: var(--bad-soft); }`
    expect(uncheckedPillClasses({ ...PILL, fresh: 'p-new' }, pairs, extra)).toEqual(['PILL class p-new (--faint on --bad-soft) has no checked contrast pair'])
    expect(uncheckedPillClasses({ ...PILL, ghost: 'p-ghost' }, pairs)).toEqual(['PILL class p-ghost has no rule in styles.css, so no checked contrast pair'])
  })

  it.each(sidebarPairs)('sidebar: --%s on --%s reaches 4.5:1', (text, bg) => {
    expect(contrast(hex(light, text), hex(light, bg))).toBeGreaterThanOrEqual(4.5)
  })

  it('the sidebar tokens are set once, so the sidebar is the same in both themes', () => {
    expect(Object.keys(light).filter((k) => k.startsWith('sb'))).toHaveLength(12)
    expect(Object.keys(dark).filter((k) => k.startsWith('sb'))).toEqual([])
    expect(Object.keys(mediaDark).filter((k) => k.startsWith('sb'))).toEqual([])
  })

  it('the sidebar focus ring (--accent of either theme) reaches 3:1 on the sidebar surfaces', () => {
    // The light theme's accent is dark blue: the sidebar draws its own focus ring in the light text colour.
    for (const bg of sidebarSurfaces) expect(contrast(hex(light, 'sb-fg'), hex(light, bg)), bg).toBeGreaterThanOrEqual(3)
    expect(block('.sidebar :focus-visible, .sb-menu :focus-visible')).toMatch(/outline-color\s*:\s*var\(--sb-fg\)/)
  })

  it('draws the global :focus-visible outline in --accent', () => {
    expect(block(':focus-visible')).toMatch(/outline\s*:[^;]*var\(--accent\)/)
  })

  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: the --accent focus ring reaches 3:1 on the menu and row surfaces`, () => {
      for (const bg of ['panel', 'sunk', 'accent-soft']) expect(contrast(hex(theme, 'accent'), hex(theme, bg)), bg).toBeGreaterThanOrEqual(3)
    })
  }

  // Graphics (WCAG 1.4.11, 3:1): the Dashboard's week bars when they carry no value pill (above 13 weeks).
  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: unlabelled Dashboard bars (--${BAR_FILL_UNLABELLED}) reach 3:1 on --panel`, () => {
      expect(contrast(hex(theme, BAR_FILL_UNLABELLED), hex(theme, 'panel'))).toBeGreaterThanOrEqual(3)
    })
  }

  it('light: --faint on --accent-soft keeps a margin above AA (4.7:1)', () => {
    expect(contrast(hex(light, 'faint'), hex(light, 'accent-soft'))).toBeGreaterThanOrEqual(4.7)
  })

  it('keeps --faint a lighter tone than --muted', () => {
    for (const theme of [light, dark]) {
      const panel = hex(theme, 'panel')
      expect(contrast(hex(theme, 'faint'), panel)).toBeLessThan(contrast(hex(theme, 'muted'), panel))
    }
  })

  it('writes the same dark tokens in the media block and the data-theme block', () => {
    expect(Object.keys(dark).length).toBeGreaterThan(10)
    expect(mediaDark).toEqual(dark)
  })
})

// The Agents screen (src/components/agents/agents.css): text on cards (panel), off cards and chips (sunk), the page
// (bg), the "waits on you" text and gate (accent on panel), and the ink elements turned over (the me node, the Runs as
// bar and its label and rows: panel, line and sunk on fg).
const agentsPairs: [string, string][] = [
  ['fg', 'panel'], ['muted', 'panel'], ['faint', 'panel'], ['fg', 'sunk'], ['muted', 'sunk'], ['faint', 'sunk'],
  ['muted', 'bg'], ['faint', 'bg'], ['accent', 'panel'], ['panel', 'fg'], ['line', 'fg'], ['sunk', 'fg'],
]
describe('Agents screen contrast', () => {
  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it.each(agentsPairs)(`${name}: --%s on --%s reaches 4.5:1`, (text, bg) => {
      expect(contrast(hex(theme, text), hex(theme, bg))).toBeGreaterThanOrEqual(4.5)
    })
  }
})

// Factory settings and App settings (src/components/settings/settings.css): rows on cards (panel), the source chips
// and the foot (bg), tags (sunk, ok-soft, warn-soft), the refused banner (fg on bad-soft), a problem (bad on panel)
// and the prompt button (panel on fg).
const settingsPairs: [string, string][] = [
  ['fg', 'panel'], ['muted', 'panel'], ['faint', 'panel'], ['muted', 'bg'], ['faint', 'bg'], ['fg', 'sunk'],
  ['ok', 'ok-soft'], ['warn', 'warn-soft'], ['fg', 'bad-soft'], ['bad', 'panel'], ['panel', 'fg'],
]
describe('Settings screens contrast', () => {
  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it.each(settingsPairs)(`${name}: --%s on --%s reaches 4.5:1`, (text, bg) => {
      expect(contrast(hex(theme, text), hex(theme, bg))).toBeGreaterThanOrEqual(4.5)
    })
  }
})
