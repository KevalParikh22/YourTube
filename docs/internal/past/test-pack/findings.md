# Test pack findings, merged (2026-11-01)

126 screens: every page and dialog at 375 / 768 / 1280 px, light and dark, on a copy of the library.
Reviewed independently by codex (7 findings) and agy (4 findings); every item below was checked against the screenshots by Claude.

| # | Issue | Severity | Found by | Where | Fix |
|---|---|---|---|---|---|
| 1 | **Tablet width scrolls sideways on every page**: the page is 838 px wide on a 768 px screen, with a blank strip on the right | high | codex, checks (agy called it a false alarm; the screenshots prove it) | all pages, 768 px | header tabs and gaps don't fit between 641 and ~900 px: let the header wrap (as on phones) up to the width where it fits |
| 2 | **Watch / Skim / Skip badges are hard to read** (contrast below the accessibility minimum) | medium | both, axe | Home, Library, video panel; light and dark | darker text colours for `.vb-watch/.vb-skim/.vb-skip` in both themes |
| 3 | **Settings dropdowns have no programmatic name**: screen readers can't tell what they are | medium | both, axe (critical) | Settings: General, AI by task, Local AI | link each label to its select (`for`/`id` or `aria-label`) |
| 4 | **Status circles (26 px) are too small to tap** on a phone | medium | both | Home, Library rows, 375 px | 40 px tap area at ≤640 px (the circle can stay 26 px inside) |
| 5 | **Floating Ask button covers content** (a duration on Home, model actions on Local AI) | medium | codex, confirmed on Home 768 | phone and tablet | bottom padding on the page equal to the button's height |
| 6 | **Video panel top bar crowded**: "117 of 277" wraps onto three lines, the links wrap unevenly | low | agy | video panel, 1280 px | keep the position on one line (`white-space: nowrap`), shorter link labels |
| 7 | **Field and button side by side have different heights** (34 vs 40 px) | low | codex, checks | Local AI (model name + Download), Playlists (library name + Create), 375 px | give inputs the same minimum height as buttons at ≤640 px |
| 8 | **Phone menu hides Home** when another tab is active, with no hint there is more to the left | low | codex | all pages except Home, 375 px | fade on the left too when scrolled |
| 9 | **The "i" info buttons are 18 px**, too small to tap | low | codex | Playlists, Categories, 375 px | larger tap area at ≤640 px |

**False alarms (both agreed):** clipped `.tip-text` (deliberately hidden text for screen readers), ellipsised titles and category chips, overlaps reported inside clickable video rows.

**Not found:** console errors (0 on all 126 screens), failed requests, broken empty states.

**Fix plan:** items 1–9 are all CSS plus a few attributes in app.js: one task for codex, then the pack is captured again and compared before/after.
