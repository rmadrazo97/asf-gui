# Theme switcher in the rail footer: Light, Dark, System, no flash

## Goal

Console users need to pick a theme and keep it, without the page flashing the wrong theme on load. A small menu in the rail footer offers Light, Dark and System, each with an icon and a label. System follows the OS setting. The light theme is reviewed as a design of its own and checked for contrast, like the dark one. This is part 2 of GH-119 and builds on the tokens from part 1.

Implement as specified in `specs/GH-119/2-theme-switcher.md`: read that file first and follow its Change, Decisions and Tests sections, not only these criteria.

## Today

- The status strip has a plain "Theme" button (`toggleTheme` in `Console`, `src/App.tsx`). It flips `data-theme` on `<html>` between light and dark, never stores the choice, and has no System option.
- With no `data-theme` set, `src/styles.css` follows `prefers-color-scheme` through a media block. The first paint therefore follows the OS, and a toggled choice is lost on reload.
- `index.html` has no script before the app bundle. The rail footer (`.rail-foot` in `src/App.tsx`) shows only the version links.
- Since GH-109 the rail footer also has a "Signed in as" element (`.rail-signed-in`, `src/App.tsx`), and `.rail-foot` renders only when `d.versions` is non-empty.

## Change

- **Theme module** (new, for example `src/theme.ts`): pure helpers.
  - `readTheme` and `saveTheme` wrap localStorage in try/catch: blocked storage reads as `system` and a failed write keeps the in-memory choice.
  - `readTheme()` returns `'light' | 'dark' | 'system'` from localStorage key `asf-console.theme`. A missing or unknown value is `'system'`.
  - `saveTheme(choice)` stores the choice.
  - `resolveTheme(choice, prefersDark)` returns `'light' | 'dark'`.
  - `applyTheme(choice)` sets `document.documentElement.dataset.theme` to the resolved value and `dataset.themeChoice` to the choice.
- **Pre-paint script**: a small inline, synchronous script in `index.html`'s `<head>`, before the stylesheet and the module script. It reads the same key, resolves System with `matchMedia('(prefers-color-scheme: dark)')`, and sets `data-theme` before the first paint. It is wrapped in try/catch, so blocked storage falls back to System. The key name and resolution rules match `src/theme.ts`, and a test checks this.
- **Theme menu** (new component, for example `src/components/ThemeMenu.tsx`) in the rail footer, above the versions.
  - The menu renders whether or not the API reports versions, so it never disappears when the API is offline: render it outside the `d.versions?.length` condition, above the versions and the signed-in element.
  - The trigger is a button with an icon of the current choice, a visible label, and an `aria-label` that names the current theme (for example "Theme: System").
  - It opens a menu with three items: Light (sun icon), Dark (moon icon) and System (monitor icon), each with an icon and a text label. The current choice is marked with `aria-checked` on `menuitemradio`.
  - Keyboard: Enter or Space opens the menu, arrow keys move, Enter picks, and Escape closes and returns focus to the trigger. A click outside closes the menu.
  - Picking a theme saves it and applies it at once.
  - Icons come from `lucide-react`, which is already a dependency.
- **System mode**: while System is chosen, a `change` listener on the `prefers-color-scheme` media query re-applies the theme. Picking Light or Dark removes the listener.
- **Strip button removed**: the old "Theme" button and `toggleTheme` in `src/App.tsx` go, so there is one control.
- **Light theme**: the light token set in `src/styles.css` is reviewed as its own design rather than as an inverse of dark. It keeps the part 1 contrast floor and extends the contrast test to the menu's own pairs: label on the menu surface, and hover and checked states.
- **Shared rules**:
  - A visible focus ring on the trigger and the items (the existing `:focus-visible` token ring).
  - Targets of at least 24 px by 24 px.
  - Any open or close animation uses only opacity or transform, and is turned off under `prefers-reduced-motion: reduce`.
  - No CSS transition on colours when the theme changes.
- Files likely to change: `index.html`, `src/App.tsx`, `src/styles.css`, and new `src/theme.ts`, `src/components/ThemeMenu.tsx` and tests.

## Decisions

- **The storage key is `asf-console.theme`**, with the values `light`, `dark` and `system`. The prefix avoids clashes with other apps on the same loopback origin. Rail state (part 3) uses the same prefix.
- **An inline script in `index.html` is the only way to apply the theme before the first paint.** The bundle loads as a module, after parsing. The server sends no Content-Security-Policy today, so an inline script is allowed. If one is added later, the script needs a hash.
- **Default is System.** It matches today's behaviour for a user who never toggled.
- **No new dependency.** The menu is hand-built with ARIA menu roles, and the app already has `lucide-react` for the icons.
- No API data is read: the change is presentation only.

## Out of scope

- Collapsing the rail. In collapsed mode the menu trigger shows its icon only; that layout belongs to part 3.
- Per-screen themes, accent colour choice or high-contrast mode.

## Acceptance criteria

- The theme menu in the rail footer offers Light, Dark and System, each with an icon and a label. The choice persists across reloads.
- With System selected, the theme follows prefers-color-scheme and updates when the OS setting changes. A saved theme loads with no flash of the other theme.
- The old strip Theme button is removed; the rail footer menu is the only theme control.
- New interactive controls have visible focus rings, targets of at least 24 px, and labels on icon-only buttons. Animations change only transform or opacity and are turned off under prefers-reduced-motion.
- Tests cover theme persistence and System mode, and contrast of the Runs row tokens and the theme menu in both themes.

## Tests

- `src/theme.test.ts`:
  - `readTheme` defaults to `system` and ignores unknown values.
  - `saveTheme` followed by `readTheme` round-trips the choice.
  - `resolveTheme` covers all six combinations of choice and OS preference.
  - With System chosen and a stubbed `matchMedia`, firing `change` flips `data-theme`.
  - With Light chosen, firing `change` does nothing.
- Pre-paint test: read `index.html` as text, take the inline script, and check that it is in `<head>` before any stylesheet or module script. Run it with a stubbed `localStorage` and `matchMedia`, and assert that `data-theme` is set for each stored value.
- `src/components/ThemeMenu.test.tsx`:
  - Three items with labels and icons.
  - `aria-checked` follows the choice.
  - Keyboard open, choose and Escape all work.
  - The choice is written to storage.
  - The trigger has an `aria-label`.
- Extend `src/contrast.test.ts` (from part 1) with the menu's pairs in both themes.
- `src/App.test.tsx`: the strip has no Theme button, and the rail footer has the menu.

## Risks

- If the inline script and `src/theme.ts` drift apart on the key or the rules, the page flashes. The test that checks both is the guard.
- Tests or code that rely on the old strip button break. Search for `theme-btn`.
