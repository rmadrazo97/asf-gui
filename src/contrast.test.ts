import { describe, expect, it } from 'vitest'

/* WCAG contrast of the colour tokens in styles.css, in both themes.
   jsdom computes no colours, so the hex values are read from the CSS file itself. */

const css = async () => {
  const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
  return fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
}

/** The declarations of the first block whose selector is exactly `selector`. */
function block(src: string, selector: string): string {
  const at = src.indexOf(`${selector} {`)
  if (at < 0) throw new Error(`styles.css: no block for ${selector}`)
  const open = src.indexOf('{', at)
  return src.slice(open + 1, src.indexOf('}', open))
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-f]{6})\b/gi)) out[m[1]] = m[2].toLowerCase()
  return out
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const get = (set: Record<string, string>, name: string) => {
  const v = set[name]
  if (!v) throw new Error(`styles.css: token ${name} not found`)
  return v
}

/** Text tokens a Runs row shows, and the backgrounds they can sit on. */
const ROW_TEXT = ['--fg', '--muted', '--faint']
const ROW_BACKGROUNDS = ['--panel', '--sunk', '--accent-soft']
/** Pill and tag tones, each on its own soft background. */
const TONE_PAIRS: [string, string][] = [
  ['--ok', '--ok-soft'], ['--warn', '--warn-soft'], ['--bad', '--bad-soft'],
  ['--info', '--info-soft'], ['--accent', '--accent-soft'], ['--muted', '--sunk'],
]
/** The theme menu: trigger and item labels on the menu surface, hover and checked states. */
const MENU_PAIRS: [string, string][] = [
  ['--muted', '--panel'], // trigger at rest
  ['--fg', '--sunk'], // trigger hover or open
  ['--fg', '--panel'], // item label on the menu surface
  ['--fg', '--sunk'], // item hover or focus
  ['--accent', '--accent-soft'], // checked item
]

describe('contrast in both themes', async () => {
  const src = await css()
  const light = tokens(block(src, ':root'))
  const dark = tokens(block(src, ':root[data-theme="dark"]'))
  const darkMedia = tokens(block(src, ':root:not([data-theme="light"])'))

  it('the two dark token blocks are identical', () => {
    expect(Object.keys(dark).length).toBeGreaterThan(10)
    expect(darkMedia).toEqual(dark)
  })

  for (const [name, set] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: Runs row text on every row background is at least 4.5:1`, () => {
      for (const fg of ROW_TEXT) for (const bg of ROW_BACKGROUNDS) {
        expect(contrast(get(set, fg), get(set, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
    })
    it(`${name}: pill and tag tones on their own background are at least 4.5:1`, () => {
      for (const [fg, bg] of TONE_PAIRS) expect(contrast(get(set, fg), get(set, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    })
    it(`${name}: theme menu labels, hover and checked states are at least 4.5:1`, () => {
      for (const [fg, bg] of MENU_PAIRS) expect(contrast(get(set, fg), get(set, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    })
    it(`${name}: the focus ring stands out from the menu surface (3:1)`, () => {
      for (const bg of ['--panel', '--sunk']) expect(contrast(get(set, '--accent'), get(set, bg)), `--accent on ${bg}`).toBeGreaterThanOrEqual(3)
    })
    it(`${name}: faint text stays a step softer than muted`, () => {
      expect(contrast(get(set, '--faint'), get(set, '--panel'))).toBeLessThan(contrast(get(set, '--muted'), get(set, '--panel')))
    })
  }
})
