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
})
