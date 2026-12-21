import { describe, expect, it } from 'vitest'
import { ACT_BODY_MAX_BYTES, DESIGN_MAX_BYTES, designProblem, designRefusal, DESIGN_RULE_TEXT, readDesignFile, requestFits } from './design.ts'

const file = (name: string, bytes: Uint8Array | string) => {
  const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
  return { name, size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
}
const SKETCH = '<body style="font:14px system-ui"><h1>All apps</h1><div style="border:2px solid #222">Shop · 2 for you</div></body>'

describe('a picked design', () => {
  it('reads a UTF-8 HTML file as the design, with its size in bytes', async () => {
    expect(await readDesignFile(file('sketch.html', SKETCH))).toEqual({ design: { name: 'sketch.html', body: SKETCH, bytes: new TextEncoder().encode(SKETCH).length } })
    const accented = '<p>Café · 3 €</p>'
    const r = await readDesignFile(file('c.html', accented))
    expect('design' in r && r.design.bytes).toBe(new TextEncoder().encode(accented).length)
  })

  it('refuses a file over 32 KiB before reading it', async () => {
    let read = false
    const big = { name: 'big.html', size: DESIGN_MAX_BYTES + 1, arrayBuffer: async () => { read = true; return new ArrayBuffer(0) } }
    expect(await readDesignFile(big)).toEqual({ name: 'big.html', bytes: DESIGN_MAX_BYTES + 1, problem: { rule: 'design-too-large', text: 'It is 32.0 KiB; the limit is 32 KiB.' } })
    expect(read).toBe(false)
  })

  it('refuses bytes that are not UTF-8, an empty file and a script', async () => {
    expect(await readDesignFile(file('x.html', new Uint8Array([0x3c, 0x70, 0x3e, 0xff, 0xfe])))).toMatchObject({ problem: { rule: 'not-utf8' } })
    expect(await readDesignFile(file('x.html', '  \n'))).toMatchObject({ problem: { rule: 'design-empty' } })
    expect(await readDesignFile(file('x.html', '<p>x</p>< script>alert(1)</script>'))).toMatchObject({ problem: { rule: 'design-html-script' } })
  })

  it('checks the cap in UTF-8 bytes, as the factory does', () => {
    expect(designProblem('€'.repeat(10_922))).toBeNull()
    expect(designProblem('€'.repeat(10_923))?.rule).toBe('design-too-large')
  })

  it('mirrors the factory\'s cheap rules and shows every one it finds', () => {
    expect(designProblem('<p onclick="x()">x</p>')?.rule).toBe('design-html-handler')
    expect(designProblem('<img src="https://example.com/a.png">')?.rule).toBe('design-html-external-url')
    expect(designProblem('<img src="data:image/png;base64,AAAA">')?.rule).toBe('design-html-external-url')
    expect(designProblem('<a href="https://example.invalid/x">go</a>')?.rule).toBe('design-html-external-url')
    expect(designProblem('<!-- note --><p>x</p>')?.rule).toBe('design-hidden-text')
    expect(designProblem('<p>a\u200bb</p>')?.rule).toBe('design-unsafe-char')
    expect(designProblem('<style>@font-face{src:url(data:font/woff2;base64,AA)}</style>')?.rule).toBe('design-html-css-url')
    const page = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="a.css"><script>x()</script></head><body><!-- x --></body></html>'
    const p = designProblem(page)
    expect([p?.rule, ...(p?.also ?? []).map(a => a.rule)]).toEqual(['design-html-script', 'design-html-link', 'design-html-meta', 'design-html-external-url', 'design-hidden-text'])
    expect(p?.also?.every(a => a.text.length > 0)).toBe(true)
  })

  it('passes what the factory passes: a CSS data: image, hidden-by-CSS text, a full page with no meta', () => {
    for (const body of [
      '<div style="background:url(data:image/png;base64,AAAA)">x</div>',
      '<div style="background: url( \'data:image/svg+xml;utf8,x\' )">x</div>',
      '<p style="display:none">x</p>',
      '<!doctype html><html><head><title>Shop</title><style>body{font:14px system-ui}</style></head><body><h1>Shop</h1><a>Home</a></body></html>',
    ]) expect(designProblem(body)).toBeNull()
  })

  it('makes Windows line ends LF, as the factory refuses a CR', async () => {
    const r = await readDesignFile(file('w.html', '<h1>Shop</h1>\r\n<p>x</p>\r<p>y</p>'))
    expect(r).toEqual({ design: { name: 'w.html', body: '<h1>Shop</h1>\n<p>x</p>\n<p>y</p>', bytes: 31 } })
    expect(designProblem('<p>x</p>\r\n')?.rule).toBe('design-unsafe-char')
  })
})

describe('the request with a design', () => {
  it('fits the 64 KiB body cap with JSON escaping counted', () => {
    expect(requestFits('shop', 'x'.repeat(8000), 'y'.repeat(DESIGN_MAX_BYTES))).toBe(true)
    // 32 KiB of quotes is 64 KiB once escaped: too large for the console server's body cap.
    expect(requestFits('shop', 'Add a footer', '"'.repeat(DESIGN_MAX_BYTES))).toBe(false)
    expect(requestFits('shop', 'Add a footer', null)).toBe(true)
    expect(ACT_BODY_MAX_BYTES).toBe(64 * 1024)
  })

  it('names the factory\'s design refusals, and passes any other rule by', () => {
    expect(designRefusal('design-html-handler', 'refused')).toEqual({ rule: 'design-html-handler', text: 'It has an event handler, such as onclick.' })
    expect(designRefusal('design-unavailable', 'x')?.text).toMatch(/off for this factory: its visual pack is not pinned/)
    expect(designRefusal('design-something-new', 'The factory says why')).toEqual({ rule: 'design-something-new', text: 'The factory says why' })
    expect(designRefusal('level-too-low', 'x')).toBeNull()
    expect(designRefusal(undefined, 'x')).toBeNull()
    for (const [rule, text] of Object.entries(DESIGN_RULE_TEXT)) expect([rule.startsWith('design-'), text.length > 0]).toEqual([true, true])
  })
})
