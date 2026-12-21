// "Attach a design (HTML)" in the New request box (UI-A2, MOCK-1 v22): the person's own mock of what they want, sent
// with the request as `design: {kind: 'html', body}` (factory NP-D1). The console checks the bounds here (one UTF-8
// file, 1 byte to 32 KiB, and the whole request under the console's 64 KiB body cap) and mirrors the factory's cheap
// rules (script, frame, object, embed, link, meta, base, form, handler, script URL, @import, a CSS url() that is not a
// data: image, any URL attribute, an HTML comment, a control or invisible character), and shows every one it finds, so a
// person fixes them all in one go. Line ends are made LF first (a Windows-saved file has CR, which the factory refuses).
// The factory still checks the body itself, before and after masking, and refuses the whole request with a `design-*`
// rule code when it breaks one. The body is untrusted: the box previews it only in `<iframe sandbox="">` and never puts it
// anywhere else.

/** DESIGN_LIMITS.htmlBytes in @asf/api: the largest design body, in UTF-8 bytes. */
export const DESIGN_MAX_BYTES = 32 * 1024
/** The console server's body cap (server/proxy.ts MAX_BODY): the JSON of the whole act call must fit. */
export const ACT_BODY_MAX_BYTES = 64 * 1024

export interface PickedDesign { name: string; body: string; bytes: number }
export interface DesignProblem {
  rule: string
  text: string
  /** The other rules the console found in the same file, after this first one. */
  also?: readonly { rule: string; text: string }[]
}

const utf8 = (s: string) => new TextEncoder().encode(s).length
export const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`

/**
 * Reads a picked file as a design, or says why it cannot be one. The size is checked before the file is read, and the
 * bytes must be valid UTF-8 (a leading byte order mark is dropped). CRLF and lone CR become LF. Never throws.
 */
export async function readDesignFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<{ design: PickedDesign } | { problem: DesignProblem; name: string; bytes: number }> {
  const name = file.name.slice(0, 120)
  if (file.size > DESIGN_MAX_BYTES) return { name, bytes: file.size, problem: { rule: 'design-too-large', text: `It is ${kib(file.size)}; the limit is 32 KiB.` } }
  let body: string
  try {
    body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(await file.arrayBuffer())
  } catch {
    return { name, bytes: file.size, problem: { rule: 'not-utf8', text: 'It is not a UTF-8 text file. Save the design as HTML in UTF-8.' } }
  }
  body = body.replace(/\r\n?/g, '\n')
  const bytes = utf8(body)
  const problem = designProblem(body)
  return problem ? { name, bytes, problem } : { design: { name, body, bytes } }
}

/**
 * The factory's cheap rules (NP-D1 `designProblem`, `htmlProblem` in @asf/api), as the console can see them on the raw
 * body: never stricter than the factory, so a design they pass is not kept back here. The tag and attribute allowlists,
 * entities and end tags are left to the factory.
 */
const CHEAP_RULES: readonly (readonly [string, (body: string) => boolean])[] = [
  // oxlint-disable-next-line no-control-regex -- the factory refuses these control characters too
  ['design-unsafe-char', b => /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/.test(b)],
  ['design-html-script', b => /<\s*script/i.test(b)],
  ['design-html-iframe', b => /<\s*i?frame/i.test(b) || /<\s*portal/i.test(b)],
  ['design-html-object', b => /<\s*object/i.test(b) || /<\s*applet/i.test(b)],
  ['design-html-embed', b => /<\s*embed/i.test(b)],
  ['design-html-link', b => /<\s*link/i.test(b)],
  ['design-html-meta', b => /<\s*meta/i.test(b)],
  ['design-html-base', b => /<\s*base/i.test(b)],
  ['design-html-form', b => /<\s*form/i.test(b)],
  ['design-html-handler', b => /[\s"'/`]on[a-z]+\s*=/i.test(b)],
  ['design-html-script-url', b => /javascript:|vbscript:/i.test(b)],
  ['design-html-import', b => /@import/i.test(b)],
  ['design-html-css-url', b => [...b.matchAll(/url\(([^)]*)/gi)].some(m => !/^\s*["']?\s*data:image\//i.test(m[1] ?? ''))],
  ['design-html-external-url', b => /(?:^|[\s"'/<`])(?:src|href|srcset|imagesrcset|lowsrc|dynsrc|action|formaction|poster|background|data|xlink:href|ping|cite|longdesc|manifest|codebase|usemap)\s*=/i.test(b)],
  ['design-hidden-text', b => b.includes('<!--')],
]

/**
 * What the console finds before sending: empty, over 32 KiB, or every cheap rule of the factory's the body breaks
 * (CHEAP_RULES), the first as the problem and the rest as `also`. Null when the design may be sent; the factory may
 * still refuse it for a tag or attribute it does not take.
 */
export function designProblem(body: string): DesignProblem | null {
  if (!body.trim()) return { rule: 'design-empty', text: 'The file is empty.' }
  const bytes = utf8(body)
  if (bytes > DESIGN_MAX_BYTES) return { rule: 'design-too-large', text: `It is ${kib(bytes)}; the limit is 32 KiB.` }
  const found = CHEAP_RULES.filter(([, hit]) => hit(body)).map(([rule]) => ({ rule, text: DESIGN_RULE_TEXT[rule] ?? rule }))
  const [first, ...also] = found
  if (!first) return null
  return also.length ? { ...first, also } : first
}

/** Whether the act call with this text and design fits the console server's body cap (JSON escaping included). */
export function requestFits(app: string, text: string, design: string | null): boolean {
  const input = design === null ? { app, text } : { app, text, design: { kind: 'html', body: design } }
  return utf8(JSON.stringify({ action: 'request', input })) <= ACT_BODY_MAX_BYTES
}

/**
 * The factory's design refusals (NP-D1 `designProblem`, `DESIGN_UNAVAILABLE_RULE`), in plain words. The rule code is
 * always shown beside the words; an unknown `design-*` code shows the factory's own message instead.
 */
export const DESIGN_RULE_TEXT: Readonly<Record<string, string>> = {
  'design-unavailable': 'Designs are off for this factory: its visual pack is not pinned. Pin it in a .factory pull request, or send the text alone.',
  'design-too-large': 'It is over 32 KiB.',
  'design-unsafe-char': 'It has a character the factory does not take (a control or invisible character).',
  'design-hidden-text': 'It has text a person cannot see: an HTML comment, an invisible character, or an end tag the browser hides.',
  'design-html-script': 'It has a script. A design is HTML and CSS only.',
  'design-html-handler': 'It has an event handler, such as onclick.',
  'design-html-script-url': 'It has a javascript: link.',
  'design-html-external-url': 'It has a src or href (an image, a link, a font). A design loads and links nothing: show images as CSS backgrounds with data: images; <img src>, links and fonts are not taken.',
  'design-html-css-url': 'Its CSS has a url() that is not a data: image (a data: font is not taken either).',
  'design-html-import': 'Its CSS imports another file.',
  'design-html-css-expression': 'Its CSS has an expression.',
  'design-html-image-set': 'Its CSS has an image-set.',
  'design-html-iframe': 'It has a frame (iframe).',
  'design-html-object': 'It has an object tag.',
  'design-html-embed': 'It has an embed tag.',
  'design-html-link': 'It has a link tag (a stylesheet or font). Put the CSS in a <style> tag.',
  'design-html-meta': 'It has a meta tag (even <meta charset> or the viewport one). Remove them: the design shows without them.',
  'design-html-base': 'It has a base tag.',
  'design-html-form': 'It has a form.',
  'design-html-entity': 'It has an HTML entity the factory does not take.',
  'design-html-tag': 'It has a tag the factory does not take.',
  'design-html-attribute': 'It has an attribute the factory does not take.',
}

/** The words for a factory refusal of the design, or null when the rule is not a design rule. */
export function designRefusal(rule: string | null | undefined, message: string): DesignProblem | null {
  if (!rule || !rule.startsWith('design-')) return null
  return { rule, text: DESIGN_RULE_TEXT[rule] ?? message }
}

/**
 * The policy the preview runs under, as the factory's own for a served visual (VISUAL_HTML_CSP) without `sandbox`
 * (the frame's attribute does that): inline styles and `data:` images only, nothing fetched, no base, no form.
 */
export const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"

/** The preview document: the policy first, so it holds before anything in the design is read. */
export function previewDoc(body: string): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><meta name="referrer" content="no-referrer">${body}`
}
