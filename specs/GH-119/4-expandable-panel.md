# Expandable item detail panel, with deep links to items

## Goal

Console users reading a long item (a diagram, a step timeline, questions) need more room. The item detail panel gets an expand button at its top right. The button widens the panel to the full content area and back, works from the keyboard, and reports `aria-expanded`. Deep links to items keep working whether the panel is expanded or not. This is part 4 of GH-119.

Implement as specified in `specs/GH-119/4-expandable-panel.md`: read that file first and follow its Change, Decisions and Tests sections, not only these criteria.

## Today

- `ItemDetailPanel` (`src/components/ItemDetailPanel.tsx`) is the shared panel on Home (`src/components/Inbox.tsx`), Runs and Agents (`Split` in `src/AgentsRunsViews.tsx`). It sits in `.inbox-split`, a two-column grid with a 460 px panel column that stacks below 900 px (`src/styles.css`). Its header has only a Close button.
- Routing is by screen only (`resolveView` in `src/nav.ts`; `useHashView` in `src/App.tsx`). The open item is component state: `opened` in Home and `openKey` in Runs and Agents. **No URL opens an item today.** The only way in is the `initialOpen` and `initial.open` props that tests use.

## Change

- **Expand button**: placed in the panel header next to Close, at the top right.
  - A `Button` with an icon (lucide `Maximize2`/`Minimize2`) and an `aria-label` of "Expand panel" or "Collapse panel".
  - `aria-expanded` matches the state, and `aria-controls` points to the panel.
  - It can be reached with Tab and works with Enter or Space.
  - It has a visible focus ring and a target of at least 24 px.
- **Expanded layout**: when expanded, the split container gets `data-panel-size="full"`. The list column is hidden and the panel spans the full content area (the whole `.page` width). The panel keeps its sticky header and its own scroll. Collapsing returns to the normal width. Escape still closes the panel, as today. Below 900 px the panel already takes the full width, so the button stays and only changes the state.
- **State**: the expanded flag lives with the split owner (`Home` and `Split`) and is passed to the panel as `expanded` and `onExpand` props. It stays set when a different item opens and resets when the panel is closed. It is not stored across reloads.
- **Item deep links** (minimal, new):
  - `#home/<KEY>`, `#runs/<KEY>` and `#agents/<KEY>` open that screen with the item's panel. `<KEY>` matches the factory key pattern, upper-case project letters, a hyphen and a number, as in `GH-12`.
  - `src/nav.ts` gains a `parseHash` that returns `{ view, item }`. `resolveView` keeps its behaviour for the screen part, so aliases and unknown hashes behave as before.
  - Opening or closing a row updates the hash with `history.replaceState`, so the current URL is always a working deep link and no history entry or `hashchange` scroll is added.
  - A deep link to a key that is not in the list leaves the panel closed. The list is shown, as for any unknown row.
  - Following a deep link while the panel is expanded keeps it expanded and shows the linked item.
- **Motion**: any change animation uses only opacity or transform and is turned off under `prefers-reduced-motion`. The grid column change itself is not animated.
- Files likely to change: `src/components/ItemDetailPanel.tsx`, `src/components/Inbox.tsx`, `src/AgentsRunsViews.tsx`, `src/nav.ts`, `src/App.tsx`, `src/styles.css`, and the matching tests.

## Decisions

- **Assumption: "deep links to items" means a URL that opens one item's panel.** No such URL exists today, so this part adds a minimal one in hash form, matching the console's routing. It is limited to the three screens that have a panel. The reviewer should confirm the `#<screen>/<KEY>` form.
- **The expanded state is not stored across reloads.** The brief asks for persistence only for the rail and the theme. A reload therefore opens the panel at normal width.
- **`replaceState` is used rather than setting `location.hash`.** This avoids the scroll-to-top in `useHashView` and keeps Back meaning "previous screen".
- **Close remains a separate button from Expand**, so each icon-only button has one action and one label.
- No API data is read. Item keys come from the existing `/v1/status` mapping.

## Out of scope

- A deep link to a needs-you row (Home's need rows keep opening only by click).
- Resizable or draggable panel widths.
- The rail and theme (parts 2 and 3).

## Acceptance criteria

- The detail panel expand button toggles between normal width and the full content area, can be reached and used by keyboard, and its aria-expanded value matches the state.
- Opening a deep link to an item still shows that item's detail panel, both before and after the panel is expanded.
- New interactive controls have visible focus rings, targets of at least 24 px, and labels on icon-only buttons. Animations change only transform or opacity and are turned off under prefers-reduced-motion.
- Tests cover panel toggle state.

## Tests

- `src/components/ItemDetailPanel.test.tsx`:
  - The expand button has an `aria-label` and `aria-expanded="false"`.
  - Clicking it, or pressing Enter on it after Tab focus, sets `aria-expanded="true"` and changes the label.
  - The split container shows `data-panel-size="full"`.
  - Toggling again restores both.
- `src/nav.test.ts`:
  - `parseHash('runs/GH-12')` returns `{ view: 'runs', item: 'GH-12' }`.
  - Aliases and unknown hashes resolve as before.
  - A malformed key gives `item: null`.
- `src/App.test.tsx` or `src/AgentsRunsViews.test.tsx`:
  - With `location.hash = '#runs/<key from the v1-live fixtures>'`, the panel for that key renders.
  - After the panel is expanded, dispatching a `hashchange` to another key's link shows that item's panel, still expanded.
  - Clicking a row writes the hash for that row.
- Fixtures come from `src/fixtures/v1-live.ts`, not invented shapes.

## Risks

- Writing the hash from row clicks interacts with `useHashView`. The reviewer should check that screen switches and the existing alias tests still pass.
- Hiding the list while expanded must not unmount the open-item state.
