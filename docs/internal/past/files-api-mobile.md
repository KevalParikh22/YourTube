# Plan: Your files, API docs, phone and installable app

**Goal:**
1. **Your files.** Settings → **Storage** shows what YourTube keeps on this computer and how big it is, and lets the user:
   - back up the library now;
   - restore a backup;
   - clear caches;
   - find, download again or delete earlier exports.
2. **API docs.** A Swagger page inside the dashboard (`#/settings/api` link → `/docs/api`). It describes every endpoint, runs offline, and sits behind the same access token. A test fails when the code and the docs disagree.
3. **Phone.** Every page and dialog works at 375 px (for whenever the dashboard is opened on a small screen).
4. **Mobile options doc.** A researched document on whether and how YourTube can be used on a phone: a remote for the home computer, a real phone app with an on-device model (for example Gemma on a 6 GB phone), or hosted. It ends in a recommendation. Installing as an app is decided from this doc, not built now.
0. **The log stops jumping** (the user's bug, still present after T8 of the last plan): first task.
5. **Code tidy.** `web/index.html` (3,500 lines) is split into page, styles and script files.
6. **The Sync button.** It explains itself.

**Branch:** feat/files-api-mobile. Build it in a worktree (`~/yourtube-wt-files`). Parallel workers get their own worktree (a failed attempt stashes the whole tree).

**Out of scope:**
- **Moving the Python modules into a package** (`yourtube/`). AGENTS.md keeps one small top-level module per stage, and the move would break `scripts/setup.sh`, `service.sh`, Docker, the systemd unit and every command in SETUP.md for no user-visible gain. Say so to the user, and revisit only on request.
- Automatic scheduled backups.
- Changing the data folder from the UI (`YTKB_DATA_DIR` stays an environment setting; Storage shows the path and links to the guide).
- **Installable app (PWA) on the computer:** dropped. The user: an install that only works on the desktop, not on the phone, is not worth it. It comes back only if the mobile doc recommends it.
- Opening the dashboard to the home network: not built; the mobile doc covers it as one option.

## Decisions (2026-10-31, from the user)
- **File management** = your data files in the app, plus code organisation, plus exported files.
- **API docs** = a Swagger page in the app.
- **Mobile** = a full phone pass now. Whether to install as an app, or to make a real phone app (possibly with an on-device model such as Gemma on a 6 GB phone), is decided after a research doc (T9). Hosting stays local unless the doc says otherwise.
- **The log bug** (2026-10-31): "when I scroll up while anything is running, it moves to the bottom". Reproduced (see Design notes 0).
- **Sync** stays (YouTube has no push; re-reading is how changes arrive), but it gets a clearer name.

## Design notes

### 0. Log follows this page's task (T0, claude)
- **Root cause, reproduced on the test copy:** `/api/job`'s top-level fields follow the **most recently started** task (`Job.snapshot`).
  - With two lanes busy (for example a details fetch and the automatic search-index update), the Playlists page's `updateJob()` sees `kind: "embed"`. That is not one of its kinds, so it empties the box: the log vanishes.
  - When the other task ends, the box is rebuilt for the details task with no old log, so `atBottom` defaults to true and it jumps to the bottom.
  - Any re-render (`taskFinished` → `render()`) also rebuilds the box and loses the place.
- **Fix in `updateJob()`:**
  - Pick the task to show from `job.lanes`: the newest **running** lane task whose `kind` is in this page's `myKinds`, with its own `id, kind, label, log, stopping`.
  - Only when none of this page's tasks is running, fall back to the top-level last task, as today.
  - Keep the reader's place per task in `S.logPos = {id, top, atBottom}`, updated on the log's scroll event. When the box is rebuilt for the same task id (after a re-render or the other task), restore from `S.logPos` instead of defaulting to the bottom.
- **Check:** start a details fetch, scroll its log up, start `POST /api/embed {rebuild:true}`. The details log stays visible and in place the whole time, and also when the embed finishes.

### A. Sync button (T1, `web/index.html`)
- On a synced playlist row, the button reads **Check for new videos**, with the title "Reads the playlist again: adds new videos, flags removed ones. Nothing changes on YouTube."
- The "Last synced" cell shows relative time ("2 h ago", "yesterday", or the date after 7 days), with the full date in `title`.
- A playlist that has never synced, or whose last sync failed, keeps **Sync**.

### B. Split index.html (T2, claude, scripted)
- Move the `<style>` body to `web/static/app.css` and the main `<script>` body to `web/static/app.js`, unchanged, byte for byte.
- `index.html` keeps the markup with `<link rel="stylesheet" href="/static/app.css">`, and `<script src="/static/app.js"></script>` exactly where the inline script was (end of body, no `defer`, so the execution order is the same).
- Add both to `dashboard.STATIC`, typed `text/css; charset=utf-8` and `text/javascript; charset=utf-8`, with **`Cache-Control: no-cache`** for these two (they change on update; fonts keep the 7-day cache). Today's `index.html` is read on every request; the same must stay true for app.js/app.css (no Python restart needed for UI changes).
- **Test:** `/` contains both tags; `/static/app.js` returns 200 with `no-cache`; the app boots (the existing test servers).
- Every later task edits `app.js` / `app.css`, never inline.

### C. Storage, server (T3 codex; T4 claude for restore) — new `files.py`
- `DATA_DIR = os.environ.get("YTKB_DATA_DIR") or ROOT`. Areas, as `[(key, label, path, kind)]`:

  | key | path | clearable |
  |---|---|---|
  | `db` | `storage.DB_PATH` (+ `-wal`, `-shm`) | no |
  | `frames` | `dashboard.FRAMES_DIR` | yes: removes slide pictures; their text stays |
  | `media` | `DATA_DIR/media_cache` | yes |
  | `logs` | `applog.LOG_DIR` | yes, except today's file |
  | `backups` | `DATA_DIR/backups` | per file |
  | `exports` | `DATA_DIR/exports` | per file |

- `usage() -> {data_dir, areas: [{key, label, bytes, files, clearable}], counts: {videos, transcripts (rows in transcript_segments), summaries, slides}}`. Sizes walk the folder (`os.scandir`, no symlinks followed).
- `backup(note="") -> name`:
  - writes `backups/yourtube-YYYYMMDD-HHMMSS.db` with the **SQLite online backup API** (`src.backup(dst)`), which is safe while the app runs;
  - also writes `taxonomy*.json` copies into a sibling folder `backups/yourtube-YYYYMMDD-HHMMSS/`;
  - **never copies `settings.json`** (API keys);
  - keeps the newest 10 automatic and manual backups, oldest first out; never deletes the safety backup that `restore` just made.
- `list_backups()` returns name, bytes, created, videos (read with `mode=ro`).
- `clear(key)` only for clearable areas, only inside that path (resolve `realpath`, refuse anything outside).
- **Exports kept:** every export endpoint (`/api/export`, `/api/export/markdown` GET and POST, `/api/export/knowledge`, `/api/export/ask`) also writes the same bytes to `exports/<stamp>-<safe name>` before replying.
  - `list_exports()` (newest first);
  - `GET /files/exports/<name>` serves one file (`^[\w.-]{1,120}$`, must exist inside `exports/`);
  - deletion goes through `POST /api/files/delete {area: "exports"|"backups", name}` with the same name rule.
- **Endpoints:**
  - `GET /api/files`: usage + backups + exports.
  - `POST /api/files/backup`: queues a job, kind `backup`, lane `local`.
  - `POST /api/files/clear {key}`.
  - `POST /api/files/delete {area, name}`.
  - `POST /api/files/restore {name}`: T4.
- **Restore (T4, claude):**
  1. refuses while any task runs;
  2. first makes a safety backup ("before-restore");
  3. copies the chosen backup into the live DB with the backup API in reverse (`backup_conn.backup(live_conn)`), under a lock that blocks other writes;
  4. restores the taxonomy files from its folder;
  5. runs `storage.init_db()` (migrations for older backups);
  6. bumps `storage.index_version`.

  The client then reloads. Tests: round-trip a temp DB (backup, change, restore gives the old rows); refuse while busy; settings.json is never touched.
- **Tests (T3):**
  - sizes;
  - the backup is a valid DB and omits settings;
  - pruning to 10;
  - clear refuses unknown keys and paths outside;
  - name rules (traversal, `..`, slashes → 400/404);
  - an export also lands in `exports/`.

### D. Storage page (T5, `app.js`)
- Settings sidebar gains **Storage** (after Sync and details).
- Sections:
  1. **On this computer:** the data folder path, then a table: area, size, files, and **Clear** where allowed (confirm text says what is lost).
  2. **Backups:** **Back up now**; a list (date, size, videos) with **Restore** (a confirm that names the date; makes a safety backup first) and **Delete**.
  3. **Exports:** a list (name, date, size) with **Download** and **Delete**.
- Sizes are human-readable (KB/MB/GB).

### E. API docs (T6 agy; T7 claude)
- **`docs/openapi.json`** (OpenAPI 3.1), hand-written, one entry per route in `dashboard.py`:
  - each with a summary;
  - parameters and request bodies with their real field names and types;
  - the main response shape;
  - the error shape `{error}`.
  - Security: a `cookie` scheme (`ytkb_token`) and a required header `X-YTKB: 1` on POSTs.
  - Tags: Library, Videos, Categories, AI, Ask, Search, Knowledge, Jobs, Local AI, Files, Tools, Export.
- `GET /api/openapi.json` serves it (token required).
- **Parity test (T6):**
  - collect every `"/api/..."` literal compared against `path` / `url.path` in `dashboard.py` (regex over the source);
  - assert the set equals the spec's paths (with method);
  - adding a route without documenting it fails the suite.
- **T7:**
  - bundle **swagger-ui-dist** (pinned exact version: `swagger-ui-bundle.js`, `swagger-ui.css`, its licence) into `web/static/swagger/`, served through the `STATIC` allow-list;
  - `GET /docs/api` is a small HTML page that loads them, with `requestInterceptor` adding `X-YTKB: 1` and the JSON content type;
  - the page has a banner: "Try it out runs against your real library."
  - A link sits in Settings → General → "API reference".

### F. Phone pass (T8, `app.css` / `app.js`)
At ≤640 px, on every route, plus the drawer, the Ask pop-up, dialogs and the shortcut overlay:
- **Tables** (Playlists, Time by category, AI by task, Knowledge list, Storage, Tools compare) become stacked cards: each row a card, with cell labels from `data-label` (set on `<td>`).
- **The video drawer** is full screen with a sticky close bar.
- **Touch:** targets ≥ 40 px (`.btn-sm`, `.btn-text`, chips, checkboxes with their labels).
- **No horizontal page scroll** on any route (a test script runs in the browser: `document.documentElement.scrollWidth <= innerWidth` for each route).
- Settings sidebar: already a scrolling strip; check it.
- **Acceptance:** screenshots of every route at 375 px, light and dark, reviewed by the orchestrator.

### G. (Dropped) Installable app on the computer: kept for reference if the mobile doc revives it
- **`web/static/manifest.webmanifest`:**
  - name "YourTube", short_name "YourTube", `start_url: "/#/home"`, `display: "standalone"`;
  - `background_color` and `theme_color` from the light tokens (`#f5f2ea`, `#2e4a7d`);
  - icons 192 and 512 PNG (rendered from `icon.svg`, plus a maskable variant with padding).
- **`GET /sw.js`** (root scope; the file lives at `web/static/sw.js`):
  - a service worker that caches the app shell (`/`, app.js, app.css, fonts, icons) **network-first**, so updates show at once;
  - it never caches `/api/*`, `/files/*`, `/frames/*` or `/docs/*`;
  - offline it shows the cached shell, with the existing "The local server isn't running" message.
- `<link rel="manifest">` and `<meta name="theme-color">` (light and dark).
- Register the worker only on `localhost`/`127.0.0.1` (a secure context).
- **Install:** Chrome/Edge on this computer offer "Install YourTube". Firefox desktop does not install web apps; it keeps working as a page.
- **Token:** the installed window shares the browser's cookies, so the access link is needed once, as now.

### H. Phone access over the home network: input for the mobile doc, not built
- **Risk:** the dashboard has no password beyond the token, and anyone on the network who gets the link can read and change the library.
- **Design** (for the decision, not built yet):
  - off by default;
  - Settings → Storage/General → "Open on my phone" starts listening on the LAN address as well;
  - the Host allow-list adds that address;
  - the token is still required;
  - it shows the link as a QR code;
  - it turns off on restart unless kept on.
- **The phone limit:** over plain `http://192.168…`, phones treat it as an insecure site, so it cannot be installed as an app there (only an "Add to Home screen" shortcut). A real phone app install would need HTTPS (for example Tailscale), which is a later decision.

## Tasks

### T0: The log stays where you are while other tasks run
- **worker:** claude
- **status:** done
- **depends on:** none (before T2; a one-function change)
- **files:** `web/index.html` (`updateJob`, the scroll handler)
- **steps:** Design notes 0.
- **acceptance:**
  - [ ] the reproduction in 0 passes on the test server with real tasks
  - [ ] T8's single-task behaviour still holds
- **verify:** `.venv/bin/python -m unittest` and the test server

### T2: Split index.html into page, styles and script
- **worker:** claude
- **status:** done
- **depends on:** none (first: every UI task builds on it)
- **files:** `web/index.html`, `web/static/app.css`, `web/static/app.js` (new), `dashboard.py` (`STATIC`, no-cache), `tests/test_dashboard.py`
- **steps:** Design notes B, done with a script so the moved code is byte-identical.
- **acceptance:**
  - [ ] the moved CSS and JS are identical to the old inline blocks (diff check)
  - [ ] the dashboard boots and every route renders on the test server
  - [ ] UI edits show without restarting Python
  - [ ] the full suite passes
- **verify:** `.venv/bin/python -m unittest` and the test server

### T1: The Sync button explains itself
- **worker:** agy
- **status:** done
- **depends on:** T2
- **files:** `web/static/app.js`
- **steps:** Design notes A.
- **acceptance:**
  - [ ] synced rows show "Check for new videos" and a relative time with the full date on hover
  - [ ] never-synced and failed rows still show Sync
- **verify:** `.venv/bin/python -m unittest`

### T3: Storage, server: sizes, backup, clear, saved exports
- **worker:** codex
- **status:** done
- **depends on:** T2 (parallel with T1 in its own worktree)
- **files:** `files.py` (new), `dashboard.py`, `tests/test_files.py` (new), `.gitignore` (`exports/`, `backups/`)
- **steps:** Design notes C, except restore.
- **acceptance:** the tests listed in C (T3); settings.json is never copied or touched.
- **verify:** `.venv/bin/python -m unittest`

### T4: Restore a backup
- **worker:** claude
- **status:** done
- **depends on:** T3
- **files:** `files.py`, `dashboard.py`, `tests/test_files.py`
- **steps:** Design notes C, "Restore".
- **acceptance:**
  - [ ] round-trip test
  - [ ] refuses while a task runs
  - [ ] the safety backup is made first and survives pruning
  - [ ] an older-schema backup migrates
- **verify:** `.venv/bin/python -m unittest`

### T5: Settings → Storage page
- **worker:** codex
- **status:** done
- **depends on:** T1, T4
- **files:** `web/static/app.js`, `web/static/app.css`
- **steps:** Design notes D.
- **acceptance:**
  - [ ] sizes match `du` roughly
  - [ ] back up, restore (on the test copy), clear media cache, download and delete an export all work
  - [ ] confirms name what is lost
  - [ ] all text escaped
- **verify:** `.venv/bin/python -m unittest` and the test server

### T6: OpenAPI spec and parity test
- **worker:** agy
- **status:** done
- **depends on:** T4 (all routes exist)
- **files:** `docs/openapi.json` (new), `dashboard.py` (`GET /api/openapi.json`), `tests/test_openapi.py` (new)
- **steps:** Design notes E (spec and test).
- **acceptance:**
  - [ ] every route documented with real fields
  - [ ] the parity test fails when a route is added without docs (prove it by temporarily adding one in the test)
  - [ ] the spec is valid JSON and OpenAPI 3.1 in shape
- **verify:** `.venv/bin/python -m unittest`

### T7: Swagger page
- **worker:** claude
- **status:** done
- **depends on:** T6
- **files:** `web/static/swagger/*` (bundled, pinned), `web/static/api.html` (new), `dashboard.py` (`/docs/api`, `STATIC`), `web/static/app.js` (the link)
- **steps:** Design notes E (page).
- **acceptance:**
  - [ ] the page loads offline (no other host in the network panel)
  - [ ] Try it out on `GET /api/state` and `POST /api/job/cancel` works with the header added
  - [ ] the token is required
- **verify:** `.venv/bin/python -m unittest` and the test server

### T8: Phone pass
- **worker:** codex
- **status:** done
- **depends on:** T5, T7
- **files:** `web/static/app.css`, `web/static/app.js` (`data-label` on table cells)
- **steps:** Design notes F.
- **acceptance:** as in F; the orchestrator reviews screenshots of every route at 375 px, light and dark.
- **verify:** `.venv/bin/python -m unittest` and screenshots

### T9: Mobile options document
- **worker:** claude (research with web search; no code)
- **status:** done
- **depends on:** none (can run any time)
- **files:** `docs/Mobile-options.md` (new)
- **steps:** Answer, with current facts and sources:
  1. **What a phone can run today.** Which on-device models fit a 6 GB phone (Gemma family sizes and quantisation, Google AI Edge / MediaPipe LLM Inference, llama.cpp / MLC), speed in tokens per second on mid-range Android and iPhone, and what that means for YourTube's tasks (sorting, rating, summaries, Ask). Also embedding and Whisper on the phone.
  2. **What YourTube needs that a phone may not allow:**
     - reading YouTube (yt-dlp is Python: Android via Termux or Chaquopy, not on iOS; the YouTube Data API cannot read Watch Later);
     - cookies for private playlists;
     - background work;
     - storage.
  3. **Three shapes, each with what works, the effort, the risks and the cost:**
     - (a) **phone as a remote** for the home computer: same app, reached over Tailscale or similar HTTPS; then a real home-screen app install works; local AI stays on the PC;
     - (b) **a real phone app with an on-device model:** a new codebase (Flutter or Kotlin), what can be reused, and what changes;
     - (c) **hosted** (a server or cloud): security, keys, YouTube blocking server IPs.
  4. **Where a PWA install fits**, and where it does not.
  5. **A recommendation** and the first step.
- **acceptance:**
  - [ ] every claim about models, speeds or platform limits cites a source with its date
  - [ ] clear "not possible" marks where they apply
  - [ ] shown to the user before any mobile build is planned
- **verify:** none (no code)

### T10: Docs and check
- **worker:** claude
- **status:** done
- **depends on:** T0–T8
- **files:**
  - `docs/SETUP.md`: Storage, backups and restore, exports folder, API reference, the files table in the configuration reference;
  - `docs/internal/future/MANUAL-TESTS.md`: S17;
  - `docs/architecture.md`: the files split;
  - CLAUDE.md (local).
- **verify:** `.venv/bin/python -m unittest`
