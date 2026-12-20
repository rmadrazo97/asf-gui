// Fixed lists and small helpers of the sidebar's app pages: they do not depend on the app or on any read.

/** Initials of a name or an address: up to two letters. */
export function initials(name: string): string {
  const words = name.split('@')[0].split(/[^A-Za-z0-9]+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
}
