// The Inbox's small glyphs, drawn as in the approved mock (lucide's 24-unit grid, round caps), for the few marks lucide
// has no exact match for: a question in a speech box, the filled state marks of the filters, and the Catch up cards.
import type { ReactNode, SVGProps } from 'react'

const Glyph = ({ children, size = 15, ...props }: Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> & { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{children}</svg>
)
type P = Omit<SVGProps<SVGSVGElement>, 'children' | 'width' | 'height'> & { size?: number }

/** Waiting on you: a question in a speech box. */
export const AskGlyph = (p: P) => <Glyph {...p}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M9.5 9a2.5 2.5 0 1 1 3 2.4c-.6.2-.5.6-.5 1.1M12 15h.01" /></Glyph>
/** A brief or an agent's request to accept: a ticked box. */
export const AcceptGlyph = (p: P) => <Glyph {...p}><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></Glyph>
/** A pull request to review. */
export const ReviewGlyph = (p: P) => <Glyph {...p}><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M6 8.5V21M18 15.5V9a3 3 0 0 0-3-3h-4" /></Glyph>
/** Failed: a warning triangle. */
export const FailGlyph = (p: P) => <Glyph {...p}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></Glyph>
/** Blocked: a square. */
export const BlockGlyph = (p: P) => <Glyph {...p}><rect x="5" y="5" width="14" height="14" rx="2" /></Glyph>
/** Done: a tick. */
export const DoneGlyph = (p: P) => <Glyph {...p}><path d="M20 6 9 17l-5-5" /></Glyph>
/** The Working filter: a quarter-filled circle. */
export const ActiveGlyph = (p: P) => <Glyph {...p}><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 9 9h-9z" fill="currentColor" /></Glyph>
/** The Done filter: a ticked circle. */
export const CompleteGlyph = (p: P) => <Glyph {...p}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Glyph>
/** The Blocked filter: a filled square. */
export const BlockedGlyph = (p: P) => <Glyph {...p}><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" /></Glyph>
/** The Failed filter: a filled triangle. */
export const FailedGlyph = (p: P) => <Glyph {...p}><path d="M12 3 2 20h20z" fill="currentColor" /></Glyph>
/** Catch up: a stack of cards. */
export const DeckGlyph = (p: P) => <Glyph {...p}><rect x="6" y="4" width="13" height="16" rx="2.5" /><path d="M3 7v11a2 2 0 0 0 2 2h9" opacity=".5" /></Glyph>
/** An expiry: a clock. */
export const ClockGlyph = (p: P) => <Glyph {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Glyph>
