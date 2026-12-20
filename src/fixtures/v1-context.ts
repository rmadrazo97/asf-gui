// /v1/context/files and /v1/context/file answers for the Context screen's tests and the Playwright stub factory.
// Every value is made up (an example `shop` app in an `example` org, keys SHOP-nn); the shapes are
// docs/api/v1-schemas.json's, and `api.test.ts` checks each one against it.
import type { ContextFileResponse, ContextFileRow, ContextFilesResponse } from '../api.ts'

/** The time the fixtures are written against (the e2e clock, too). */
export const CTX_NOW = '2026-12-18T12:00:00.000Z'

export const APP_COMMIT = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'
export const SHARED_COMMIT = 'c0ffee0123456789abcdef0123456789abcdef01'

const step = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const STEP_BUILD = step(301)
export const STEP_FIX = step(302)
export const STEP_OLD = step(281)

/** Every row kind: short reports (two runs), medium notes, the app's long files, and the control repo's as Shared. */
export const CONTEXT_ROWS = [
  { kind: 'short', scope: 'app', path: 'SHOP-30/build-1.md', step: STEP_BUILD, key: 'SHOP-30', modifiedAt: '2026-12-18T09:46:00.000Z', bytes: 412, expiresAt: '2027-01-17T09:46:00.000Z' },
  { kind: 'short', scope: 'app', path: 'SHOP-30/fix-2.md', step: STEP_FIX, key: 'SHOP-30', modifiedAt: '2026-12-18T10:20:00.000Z', bytes: 238, expiresAt: '2027-01-17T10:20:00.000Z' },
  { kind: 'short', scope: 'app', path: 'SHOP-28/build-1.md', step: STEP_OLD, key: 'SHOP-28', modifiedAt: '2026-12-15T16:05:00.000Z', bytes: 301, expiresAt: '2027-01-14T16:05:00.000Z' },
  { kind: 'medium', scope: 'app', path: 'context/recent/2026-12-16-SHOP-21.md', key: 'SHOP-21', modifiedAt: '2026-12-16T14:00:00.000Z', addedAt: '2026-12-16T14:00:00.000Z', bytes: 188, expiresAt: '2027-01-15T00:00:00.000Z' },
  { kind: 'medium', scope: 'app', path: 'context/recent/2026-12-17-SHOP-28.md', key: 'SHOP-28', modifiedAt: '2026-12-17T10:00:00.000Z', addedAt: '2026-12-17T10:00:00.000Z', bytes: 264, expiresAt: '2027-01-16T00:00:00.000Z' },
  { kind: 'long', scope: 'app', path: 'AGENTS.md', modifiedAt: '2026-12-17T08:30:00.000Z', addedAt: '2026-11-02T09:00:00.000Z', bytes: 1210 },
  { kind: 'long', scope: 'app', path: 'context/product.md', modifiedAt: '2026-12-10T11:00:00.000Z', addedAt: '2026-11-02T09:00:00.000Z', bytes: 640 },
  { kind: 'long', scope: 'app', path: 'context/terms.md', modifiedAt: '2026-12-10T11:00:00.000Z', addedAt: '2026-11-20T15:00:00.000Z', bytes: 522 },
  { kind: 'long', scope: 'app', path: 'context/lessons.md', modifiedAt: '2026-12-17T11:00:00.000Z', addedAt: '2026-12-01T10:00:00.000Z', bytes: 301, staleAfter: '2027-03-01T00:00:00.000Z', overdue: false },
  { kind: 'long', scope: 'app', path: 'context/decisions/SHOP-19-1.md', modifiedAt: '2026-12-17T09:15:00.000Z', bytes: 204 },
  { kind: 'long', scope: 'shared', path: 'AGENTS.md', modifiedAt: '2026-12-13T10:00:00.000Z', addedAt: '2026-10-01T10:00:00.000Z', bytes: 980 },
  { kind: 'long', scope: 'shared', path: 'context/system-map.md', modifiedAt: '2026-12-13T10:00:00.000Z', addedAt: '2026-10-01T10:00:00.000Z', bytes: 730 },
  { kind: 'long', scope: 'shared', path: 'context/glossary.md', modifiedAt: '2026-12-07T10:00:00.000Z', addedAt: '2026-10-01T10:00:00.000Z', bytes: 410, staleAfter: '2026-12-15T00:00:00.000Z', overdue: true },
  { kind: 'long', scope: 'shared', path: 'context/decisions/0001-prices-in-cents.md', modifiedAt: '2026-12-11T10:00:00.000Z', addedAt: '2026-12-11T10:00:00.000Z', bytes: 350 },
  { kind: 'long', scope: 'shared', path: 'context/vendor-table.md', modifiedAt: null, bytes: 90_000, leftOut: 'too-large' },
] as const satisfies readonly ContextFileRow[]

export const CONTEXT_FILES = {
  app: 'shop', commits: { app: APP_COMMIT, shared: SHARED_COMMIT }, files: [...CONTEXT_ROWS], truncated: false,
} satisfies ContextFilesResponse

/** The text of each readable row, by `scope:path` (git files) or `step:<id>` (short rows). */
export const CONTEXT_BODIES: Readonly<Record<string, string>> = {
  [`step:${STEP_BUILD}`]: '# Build report\n\nOutcome: done\n\nAdded a coupon field to the cart; the total updates as the code is typed.\n\n## Tests\n\n- `pnpm test src/cart.test.ts`: passed\n- `pnpm run build`: passed\n',
  [`step:${STEP_FIX}`]: '# Fix report\n\nOutcome: done\nCause: flaky-test\n\nThe checkout test closed its server only on success; it now closes it after each case.\n\n## Tests\n\n- `pnpm test src/checkout.test.ts`: passed\n',
  [`step:${STEP_OLD}`]: '# Build report\n\nOutcome: done\n\nMoved the price rounding into one helper.\n',
  'app:context/recent/2026-12-16-SHOP-21.md': '# SHOP-21 · Landing page brief\n\n- Learned: `docs/landing-brief.md` is the source of the landing copy.\n',
  'app:context/recent/2026-12-17-SHOP-28.md': '# SHOP-28 · Price rounding\n\n- Learned: totals round once, at the end, with the **banker\'s** rule.\n- Assumed: the tax service answers within 2 s.\n',
  'app:AGENTS.md': '# shop\n\n- Commands: `pnpm -s build`, `pnpm -s test`.\n- The checkout lives in `src/checkout/`; change it\n  in small steps.\n',
  'app:context/product.md': '# Product\n\nAn example web shop: a catalogue, a cart and a checkout.\n',
  'app:context/terms.md': '# Terms\n\n- **Cart**: what a buyer has picked, before checkout.\n- **Order**: a paid cart.\n',
  'app:context/lessons.md': '---\nstale_after: 2027-03-01\n---\n# Lessons\n\n- Tests in `cart-total` need a fixed clock: totals depend on the tax rate of the day.\n',
  'app:context/decisions/SHOP-19-1.md': '# SHOP-19 · Remembered answer\n\n**Q.** Should prices show tax? **A.** Yes, always.\n',
  'shared:AGENTS.md': '# Factory control repo\n\nApps: **shop**.\n\n- Read `context/system-map.md` first.\n- Configuration is code; change it by pull request.\n',
  'shared:context/system-map.md': '# System map\n\n- **shop** is the only app; it talks to an example tax service.\n',
  'shared:context/glossary.md': '---\nstale_after: 2026-12-15\n---\n# Glossary\n\n- **SKU**: one product in one size and colour.\n- **Basket**: another word for the cart; use cart.\n',
  'shared:context/decisions/0001-prices-in-cents.md': '# 0001 · Prices in cents\n\n**Decision.** Every price is stored as a whole number of cents.\n',
}

/** How far behind each git file is, by `scope:path`. */
const BEHIND: Readonly<Record<string, number>> = { 'shared:context/glossary.md': 5, 'shared:context/system-map.md': 2, 'app:context/product.md': 4, 'app:context/terms.md': 4 }

/** The contextFile answer for one row, or null when the factory answers not-found (left out, or not listed). */
export function contextFileFor(input: Record<string, unknown>): ContextFileResponse | null {
  const row = typeof input.step === 'string'
    ? CONTEXT_ROWS.find(r => 'step' in r && r.step === input.step)
    : CONTEXT_ROWS.find(r => r.scope === input.scope && r.path === input.path && !('step' in r))
  if (!row || ((row as ContextFileRow).leftOut ?? 'no-room') !== 'no-room') return null
  const id = 'step' in row ? `step:${row.step}` : `${row.scope}:${row.path}`
  const body = CONTEXT_BODIES[id]
  if (body === undefined) return null
  if (row.kind === 'short') return { kind: 'short', scope: 'app', path: row.path, body, expiresAt: row.expiresAt, modifiedAt: row.modifiedAt }
  return {
    kind: row.kind, scope: row.scope, path: row.path, commit: row.scope === 'app' ? APP_COMMIT : SHARED_COMMIT, body, behind: BEHIND[id] ?? 0,
    ...('staleAfter' in row ? { staleAfter: row.staleAfter, overdue: row.overdue } : {}),
    ...('expiresAt' in row ? { expiresAt: row.expiresAt } : {}),
    modifiedAt: row.modifiedAt,
  }
}

/** The contextFiles answer for `q`, the way the factory searches: name first, then text with a one-line snippet. */
export function contextFilesFor(q: string | undefined): ContextFilesResponse {
  if (q === undefined) return CONTEXT_FILES
  const needle = q.toLowerCase()
  const files: ContextFileRow[] = []
  for (const r of CONTEXT_ROWS) {
    if (r.path.toLowerCase().includes(needle)) { files.push({ ...r, match: 'name' }); continue }
    if ('leftOut' in r) continue
    const body = CONTEXT_BODIES['step' in r ? `step:${r.step}` : `${r.scope}:${r.path}`] ?? ''
    const line = body.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).find(l => l.toLowerCase().includes(needle))
    if (line !== undefined) files.push({ ...r, match: 'text', snippet: line.slice(0, 160) })
  }
  return { ...CONTEXT_FILES, files }
}
