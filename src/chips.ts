// Plain values shared by the Agents and Runs components.

/** Shown wherever the data gives no value, instead of sample data. */
export const NA = 'unavailable'

export const PILL: Record<string, string> = {
  created: 'p-mute', triaged: 'p-info', queued: 'p-mute', running: 'p-acc running', in_review: 'p-warn',
  merged: 'p-ok', failed: 'p-bad', cancelled: 'p-mute', waiting: 'p-warn', done: 'p-ok', idle: 'p-mute', scheduled: 'p-info',
}

/** A wait kind: "—" when not waiting, "unavailable" when the field is missing. */
export const waitLabel = (w: string | null | undefined) => (w === undefined ? NA : w === null ? '—' : w)
