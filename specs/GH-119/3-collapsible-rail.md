# Collapsible side rail with tooltips, shortcut and a narrow-screen drawer

## Goal

Console users want more room for the work area. The side rail can collapse to icons only and expand again. The toggle sits at the bottom of the rail, and Cmd/Ctrl+B also toggles it. The choice survives a reload. Below 1024 px wide, the rail becomes an overlay drawer opened from a menu button. This is part 3 of GH-119.

Implement as specified in `specs/GH-119/3-collapsible-rail.md`: read that file first and follow its Change, Decisions and Tests sections, not only these criteria.

## Today

- The rail is a fixed 232 px column (`.shell` and `.rail` in `src/styles.css`; markup in `Console`, `src/App.tsx`). It holds the brand, the nav links from `RAIL` (`src/nav.ts`) with icons from `ICONS`, the Home needs-you count, and the rail footer. After part 2, the footer also holds the theme menu.
- Below 760 px the rail turns into a horizontal scrolling tab bar (the `max-width: 760px` block in `src/styles.css`). There is no collapse, no shortcut, no tooltip and no drawer.

## Change

- **Collapse state**: a hook (for example `useRail` in new `src/rail.ts`) keeps `collapsed: boolean` in localStorage key `asf-console.rail`, with the values `collapsed` and `expanded`. The default is expanded. The shell gets `data-rail="collapsed|expanded"`, and the CSS narrows the rail to an icon column of about 56 px, hiding labels, brand text and version text.
- **Toggle**: a button at the bottom of the rail with `aria-label` "Collapse sidebar" or "Expand sidebar", and `aria-expanded` matching the state. It has an icon (for example lucide `PanelLeftClose` or `PanelLeftOpen`).
- **Shortcut**: a window `keydown` listener toggles the rail on `b` with `metaKey` (macOS) or `ctrlKey` (others), and calls `preventDefault`. It does nothing while focus is in an input, a textarea, a select or an editable element, the same guard `ItemDetailPanel` uses for Escape.
- **Tooltips**: while collapsed, each nav link keeps its accessible name through `aria-label`. On hover or keyboard focus it shows a tooltip with the screen's name, positioned to the right of the icon. The tooltip has `role="tooltip"` and is linked with `aria-describedby`, and Escape hides it. The theme menu trigger and the versions follow the same rule. The Home needs-you count stays visible as a small badge on the icon.
  - The tooltip is visual only (`aria-hidden="true"`, no `aria-describedby`) so screen readers announce the link name once, through its `aria-label`.
- **Signed-in element** (from GH-109, `.rail-signed-in`): hidden when the rail is collapsed, with the email shown as the tooltip of a user icon; shown in full in the drawer.
- **Narrow screens (below 1024 px)**:
  - The rail is hidden from the layout.
  - The status strip gets a menu button at its start, with `aria-label` "Open navigation", `aria-expanded`, and `aria-controls` pointing to the rail.
  - It opens the full, expanded rail as an overlay drawer from the left, over a scrim.
  - Escape, a click on the scrim, a click on a nav link, or the drawer's close button closes the drawer, and focus returns to the menu button.
  - Focus moves into the drawer when it opens and stays there while it is open.
  - The saved collapse state does not apply to the drawer and is kept for wide screens.
  - Cmd/Ctrl+B opens and closes the drawer at this width.
  - This replaces the current tab bar below 760 px.
- **Shared rules**:
  - Visible focus rings (the existing `:focus-visible` ring).
  - Targets of at least 24 px by 24 px.
  - Labels on every icon-only button.
  - The drawer slides with `transform` and the scrim fades with `opacity`.
  - The rail width changes at once rather than animating `width`.
  - All motion is turned off under `prefers-reduced-motion: reduce`.
- Files likely to change: `src/App.tsx`, `src/styles.css`, and new `src/rail.ts` and tests. The viewport query can use `matchMedia('(max-width: 1023px)')`.

## Decisions

- **The width switch is not animated.** The brief allows only transform and opacity animations, and animating `width` would break that rule. The labels can fade with opacity.
- **The storage key is `asf-console.rail`.** It uses the same prefix as the theme key from part 2.
- **The drawer replaces the tab bar below 760 px.** One narrow-screen pattern is simpler, and the brief sets the breakpoint at 1024 px.
- **The tooltip is hand-built with CSS and ARIA, with no new dependency.** Mouse hover and keyboard focus both show it.
- **The shortcut is skipped in text fields.** That way Cmd/Ctrl+B inside a field is not taken away from the user.
- No API data is read: the change is presentation only.

## Out of scope

- The theme menu itself (part 2), apart from fitting it into the collapsed rail.
- Detail panel width (part 4).
- Changing the rail's entries or order.

## Acceptance criteria

- Rail toggle collapses the rail to icons and expands it again, has an aria-label, responds to Cmd/Ctrl+B, and the state survives a reload via localStorage.
- When the rail is collapsed, hovering or focusing a rail icon shows a tooltip with its name.
- Below 1024 px viewport width the rail is hidden and a labelled menu button opens it as an overlay drawer.
- New interactive controls have visible focus rings, targets of at least 24 px, and labels on icon-only buttons. Animations change only transform or opacity and are turned off under prefers-reduced-motion.
- Tests cover rail persistence and shortcut.

## Tests

- `src/rail.test.ts(x)`:
  - Defaults to expanded.
  - The toggle flips `data-rail` and `aria-label`, and writes `asf-console.rail`.
  - A remount reads the saved state back.
  - Ctrl+B and Meta+B toggle the rail.
  - B pressed while an input has focus does not toggle it.
- `src/App.test.tsx`:
  - When collapsed, focusing a nav link shows a `role="tooltip"` with its name.
  - With `matchMedia('(max-width: 1023px)')` stubbed to match, the menu button with its `aria-label` is present, opening it shows the drawer with `aria-expanded="true"`, and Escape closes it and returns focus.
- A CSS check, reading the file as `src/metrics.test.ts` does: the rail and drawer rules animate only `transform` or `opacity`, and a `prefers-reduced-motion` block turns them off.

## Risks

- The focus trap and the scrim click handling are easy to get wrong. The reviewer should try the drawer with keyboard only.
- Cmd+B can clash with browser bookmark shortcuts in some browsers. `preventDefault` handles this in most of them.
- Existing tests that read the 760 px tab-bar layout may need updates.
