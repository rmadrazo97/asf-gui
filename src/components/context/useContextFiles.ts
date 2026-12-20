import { useEffect, useState } from 'react'
import type { ContextFileInput, ContextFileResponse, ContextFileRow, ContextFilesResponse } from '../../api.ts'
import { fileInput, rowId } from '../../contextFiles.ts'
import { contextQuery, readContextFile, readContextFiles, timed, type ContextRead } from '../../live.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The list is read again this often while the screen is shown (each read walks git logs, so not every 15 s). */
export const CONTEXT_REFRESH_MS = 60_000
/** A search is sent this long after the last key. */
export const SEARCH_DEBOUNCE_MS = 250

export type FilesState =
  | { state: 'loading' }
  /** `q`: the search this answer is for (undefined: the whole list); `stale`: a later read failed. */
  | { state: 'ok'; data: ContextFilesResponse; q: string | undefined; stale?: boolean }
  | { state: 'off' } | { state: 'not-found' } | { state: 'failed' } | { state: 'unreachable' }

/**
 * The app's context files, read at once, again when the (debounced) search changes, and every CONTEXT_REFRESH_MS.
 * A read for an older search is aborted, so an answer never lands under a newer search. A failed read keeps the last
 * answer, marked stale. While `enabled` is false (offline) nothing is read; what was never read is unreachable.
 */
export function useContextFiles(app: string, search: string, enabled: boolean, f: Fetch): FilesState {
  const [got, setGot] = useState<FilesState>({ state: 'loading' })
  const [q, setQ] = useState(() => contextQuery(search))
  useEffect(() => {
    const next = contextQuery(search)
    if (next === q) return
    const id = setTimeout(() => setQ(next), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [search, q])
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    let id: ReturnType<typeof setInterval> | undefined
    const run = () => {
      void timed<ContextRead<ContextFilesResponse>>(s => readContextFiles(app, q ?? '', f, s), ctl.signal, { state: 'failed' }).then(r => {
        if (ctl.signal.aborted) return
        // A factory without the action is not asked again until the search, the app or the link changes.
        if (r.state === 'off') clearInterval(id)
        setGot(prev => r.state === 'ok' ? { state: 'ok', data: r.data, q }
          : r.state === 'failed' && prev.state === 'ok' ? { ...prev, stale: true } : r)
      })
    }
    id = setInterval(run, CONTEXT_REFRESH_MS)
    run()
    return () => { clearInterval(id); ctl.abort() }
  }, [app, q, enabled, f])
  if (!enabled && got.state !== 'ok') return got.state === 'off' ? got : { state: 'unreachable' }
  return got
}

export type FileState =
  | { state: 'loading' } | { state: 'ok'; data: ContextFileResponse } | { state: 'not-found' } | { state: 'failed' } | { state: 'off' }

/**
 * One open file's text: read when it is opened, and again when the commit its repo was listed at changes. A row that
 * the factory left out (and that does not open anyway) is never asked for.
 */
export function useContextFile(app: string, row: ContextFileRow | null, commit: string | null, enabled: boolean, f: Fetch): FileState {
  const [got, setGot] = useState<{ id: string; read: FileState } | null>(null)
  const id = row ? rowId(row) : null
  // What to send, as a string, so a list read that changes the row's other fields does not read the file again.
  const input = row && (row.leftOut === undefined || row.leftOut === 'no-room') ? JSON.stringify(fileInput(app, row)) : null
  useEffect(() => {
    if (!input || !id || !enabled) return
    const ctl = new AbortController()
    void timed<ContextRead<ContextFileResponse>>(s => readContextFile(JSON.parse(input) as ContextFileInput, f, s), ctl.signal, { state: 'failed' }).then(r => {
      if (!ctl.signal.aborted) setGot({ id, read: r })
    })
    return () => ctl.abort()
  }, [input, id, commit, enabled, f])
  // A file read again (its repo moved) keeps showing its last text until the new one comes.
  if (!id || !input) return { state: 'loading' }
  return got?.id === id ? got.read : enabled ? { state: 'loading' } : { state: 'failed' }
}
