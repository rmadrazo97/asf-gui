import { useId } from 'react'

/**
 * The factory's mark (public/favicon.svg is the same mark on a white tile). Its dark parts are `currentColor`, so it takes
 * the foreground of wherever it sits: light on the dark sidebar, dark on a light page. It is wider than tall and is
 * centred in a `size` square. `title` names it; without one it is decoration (next to the word "Factory").
 */
export function AsfLogo({ size = 36, title, className }: { size?: number; title?: string; className?: string }) {
  // Each logo needs its own gradient id: two on one page must not share one.
  const id = `asf-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
  return (
    <svg viewBox="371 586 1190 760" width={size} height={size} className={className} data-asf-logo
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="1000" y1="0" x2="1490" y2="0">
          <stop offset="0" stopColor="#5146E5" /><stop offset="0.45" stopColor="#2E2878" /><stop offset="1" stopColor="currentColor" />
        </linearGradient>
      </defs>
      <circle cx="503" cy="710" r="121" fill="currentColor" />
      <rect x="382" y="877" width="242" height="466" rx="121" fill="currentColor" />
      <circle cx="790" cy="821" r="121" fill="#5146E5" />
      <circle cx="790" cy="1110" r="121" fill="#5146E5" />
      <path fill={`url(#${id})`} d="M1040 845C1062 845 1082 850 1100 858C1132 870 1162 862 1200 837C1236 813 1256 795 1292 795H1488A62 62 0 0 1 1550 857V1075A62 62 0 0 1 1488 1137H1292C1256 1137 1236 1119 1200 1095C1162 1070 1132 1062 1100 1074C1082 1082 1062 1087 1040 1087A121 121 0 0 1 1040 845Z" />
    </svg>
  )
}
