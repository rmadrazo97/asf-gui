// GitHub's web sign-in for the console (github-signin.md §5.1): the pieces decide.ts puts together.
// It is on only when the sign-in App's client secret file exists (0600, owned by this user, one line);
// without it the console keeps the device sign-in exactly as before. The secret, the PKCE verifier, the
// state and every token stay in this server's memory: never in a response, a log line or the browser.
//
// The flow: POST /_console/signin/web gives the browser GitHub's authorize URL (state + PKCE S256) and
// a pending cookie. GitHub sends the browser back to GET /_console/signin/callback, a fixed page that
// does nothing on the server: its script posts {code, state} to POST /_console/signin/finish, same
// origin, so the SameSite=Strict cookie rides along. The server swaps the code (client secret + the
// exact verifier) for an access and a refresh token, keeps both in memory, refreshes before the access
// token ends, and revokes the access token at sign-out (which also ends its refresh token).
// Only 127.0.0.1 gets GitHub's any-port loopback rule, so the redirect is always http://127.0.0.1:<port>; on the remote
// address, with a `decisions` block in remote.yaml, it is that hostname's own https callback, from the config.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize'
export const GITHUB_API = 'https://api.github.com'
export const CALLBACK_PATH = '/_console/signin/callback'
/** How long a started web sign-in waits for GitHub to send the browser back (GitHub's code lives 10 minutes). */
export const WEB_FLOW_MS = 10 * 60 * 1000
/** The access token is refreshed when it has less than this left. */
export const REFRESH_EARLY_MS = 5 * 60 * 1000
/** Used when GitHub gives no refresh_token_expires_in (its documented life is 6 months). */
export const REFRESH_LIFE_MS = 180 * 24 * 60 * 60 * 1000
/** Used when GitHub gives no expires_in for the access token. */
export const ACCESS_LIFE_MS = 8 * 60 * 60 * 1000
const TIMEOUT_MS = 10_000

/** Where setup writes the sign-in App's client secret, beside the console key. */
export const defaultSignInSecretFile = (): string => join(homedir(), '.config', 'asf', 'signin-client-secret')
/** Where `factory setup review` writes the review App's client secret, beside the sign-in App's. */
export const defaultReviewSecretFile = (): string => join(homedir(), '.config', 'asf', 'review-client-secret')

const SECRET = /^[\x21-\x7e]{20,255}$/

/**
 * Reads the client secret file. `null`: no file, so the web sign-in is off and the device sign-in stays.
 * `problem`: the file is there but unsafe or malformed; the caller logs it (path only) and keeps the device sign-in.
 * The file must be a regular file (not a link), owned by this user, with no group or other bits (0600 or 0400),
 * holding one printable line; one trailing newline is dropped, so the exact secret bytes are sent.
 * It is opened once with O_NOFOLLOW (a link is refused by the open itself) and O_NONBLOCK (a FIFO never hangs the
 * start), and every check reads that one open file, so nothing can swap the path between the checks and the read.
 */
export function readSignInSecret(path: string): Promise<{ secret: string } | { problem: string } | null> {
  return readClientSecret(path, 'sign-in')
}

/** readSignInSecret for any of the console's App secrets; `app` names the App in the problem ("sign-in", "review"). */
export async function readClientSecret(path: string, app: string): Promise<{ secret: string } | { problem: string } | null> {
  let fh: FileHandle
  try {
    fh = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return null
    // A link: Linux and macOS say ELOOP, FreeBSD EMLINK.
    if (code === 'ELOOP' || code === 'EMLINK') return { problem: `the ${app} client secret file ${path} is not a regular file` }
    return { problem: `the ${app} client secret file ${path} cannot be read` }
  }
  try {
    let st: Awaited<ReturnType<FileHandle['stat']>>
    try {
      st = await fh.stat()
    } catch {
      return { problem: `the ${app} client secret file ${path} cannot be read` }
    }
    if (!st.isFile()) return { problem: `the ${app} client secret file ${path} is not a regular file` }
    if ((Number(st.mode) & 0o077) !== 0) {
      return { problem: `the ${app} client secret file ${path} is open to others (mode ${(Number(st.mode) & 0o777).toString(8)}); run chmod 600 ${path}` }
    }
    if (typeof process.getuid === 'function' && Number(st.uid) !== process.getuid()) {
      return { problem: `the ${app} client secret file ${path} belongs to another user` }
    }
    let text: string
    try {
      text = await fh.readFile('utf8')
    } catch {
      return { problem: `the ${app} client secret file ${path} cannot be read` }
    }
    const secret = text.replace(/\r?\n$/, '')
    if (!SECRET.test(secret)) return { problem: `the ${app} client secret file ${path} does not hold one secret on one line` }
    return { secret }
  } finally {
    await fh.close().catch(() => {})
  }
}

const b64url = (b: Buffer) => b.toString('base64url')

/** A fresh PKCE pair: a 43-character base64url verifier and its S256 challenge (RFC 7636). */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32))
  return { verifier, challenge: b64url(createHash('sha256').update(verifier, 'ascii').digest()) }
}

export const newState = (): string => b64url(randomBytes(32))

/** Compares two strings in constant time for equal lengths. */
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** The redirect GitHub sends the browser back to: always 127.0.0.1 and the console's own port, never the Host header. */
export const redirectUri = (port: number): string => `http://127.0.0.1:${port}${CALLBACK_PATH}`

/** The remote address's redirect, from the hostname in remote.yaml, never the Host header. */
export const awayRedirectUri = (hostname: string): string => `https://${hostname}${CALLBACK_PATH}`

/** GitHub's authorize URL for this flow. No scope: the sign-in App has no permission, and its token proves who you are. */
export function authorizeUrl(clientId: string, redirect: string, state: string, challenge: string): string {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, state, code_challenge: challenge, code_challenge_method: 'S256' })
  return `${GITHUB_AUTHORIZE_URL}?${q.toString()}`
}

/** What GitHub's token endpoint gave: the tokens and their lives, or why it refused. */
export type TokenAnswer =
  /** `dated`: GitHub said when the access token ends (else `accessExpiresAt` is 8 hours, assumed). */
  | { ok: true; dated: boolean; accessToken: string; accessExpiresAt: number; refreshToken: string | null; refreshExpiresAt: number }
  | { ok: false; refused: boolean }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const tokenOk = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 512

/**
 * Reads a token answer. `refused`: GitHub answered with an error (a bad code, a dead refresh token, a wrong
 * secret), so the flow or the session is over. Not refused: GitHub could not be reached or answered nothing usable.
 */
export async function tokenAnswer(r: Response | null, now: number): Promise<TokenAnswer> {
  if (!r) return { ok: false, refused: false }
  let b: unknown = null
  try { b = JSON.parse(await r.text()) } catch { b = null }
  if (r.ok && isObj(b) && tokenOk(b.access_token)) {
    const expiresIn = typeof b.expires_in === 'number' && b.expires_in > 0 ? b.expires_in * 1000 : ACCESS_LIFE_MS
    const refreshIn = typeof b.refresh_token_expires_in === 'number' && b.refresh_token_expires_in > 0 ? b.refresh_token_expires_in * 1000 : REFRESH_LIFE_MS
    return {
      ok: true, dated: typeof b.expires_in === 'number' && Number.isFinite(b.expires_in) && b.expires_in > 0,
      accessToken: b.access_token, accessExpiresAt: now + expiresIn,
      refreshToken: tokenOk(b.refresh_token) ? b.refresh_token : null, refreshExpiresAt: now + refreshIn,
    }
  }
  return { ok: false, refused: isObj(b) && typeof b.error === 'string' }
}

const form = (fetcher: typeof fetch, url: string, params: Record<string, string>): Promise<Response | null> => fetcher(url, {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(params).toString(),
  signal: AbortSignal.timeout(TIMEOUT_MS),
  redirect: 'error',
}).catch(() => null)

/** Swaps the code for tokens: the client secret and the exact verifier go with it. */
export function exchangeCode(fetcher: typeof fetch, tokenUrl: string, p: { clientId: string; secret: string; code: string; redirect: string; verifier: string }) {
  return form(fetcher, tokenUrl, {
    client_id: p.clientId, client_secret: p.secret, code: p.code, redirect_uri: p.redirect, code_verifier: p.verifier,
  })
}

/** Refreshes a web-flow token (GitHub needs the client secret for it). Rotates: the old access and refresh tokens die. */
export function refreshToken(fetcher: typeof fetch, tokenUrl: string, p: { clientId: string; secret: string; refreshToken: string }) {
  return form(fetcher, tokenUrl, {
    client_id: p.clientId, client_secret: p.secret, grant_type: 'refresh_token', refresh_token: p.refreshToken,
  })
}

/**
 * Revokes one access token at GitHub (DELETE /applications/{client_id}/token, Basic auth with the secret), which also
 * ends its refresh token. Never the grant: that would end the person's other sessions too. True on 204.
 */
export async function revokeToken(fetcher: typeof fetch, p: { clientId: string; secret: string; accessToken: string }): Promise<boolean> {
  try {
    const r = await fetcher(`${GITHUB_API}/applications/${encodeURIComponent(p.clientId)}/token`, {
      method: 'DELETE',
      headers: {
        accept: 'application/vnd.github+json', 'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${p.clientId}:${p.secret}`, 'utf8').toString('base64')}`,
      },
      body: JSON.stringify({ access_token: p.accessToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error',
    })
    await r.body?.cancel()
    return r.status === 204
  } catch {
    return false
  }
}

/** A path to go back to after sign-in: same origin, at most 512 characters, no scheme, host or backslash. */
export function returnPath(x: unknown): string {
  return typeof x === 'string' && /^\/(?![/\\])[^\s\\]{0,511}$/.test(x) ? x : '/'
}

// The callback page. It takes nothing from the request: its script reads code and state from its own address, takes
// them out of the address bar and history, posts them same origin, then goes where the server says (a path only).
const CALLBACK_SCRIPT = `(async()=>{const q=new URLSearchParams(location.search);history.replaceState(null,'',location.pathname);
const say=t=>{document.getElementById('t').textContent=t;document.getElementById('s').hidden=true;document.getElementById('a').hidden=false};
const code=q.get('code'),state=q.get('state');if(!code||!state){say(q.get('error')==='access_denied'?'Sign-in was cancelled on GitHub.':'GitHub did not send a sign-in code.');return}
try{const r=await fetch('/_console/signin/finish',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify({code,state})});
const b=await r.json().catch(()=>({}));if(r.ok&&typeof b.returnTo==='string'&&b.returnTo.startsWith('/')&&!b.returnTo.startsWith('//')){location.replace(b.returnTo);return}
say(typeof b.error==='string'?b.error:'Sign-in did not finish.')}catch{say('Sign-in did not finish.')}})()`

const CALLBACK_STYLE = `body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 system-ui,sans-serif;background:#f6f6f4;color:#1c1c1a}
@media(prefers-color-scheme:dark){body{background:#151514;color:#ecece8}}main{display:grid;gap:6px;justify-items:center;text-align:center;padding:24px}
b{font-size:16px}span{opacity:.7}a{color:inherit}`

export const CALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signing in</title><style>${CALLBACK_STYLE}</style></head><body><main><b id="t">Signing you in…</b><span id="s">GitHub sent you back. One moment.</span>
<a id="a" href="/" hidden>Back to the console</a></main><script>${CALLBACK_SCRIPT}</script></body></html>`

const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('base64')

/** The callback page's headers: only its own script and style run, it may only call this origin, and no referrer leaves. */
export const CALLBACK_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  // same-origin, not no-referrer: a same-origin POST must still carry its Origin for the POST guard.
  'referrer-policy': 'same-origin',
  'content-security-policy': `default-src 'none'; script-src 'sha256-${hash(CALLBACK_SCRIPT)}'; style-src 'sha256-${hash(CALLBACK_STYLE)}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
}
