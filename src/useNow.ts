import { useEffect, useState } from 'react'

/** The current time, ticking every `everyMs` (30 s by default), unless a fixed time is given (tests). */
export function useNow(fixed?: number, everyMs = 30_000): number {
  const [now, setNow] = useState(() => fixed ?? Date.now())
  useEffect(() => {
    if (fixed !== undefined) return
    const id = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(id)
  }, [fixed, everyMs])
  return fixed ?? now
}
