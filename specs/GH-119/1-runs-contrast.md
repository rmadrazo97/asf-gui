# Runs list rows: theme tokens and 4.5:1 contrast in both themes

## Goal

In dark mode the Runs list rows show a light grey background with light text, and the time column cannot be read. Console users need rows that use the colour tokens and text that meets at least 4.5:1 contrast in both themes. This is part 1 of GH-119 and ships first. The theme switcher (part 2) builds on the same tokens.

Implement as specified in `specs/GH-119/1-runs-contrast.md`: read that file first and follow its Change, Decisions and Tests sections, not only these criteria.

## Today

- The Runs rows (`RunRow` in `src/AgentsRunsViews.tsx`) render `ItemRow` (`src/components/ItemRow.tsx`), which is a `<button>`. Tailwind runs without preflight (`src/tailwind.css`). The only button reset is scoped to `.inbox button` (`src/tailwind.css`, `@layer base`), and Home has that class (`src/components/Inbox.tsx`). Runs and Agents do not, so their row buttons keep the browser's default button background and border. In dark mode that background is light grey under light text.
- The row sets hover to `hover:bg-muted` (that is, `--sunk`) and selected to `bg-accent` (that is, `--accent-soft`), but it has no resting background token.
- The time column uses `text-faint` (that is, `--faint`). Computed from `src/styles.css`, `--faint` reaches about 3.1:1 on `--panel` in light mode and about 3.8:1 in dark mode. Both are below 4.5:1. The same token is used for `.sub`, `th` and other secondary text across the console.
- The state pills use tone-on-soft pairs (`.p-ok`, `.p-warn` and others in `src/styles.css`). The light pair `--warn` on `--warn-soft` comes out at about 4.4:1.
- The light pair `--ok` on `--ok-soft` is about 4.3:1 and also fails; both it and the warn pair must reach 4.5:1.
- Dark tokens are written twice in `src/styles.css`: once in the `prefers-color-scheme: dark` media block and once in `:root[data-theme="dark"]`.

## Change

- `ItemRow` sets its own resting state with tokens: background `--panel` (the surface token, `bg-card`), no default button border apart from its divider, and inherited font and colour. It no longer depends on a `.inbox` ancestor, so Home, Runs and Agents rows look the same. Hover uses `--sunk` and selected uses `--accent-soft`, both as tokens.
- The token values in `src/styles.css` (`--faint` first, plus any tone or soft pair that fails) are adjusted so that every text/background pair a Runs row can show reaches at least 4.5:1 in both themes. A row shows these texts: title, sentence, key tag, origin tag, state pill, app badge and time. They sit on these backgrounds: rest, hover, selected, and a tag's or pill's own background. The fix changes token values rather than adding row-only colours, so other screens that use `--faint` also gain contrast.
- The two copies of the dark tokens must stay identical. A test checks this, so the media block and the `data-theme` block cannot drift apart.
- The rows do not change layout, sizes or markup attributes (`data-row`, `data-time` and the others stay).
- Files likely to change: `src/components/ItemRow.tsx`, `src/styles.css`, possibly `src/tailwind.css`, plus a new test such as `src/contrast.test.ts` with a small contrast helper.

## Decisions

- **Fix at the token level, not per row.** The brief asks for tokens, and `--faint` fails everywhere it is used. Raising it once fixes the time column and the other secondary text with it.
- **The row owns its button reset.** The bug comes from a reset that only applies under `.inbox`. Putting the reset on the component fixes Runs and Agents and keeps Home unchanged.
- **Contrast is computed from the CSS file in a unit test.** The test uses the WCAG relative-luminance formula on the hex values parsed from `src/styles.css`, read the way `src/metrics.test.ts` already reads it. jsdom does not compute colours, so a computed check is the only reliable test.
- The faint text keeps a visibly lighter tone than `--muted` where contrast allows, so the visual hierarchy stays.
- No API data is read or changed: the change is presentation only.

## Out of scope

- The theme switcher, the light theme redesign and the pre-paint script (part 2).
- Rail and detail panel layout (parts 3 and 4).
- Contrast of screens other than Runs beyond what the shared token change brings.

## Acceptance criteria

- In both themes, Runs list rows (including the time column, hover and selected states) use theme tokens, and every text/background pair meets at least 4.5:1 contrast.
- Runs rows have no browser-default button background or border in either theme; the resting row background is the surface token.
- A test computes the contrast of every Runs row text/background token pair in both themes from styles.css and fails below 4.5:1.

## Tests

- New `src/contrast.test.ts`: parse the light (`:root`) and dark (`:root[data-theme="dark"]`) token sets from `src/styles.css`. For each text token used in a Runs row (`--fg`, `--muted`, `--faint`, each pill tone) and each background it can sit on (`--panel`, `--sunk`, `--accent-soft`, the pill's soft token), assert contrast is at least 4.5. Also assert that the media-query dark block equals the `data-theme` dark block.
- `src/components/ItemRow.test.tsx`: the row carries the surface, hover and selected token classes. The selected row has `aria-current="true"`, as today.
- `pnpm test`, `pnpm build` and `pnpm lint` stay green.

## Risks

- Raising `--faint` and the tone tokens changes the look of every screen slightly. The reviewer should check Home, Metrics and Config in both themes.
- The CSS parser in the test is simple. If `styles.css` changes how tokens are declared, the test must still find them, and it should fail loudly if it cannot find a token.
