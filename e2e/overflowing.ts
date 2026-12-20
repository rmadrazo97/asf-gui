// Shared by the e2e tests: which elements are wider than their own box (PRD §8.4: no horizontal overflow).
import type { Page } from '@playwright/test'

/** Elements whose content is wider than their own box, by a short description; the document first. */
export async function overflowing(page: Page, selectors: string[]): Promise<string[]> {
  return page.evaluate((sels: string[]) => {
    const out: string[] = []
    const doc = document.documentElement
    if (doc.scrollWidth > doc.clientWidth) out.push(`document ${doc.scrollWidth} > ${doc.clientWidth}`)
    for (const sel of sels) {
      const found = Array.from(document.querySelectorAll<HTMLElement>(sel))
      // A selector that matches nothing would check nothing: say so instead.
      if (found.length === 0) out.push(`${sel} matches no element`)
      for (const el of found) {
        if (el.scrollWidth > el.clientWidth) {
          const name = el.getAttribute('data-row') ?? el.getAttribute('data-need') ?? el.getAttribute('data-panel') ?? el.getAttribute('class')
          // Name the innermost element that sticks out past the box's right edge, to say what to fix.
          const right = el.getBoundingClientRect().right
          const past = Array.from(el.querySelectorAll<HTMLElement>('*')).filter(c => c.getBoundingClientRect().right > right + 1)
          // An icon's parts name nothing to fix: name the element holding the svg instead.
          const last = past.at(-1)
          const culprit = last?.closest('svg')?.parentElement ?? last
          const what = culprit ? ` by ${culprit.tagName.toLowerCase()}.${culprit.getAttribute('class') || '?'}` : ''
          out.push(`${sel} (${name}) ${el.scrollWidth} > ${el.clientWidth}${what}`)
        }
      }
    }
    return out
  }, selectors)
}
