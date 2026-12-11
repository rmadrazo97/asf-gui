import { useEffect, useState } from 'react'

/** The current time, ticking every 30 s, unless a fixed time is given (tests). */
export function useNow(fixed?: number): number {
  const [now, setNow] = useState(() => fixed ?? Date.now())
  useEffect(() => {
    if (fixed !== undefined) return
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [fixed])
  return fixed ?? now
}
