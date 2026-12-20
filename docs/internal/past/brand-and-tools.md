# Plan: A purposeful look, and a Tools page

**Order:** T8 first (the user's bug, independent), then T1, T2 (stop for the user's OK), T3–T6, T9/T10, T7 last.

**Goal:**
1. **The look.** YourTube looks like a calm study desk, not a video site and nothing like YouTube's red:
   - warm paper colours;
   - a serif for headings, a clean sans for everything else;
   - a deep ink-blue accent;
   - a new logo, icon and favicon;
   - one consistent page header on every page.
2. **The tools.** A new **Tools** page answers "how long is this playlist?" for any link, without adding it to the library:
   - several playlists at once;
   - a video range (for example 31–100);
   - watch time at 1x–2x;
   - a daily planner;
   - CSV export;
   - a comparison of playlists (overlap, unique time, already in your library).

**Branch:** feat/brand-and-tools. Build it in a worktree (`~/yourtube-wt-brand`, with a `.venv` symlink and .team, docs/plan, AGENTS.md and CLAUDE.md copied in). Never check it out in the main folder, because the service serves that folder.

**Out of scope:**
- The name stays YourTube.
- A public hosted website.
- Transcript or chapter tools.
- Changing page structure or features (Home, Library and the others keep what they do; only how they look changes).
- New dependencies.
- Fonts from the internet at run time: fonts are bundled, because the app is local-first and must work offline.

## Decisions (2026-10-31, from the user)
- **Direction:** "Calm study desk": a learning notebook, not a video app.
- **Name:** keep YourTube, and deliberately avoid YouTube red and a lone red play button.
- **Tools** live in the dashboard (a Tools page), not on a public site.
- **Which tools:** the length calculator (multi-playlist, range, speeds, planner, export) plus Compare playlists.
- **The user sees the new look before it spreads:** after T2, stop and show a before/after of Home and Library at desktop and phone width; T3–T4 start only on the user's OK.

## Changes during the build
- **No `.page-head` markup** (T2, told the user): every page already had one header pattern (`.eyebrow` + `h1.display` with `<em>` + `p.lede`); T2 restyled it (serif title) instead of adding new markup to 14 views. The review's `.page-head` finding is this decision, not a bug.
- Compare is a table in the Combined card (review fix).

## Design notes

### A. Static files (T1, `dashboard.py`)
- New `STATIC` allow-list, like `DOWNLOADS`, mapping name to (path, content type):
  - `inter.woff2` (font/woff2);
  - `source-serif-4.woff2` (font/woff2);
  - `icon.svg` (image/svg+xml);
  - `OFL.txt` (text/plain).

  The files live in `web/static/`.
- `GET /static/<name>` serves only names in `STATIC` (404 otherwise; no path joins from user input), with `Cache-Control: public, max-age=604800`.
  - It sits behind the same token check as everything else; the cookie is sent with font and icon requests.
- `GET /favicon.ico` → 302 to `/static/icon.svg`.
  - This route is exempt from the token check, like the token help page, so the tab shows the icon even before sign-in.
  - Nothing else is exempt.
- **Tests:**
  - every allowed name serves with its type;
  - `/static/../settings.json`, `/static/x` and an encoded traversal give 404;
  - no token → 401 for `/static/*`.

### B. Brand foundation (T2, claude, `web/index.html`, `web/static/*`)
- **Fonts:** variable woff2, Latin subset, both OFL.
  - **Inter** for the UI and body.
  - **Source Serif 4** for page titles, the Home headline and Knowledge page text.
  - Source: the fontsource npm packages (`@fontsource-variable/inter`, `@fontsource-variable/source-serif-4`, file `files/*-latin-wght-normal.woff2`). Downloaded once at build time and committed with `OFL.txt`.
  - `@font-face` with `font-display: swap`.
  - `--sans: "Inter", system-ui, ...` and `--serif: "Source Serif 4", Georgia, serif`.
  - Numbers use `font-variant-numeric: tabular-nums` (already `.num`).
- **Colour tokens.** Same token names, so nothing else has to change. New values:

  | token | light | dark |
  |---|---|---|
  | `--bg` (paper) | `#f5f2ea` | `#14161a` |
  | `--raised` | `#fffdf8` | `#1b1e23` |
  | `--sunken` | `#ece8de` | `#22262c` |
  | `--line` / `--line-strong` | `#e3ddd0` / `#cfc7b6` | `#2a2e35` / `#3a3f48` |
  | `--ink` / `--ink-2` / `--ink-3` | `#1e2228` / `#4f5560` / `#6f7580` | `#e8e6e1` / `#b4b2ac` / `#9a9892` |
  | `--accent` (ink blue) | `#2e4a7d` | `#9db4e0` |
  | `--accent-ink` | `#ffffff` | `#10182a` |

  - The watch, skim, skip and done colours stay as they are (green, amber, grey). They must stay distinct from the accent.
  - Check contrast: body text ≥ 7:1, `--ink-3` and accent text ≥ 4.5:1 on `--bg` and `--raised`, in both themes.
- **Type scale:** 12.5 (meta), 13.5 (controls), 14.5 (body), 17 (section), 24 (page title, serif), 34 (Home headline, serif).
  - Line height is 1.55 for body text.
  - Body text goes from 14 to 14.5 px; check that tables and rows still fit.
- **Logo:** an SVG mark plus a wordmark.
  - **Mark:** a rounded square in `--accent` with a paper-coloured **bookmark ribbon** whose notch forms a small play triangle. It reads as "saved to learn", not "video".
  - **Wordmark:** "YourTube" in Source Serif 4 semibold. "Your" is in `--ink` and "Tube" in `--accent`.
  - The same mark is `web/static/icon.svg`, and it replaces the inline favicon. Keep an inline data-URI fallback only if the static route fails.
- **Page header component**, used on every page:
  ```html
  <header class="page-head"><div><h1 class="page-title">…</h1><p class="page-lede">…</p></div><div class="page-actions">…</div></header>
  ```
  - The title is serif 24 px.
  - The lede is one sentence, `--ink-2`, with a maximum width of 60ch.
  - Actions sit on the right and wrap under the title on a phone.
- **Surfaces:**
  - cards have a 12 px radius, a 1 px `--line` border, and no shadow (a 1 px shadow only on the drawer and pop-ups);
  - buttons keep their sizes; the primary button is `--accent`;
  - focus rings are 2 px `--accent` at 2 px offset (accessibility, every interactive element).
- **Deliverable for the user's OK:** screenshots of Home and Library, before and after, light and dark, desktop and 375 px. Then stop.

### C. Apply the look (T3, T4, `web/index.html`)
- Every view uses `.page-head`. The headings move into it; there are no duplicate headings.
- **Home:**
  - the headline "**29h 18m** left at 2× · done by **Dec 11**" is serif 34 px;
  - the sections are cards with the 17 px section title;
  - the empty state gets a one-line purpose and one action.
- **Library:**
  - rows keep their layout, with lighter dividers (`--line`);
  - the left rail uses the 12.5 px eyebrow style for group labels;
  - verdict chips are unchanged in colour.
- **Knowledge pages:** body text in serif 16 px with a maximum width of 68ch, for reading.
- **Empty states, everywhere:** one sentence on what the page is for, then the one next action. No paragraphs.
- No behaviour, data or route changes. `data-act`, `data-change` and ids stay as they are.

### D. Tools: server (T5, `tools.py` new, `dashboard.py`)
- `tools.read_links(links: list[str], browser: str | None) -> list[dict]`. For each link (at most 10, trimmed, empty ones dropped):
  - **Video link** (`extractor.video_id_from_url` finds an id and the link has no `list=`):
    - call `extractor.extract_video(id)`, anonymously;
    - return `{kind: "video", id, title, url, videos: [one video], unavailable: 0}`.
  - **Otherwise a playlist** (URL, ID, or `WL`):
    - call `extractor.extract_playlist_metadata(link, browser_cookies=browser)`;
    - return `{kind: "playlist", id, title, url, videos: [{video_id, title, channel, duration_seconds, position}], unavailable}`.
  - Per-link errors become `{link, error: "<clean message>"}` and never fail the whole request.
  - Every read takes `extractor.YT_LOCK` (already inside the extractor functions; check that).
- `POST /api/tools/length {links: [...], browser?}`:
  - runs synchronously, like `/api/ask` (a playlist read takes seconds);
  - 400 for more than 10 links or no valid link;
  - responds `{items: [...]}`;
  - **saves nothing**: no DB writes, no taxonomy, no settings.
- **Tests (extractor mocked):**
  - a mix of a video, a playlist and a bad link gives two items and one error;
  - more than 10 links → 400;
  - the DB row counts are unchanged after a call.

### E. Tools: page (T6, `web/index.html`)
- **Route:** `#/tools`.
  - The 6th top tab is "Tools": `TABS` gets `['tools','Tools']` after Categories.
  - Shortcut: `G then T`, in `SHORTCUTS`, the overlay and the Help table.
- **Page header:**
  - title "Playlist length";
  - lede: "Paste playlist or video links to see how long they take, without adding them to your library."
- **Input:**
  - a textarea, one link per line;
  - a "Use my YouTube sign-in for private playlists" checkbox, which sends `browser: 'auto'` (off by default);
  - a **Calculate** button with a busy state; while it runs, the button reads "Reading N links…".
- **Results, per item** (a card):
  - title (escaped), video count, unavailable count, total time;
  - **Range:** "From video [1] to [N]" numbers that recalculate live;
  - a speeds table, 1x, 1.25x, 1.5x, 1.75x and 2x, reusing the client's metric helpers (`fmt` duration functions already used by Home);
  - "N already in your library (Xh left)", from `S.data` by `video_id`;
  - buttons: **Export CSV** (client-side Blob: position, title, channel, duration, url) and **Add to library**, which calls the existing ingest endpoint the Playlists page uses, with the same body (playlists only).
- **Total card** (when 2+ items):
  - the sum across items, counting each video once;
  - the speeds table.
- **Daily planner** (one form row: minutes a day, days a week, speed):
  - "Done in N days · by <date>";
  - it reuses Home's finish calculation; no new formula.
- **Compare** (when 2+ playlists):
  - a table with one row per playlist: videos, total, shared with the others (count and time), only here (count and time);
  - "N videos appear in more than one playlist";
  - each row's "only here" can be exported to CSV.
- **Escaping:** all YouTube text goes through the existing escape helper.
- **State:** `S.tools` (links text, the checkbox, results, range per item, planner values). Nothing is persisted except the planner values in `store` (localStorage, in try/catch like `store`).

### F. Things that reset while you use them (T8, T9)
**The bug the user reported:** while a task runs, `updateJob()` (`web/index.html`, about line 1330) rebuilds the whole task box every second (`box.innerHTML = …`) and then forces `log.scrollTop = log.scrollHeight`. As a result:
- scrolling up to read an earlier line jumps back to the bottom within a second;
- a text selection in the log is lost each second.

**Fix (T8):**
- Before rebuilding, read the old `.log`: `atBottom = scrollHeight - scrollTop - clientHeight < 24`, and keep `scrollTop`.
- When the box shows the same task as before (`job.id` unchanged) and the `.log` exists, update only `log.textContent` and the head line. Don't rebuild the `<pre>`, so the selection survives.
- After the update, scroll to the bottom only when `atBottom` was true; otherwise restore the old `scrollTop`.
- While the user is scrolled up, show a small "Jump to latest ↓" button (`data-act="log-latest"`) over the log's bottom right. It scrolls to the bottom and goes back to following.

**The same kind of problem elsewhere (T9):** Claude walks through every page on the test server while a task runs, and lists anything that resets or jumps under the user:
- open `<details>` sections that close on re-render (for example the sync failure card's "See details");
- typed text or focus lost in inputs;
- scroll position reset on re-render or route change;
- layout jumps when banners or toasts appear;
- buttons that can be clicked twice;
- Categories says "71 unsorted" next to "Sort 0 unsorted videos with AI" (unsorted videos that already have a waiting suggestion are not counted; the label should say why);
- long titles that overflow (known: video rows at 375 px cut titles to a few words, in Library and Home);
- anything unusable at 375 px.

The list goes into this plan as T10 items, each with its cause and fix. The user picks which ones to fix.

## Tasks

### T8: Live log keeps your place (the user's bug)
- **worker:** agy
- **status:** done
- **depends on:** none (independent; build first)
- **files:** `web/index.html` (`updateJob`, a small CSS rule for the jump button, the `log-latest` handler)
- **steps:** Design notes F, "Fix".
- **acceptance:**
  - [ ] with a running task, scroll the log up: it stays put while lines arrive
  - [ ] scroll back to the bottom: it follows again
  - [ ] "Jump to latest" shows only while scrolled up
  - [ ] a text selection in the log survives updates
  - [ ] the full suite passes
- **verify:** `.venv/bin/python -m unittest` and a manual check on the test server with a long task (sync or details)

### T9: Find more things that reset or jump
- **worker:** claude
- **status:** done
- **depends on:** T8
- **files:** this plan (adds T10 items); no code
- **steps:** Design notes F, "The same kind of problem elsewhere". Show the user the list; the user picks.
- **acceptance:** [ ] each item has the page, the steps to reproduce, the cause (function and line) and a one-line fix
- **verify:** none (no code)

### T10: Fix the picked items from T9
- **worker:** agy (fallback codex)
- **status:** done (all four, plus the user's request for a dark mode toggle in the top bar)
- **depends on:** T9 and the user's pick
- **files:** `web/index.html`
- **found by T9 (2026-10-31, on the test copy):**
  1. **A note being typed is lost** (data loss).
     - **Repro:** open a video, type in Notes, and a background task finishes. The notes box is rebuilt empty and the text is never saved.
     - **Cause:** `taskFinished()` → `load()` → `render()` rebuilds the open drawer; `saveNotes` only runs on `focusout`, which does not fire when the box is removed.
     - **Fix:** at the start of `taskFinished` (and of `load` generally), if `#d-notes` holds unsaved text, call `saveNotes()` first.
  2. **Unsaved Categories edits are wiped.**
     - **Repro:** edit keywords or a category name, or start an "Add category" row, without saving; a background task finishes, and the edits vanish.
     - **Cause:** the same full re-render; the taxonomy form lives only in the DOM.
     - **Fix:** in `taskFinished`, when the route is `categories` and the form differs from the saved taxonomy (`collectTax()` against `S.data.taxonomy`), skip the re-render of the view: refresh the data and the job box only, and show a toast "Updated in the background: Save and re-sort to see it". Keep the user's edits.
  3. **"71 unsorted" next to "Sort 0 unsorted videos with AI"** (Categories).
     - **Cause:** the button counts only unsorted videos without a waiting suggestion.
     - **Fix:** when the count is 0 but unsorted > 0, the button reads "All unsorted videos have suggestions" and links to "Review N suggestions".
  4. **Video rows at 375 px cut titles to a few words** (Library, Home).
     - **Cause:** the row grid (circle, 72 px thumbnail, text, time) leaves the title about 140 px.
     - **Fix:** at ≤640 px let the title wrap to 2 lines (`-webkit-line-clamp: 2`), and move the time under the meta line.
- **checked and fine:**
  - Search, Ask and About you keep typed text across a re-render;
  - Library and Categories keep the scroll position;
  - the Home "Time by category" section keeps its open/closed state;
  - the task log (fixed in T8).

### T1: Static files route
- **worker:** agy
- **status:** done
- **files:** `dashboard.py`, `tests/test_dashboard.py`, `web/static/` (placeholder `icon.svg` so the test can serve it; T2 replaces it)
- **steps:** Design notes A.
- **acceptance:**
  - [ ] only allow-listed names are served, with type and cache headers
  - [ ] traversal and unknown names → 404; no token → 401
  - [ ] `/favicon.ico` redirects without a token
  - [ ] the full suite passes
- **verify:** `.venv/bin/python -m unittest`

### T2: Brand foundation (fonts, colours, type, logo, page header)
- **worker:** claude
- **status:** done
- **depends on:** T1
- **files:** `web/index.html` (`:root` tokens, `@font-face`, base type, `.logo`, `.page-head`, focus rings, favicon link), `web/static/{inter.woff2, source-serif-4.woff2, OFL.txt, icon.svg}`
- **steps:** Design notes B. Apply `.page-head` to Home and Library only (as the sample).
- **acceptance:**
  - [ ] fonts load from `/static` and nothing is requested from another host (network panel)
  - [ ] contrast checks pass in both themes
  - [ ] the logo and favicon show in the tab and top bar
  - [ ] before/after screenshots sent to the user
  - [ ] **STOP: the user's OK before T3**
- **verify:** `.venv/bin/python -m unittest` and the test server on a copy of the library

### T3: Apply the look: Home, Library, Knowledge
- **worker:** codex
- **status:** done
- **depends on:** T2 and the user's OK
- **files:** `web/index.html`
- **steps:** Design notes C for `viewHome`, the Library view and rail, the Knowledge list and page, and the video drawer.
- **acceptance:**
  - [ ] every one of these views uses `.page-head`
  - [ ] no `data-act`, `data-change` or id changed (grep the diff)
  - [ ] empty states are one sentence plus one action
  - [ ] desktop and 375 px, light and dark
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T4: Apply the look: Playlists, Categories, Settings, Help, Search, Ask
- **worker:** codex
- **status:** done
- **depends on:** T3
- **files:** `web/index.html`
- **steps:** Design notes C for the remaining views and the Ask pop-up.
- **acceptance:** as T3, for these views.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T5: Tools: server
- **worker:** agy
- **status:** done
- **depends on:** T1 (can run in parallel with T2–T4: different files)
- **files:** `tools.py` (new), `dashboard.py`, `tests/test_tools.py` (new)
- **steps:** Design notes D.
- **acceptance:**
  - [ ] mixed links give items plus per-link errors
  - [ ] 10-link cap
  - [ ] no DB writes (row counts unchanged)
  - [ ] private playlists only with `browser`
- **verify:** `.venv/bin/python -m unittest`

### T6: Tools: page
- **worker:** codex
- **status:** done
- **depends on:** T4, T5
- **files:** `web/index.html`
- **steps:** Design notes E.
- **acceptance:**
  - [ ] one public playlist and one video calculate
  - [ ] the range recalculates live
  - [ ] the speeds table matches Home's maths
  - [ ] the planner gives a date
  - [ ] Compare shows the overlap for two playlists sharing videos
  - [ ] "already in your library" counts
  - [ ] Export CSV opens in a spreadsheet
  - [ ] Add to library goes through the normal sync
  - [ ] all text escaped
  - [ ] phone width
- **verify:** `.venv/bin/python -m unittest` and a manual check on the test server

### T7: Docs and check
- **worker:** claude
- **status:** done
- **depends on:** T1–T6
- **files:**
  - `docs/SETUP.md`: a Tools section, the `G then T` shortcut, and a fonts licence note;
  - `docs/internal/future/MANUAL-TESTS.md`: new session S16 (look in both themes, Tools with a real private playlist);
  - `README.md`: a screenshot line, if it names pages;
  - CLAUDE.md (local).
- **steps:** A full pass at desktop and 375 px, light and dark; Tools with a public playlist, a private one, a video and a bad link.
- **verify:** `.venv/bin/python -m unittest`
