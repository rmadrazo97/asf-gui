import { useId } from 'react'

/** The A.S.F monogram: the letters on a violet to orange square. `title` names it; without one it is decoration. */
export function AsfLogo({ size = 36, title, className }: { size?: number; title?: string; className?: string }) {
  // Each logo needs its own gradient id: two on one page must not share one.
  const id = `asf-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={className} data-asf-logo
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a855f7" /><stop offset=".55" stopColor="#ec4899" /><stop offset="1" stopColor="#f97316" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id})`} />
      <rect x="1" y="1" width="38" height="19" rx="10" fill="#fff" opacity=".14" />
      <text x="20" y="25.5" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontWeight="800" fontSize="12.5" letterSpacing="-.2" fill="#fff">
        A<tspan fillOpacity=".6">.</tspan>S<tspan fillOpacity=".6">.</tspan>F
      </text>
    </svg>
  )
}
