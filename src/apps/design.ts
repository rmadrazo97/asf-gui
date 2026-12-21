// "Attach a design (HTML)" in the New request box (UI-A2, MOCK-1 v22): the person's own mock of what they want, sent
// with the request as `design: {kind: 'html', body}` (factory NP-D1). The console checks only the bounds here (one
// UTF-8 file, 1 byte to 32 KiB, and the whole request under the console's 64 KiB body cap) and one plain rule (no
// script); the factory checks the body itself, before and after masking, and refuses the whole request with a
// `design-*` rule code when it breaks one. The body is untrusted: the box previews it only in `<iframe sandbox="">`
// and never puts it anywhere else.

/** DESIGN_LIMITS.htmlBytes in @asf/api: the largest design body, in UTF-8 bytes. */
export const DESIGN_MAX_BYTES = 32 * 1024
/** The console server's body cap (server/proxy.ts MAX_BODY): the JSON of the whole act call must fit. */
export const ACT_BODY_MAX_BYTES = 64 * 1024

export interface PickedDesign { name: string; body: string; bytes: number }
export interface DesignProblem { rule: string; text: string }

const utf8 = (s: string) => new TextEncoder().encode(s).length
export const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`

/**
 * Reads a picked file as a design, or says why it cannot be one. The size is checked before the file is read, and the
 * bytes must be valid UTF-8 (a leading byte order mark is dropped). Never throws.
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
  const bytes = utf8(body)
  const problem = designProblem(body)
  return problem ? { name, bytes, problem } : { design: { name, body, bytes } }
}

/**
 * The rules the console checks before sending: empty, over 32 KiB, or a script (the factory's `html-script`, which no
 * design passes). Everything else is the factory's to check. Null when the design may be sent.
 */
export function designProblem(body: string): DesignProblem | null {
  if (!body.trim()) return { rule: 'design-empty', text: 'The file is empty.' }
  const bytes = utf8(body)
  if (bytes > DESIGN_MAX_BYTES) return { rule: 'design-too-large', text: `It is ${kib(bytes)}; the limit is 32 KiB.` }
  if (/<\s*script/i.test(body)) return { rule: 'design-html-script', text: 'It has a script. A design is HTML and CSS only.' }
  return null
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
  'design-unavailable': 'Designs are off for this app: its visual pack is not pinned. Pin it in a .factory pull request, or send the text alone.',
  'design-too-large': 'It is over 32 KiB.',
  'design-unsafe-char': 'It has a character the factory does not take (a control or invisible character).',
  'design-hidden-text': 'It has text a person cannot see: an HTML comment, an invisible character, or an end tag the browser hides.',
  'design-html-script': 'It has a script. A design is HTML and CSS only.',
  'design-html-handler': 'It has an event handler, such as onclick.',
  'design-html-script-url': 'It has a javascript: link.',
  'design-html-external-url': 'It loads something from outside the file. Put images and fonts inside it.',
  'design-html-css-url': 'Its CSS loads something from outside the file.',
  'design-html-import': 'Its CSS imports another file.',
  'design-html-css-expression': 'Its CSS has an expression.',
  'design-html-image-set': 'Its CSS has an image-set.',
  'design-html-iframe': 'It has a frame (iframe).',
  'design-html-object': 'It has an object tag.',
  'design-html-embed': 'It has an embed tag.',
  'design-html-link': 'It has a link tag.',
  'design-html-meta': 'It has a meta tag.',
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
