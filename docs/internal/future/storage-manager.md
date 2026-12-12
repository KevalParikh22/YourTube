# Storage manager: what fills the disk, and a developer view

**Status (2026-12-12):** T1–T4 done on the branch (T4: the developer data comes from `GET /api/files/developer` (tables, protection, can_open), not `/api/files/tables`; Docker is detected by `/.dockerenv`). Branch: `feat/storage-manager`.

**Problem:** Settings → Storage shows the database as one number. On a big library the database is the largest item (transcripts, the search index, embedding vectors), and there is no way to see which part, which playlist, or what is safe to drop. A developer also has no quick way to find where the files live.

**Not doing (decided 2026-12-11):**
- No file browser in the dashboard. The data folder holds `settings.json` (API keys) and `cookies*.txt`; a page that lists or serves arbitrary files is the easiest way to leak them, and the system file manager already does it.
- No SQL console, not even read-only queries typed by the user. Table names and row counts are enough.
- No "security settings". Developer mode only *shows* the protections that are on; it can't turn any off.

## What exists (reuse)

- `files.usage()` → `{data_dir, areas: [{key, label, bytes, files, clearable}], counts}`; `GET /api/files`; `viewStorage()` / `loadStorage()` in `web/static/app.js` (`SETTINGS_PAGES` entry `storage`).
- `storage.archive_plan(id)` → `frees_bytes` estimate; `storage.vacuum()` (runs after archive and remove today).
- `storage.prune_embeddings(model)` drops vectors of other models; `embedder.model_name(settings)` is the model in use.
- SQLite in the venv has the `dbstat` virtual table (checked 2026-12-11).

## Design

### Database breakdown (`files.db_breakdown()`)

Returns a list of groups, biggest first:

```python
[{"key": "transcripts", "label": "Transcripts", "bytes": int, "rows": int}, ...]
```

Groups (table → group):

| Group | Tables |
|---|---|
| `transcripts` | `transcript_segments` |
| `search` | `search_docs`, `search_index` and its FTS shadow tables (`search_index_%`) |
| `vectors` | `embedding_cache` |
| `slides` | `visual_segments` |
| `ai` | `video_ratings`, `video_summaries`, `topic_pages`, `courses`, `course_paths`, `ask_history`, `ai_usage`, `category_suggestions` |
| `library` | everything else (videos, playlists, details, activity…) |
| `free` | freelist pages (`PRAGMA freelist_count * page_size`): space SQLite keeps after deletes (shown only; Archive and Remove already compact) |

Bytes come from `SELECT name, SUM(pgsize) FROM dbstat GROUP BY name` (indexes count with their table: map by `sqlite_master.tbl_name`). If `dbstat` is missing (`sqlite3.OperationalError`), fall back to row counts only with `bytes: None` and the client shows "size unknown". Read-only; no lock beyond a normal read.

Also: `vectors_other_models` = bytes of `embedding_cache` rows whose `model != embedder.model_name(settings)` (`SUM(LENGTH(vector))`).

### Per-playlist size (`files.playlist_sizes()`)

`[{id, title, videos, bytes, archived}]` using the same estimate as `archive_plan` (transcript text × 2 + vectors + search text × 3) but counted for all of a playlist's videos, not just archivable ones. Shared videos count in each playlist that holds them (label: "shared videos count in each playlist"). One grouped query, not one per playlist.

### Actions (all through the `Job` queue, lane `local`)

- **Compact database: dropped (2026-12-12).** The real library had 0 free pages, and Archive and Remove already compact afterwards.
- **Drop vectors of other embedding models**: `POST /api/files/prune-vectors` → job `prune` runs `storage.prune_embeddings(model_name(settings))` then `vacuum()`. Button shown only when `vectors_other_models > 0`. Confirm dialog states the size and that switching back means re-indexing.
- Existing per-area Clear buttons stay as they are.

### Developer mode

- `settings["developer"]` (bool, default false), saved through `POST /api/ai/settings` like other General switches, exposed in `public_settings()`. Switch in Settings → General: "Developer mode: show file paths, table counts and protection status".
- When on, Settings → Storage gets a **Developer** card:
  - Data folder path and the path of each area (already in `usage()`; add `path` to each area dict). Paths of `settings.json` and cookie files are shown as paths only, never opened or served.
  - Table list: name, rows, bytes (from the same `dbstat` query; `GET /api/files/tables`, only answers when developer mode is on, else 404).
  - Protection status line (read-only): access token on/off, bound host, `X-YTKB` check on, number of API keys stored (count only), `local_only` on/off.
  - **Open data folder** button: `POST /api/files/open-folder` runs `xdg-open` / `open` / `explorer` on `DATA_DIR` with `subprocess.Popen` (no shell, fixed argument). Hidden and refused when running in Docker (`YTKB_DATA_DIR == "/data"`) or when the request's client address isn't 127.0.0.1 (a phone over Tailscale would open it on the computer, not the phone). Others get a **Copy path** button.

### UI (Settings → Storage)

Order: existing area table → **Inside the database** (bar per group with size and rows, "Free space: X") → **By playlist** (table, `.tbl-cards`, biggest first, link to the playlist's Archive) → **Developer** card (only in developer mode). Escape every title and path with `esc()`.

### API docs

Add every new route to `docs/openapi.json` (parity test): `GET /api/files/tables`, `POST /api/files/prune-vectors`, `/open-folder`. (Done in T2: the breakdown is part of `GET /api/files` as `database`, `playlists`, `other_vectors` instead of its own route.)

## Tasks

| Id | Title | Files | Worker |
|---|---|---|---|
| T1 ✓ | `db_breakdown`, `playlist_sizes`, `path` in `usage()` + tests | `yourtube/core/files.py`, `tests/test_files.py` | codex |
| T2 ✓ | `GET /api/files` adds `database`, `playlists`, `other_vectors`; `POST /api/files/prune-vectors` (job `prune`, lane local) + openapi | `yourtube/server/dashboard.py`, `docs/openapi.json`, `tests/test_dashboard.py` | claude |
| T3 ✓ | Storage page: Inside the database, By playlist, prune button (job text and storage refresh after `prune`/`archive`/`remove` already added in T2) | `web/static/app.js`, `web/static/app.css` | codex |
| T4 ✓ | Developer mode: setting, tables endpoint, protection line, open-folder (local only, not Docker) + tests, SETUP.md | `yourtube/ai/llm.py`, `yourtube/server/dashboard.py`, `web/static/app.js`, `docs/SETUP.md`, `docs/openapi.json` | claude |

### T1: Database breakdown and per-playlist sizes
- **role:** build
- **provider:** codex-cli
- **status:** done
- **depends on:** none
- **files:** `yourtube/core/files.py`, `tests/test_files.py`
- **steps:**
  1. In `files.py` add `GROUPS`: an ordered list of `(key, label, tables)` per the table in Design → Database breakdown. `search` matches `search_docs`, `search_index` and any table starting with `search_index_`. Anything not listed goes to `library`.
  2. Add `db_breakdown(db_path=None)` (default `storage.DB_PATH`). With `storage.get_connection`: map each `sqlite_master` object `name` to its `tbl_name` (so indexes count with their table), then `SELECT name, SUM(pgsize) FROM dbstat GROUP BY name`, sum bytes per group. Rows per group: `COUNT(*)` of each real table in the group (skip FTS shadow tables and `sqlite_%`). Add a `free` group: `PRAGMA freelist_count` × `PRAGMA page_size`, `rows: 0`. Return the list of `{key, label, bytes, rows}` sorted by `bytes` descending, `free` always last. On `sqlite3.OperationalError` from `dbstat`, return the same groups with `bytes: None`, rows still counted.
  3. Add `vectors_other_models(model, db_path=None)` → `SUM(LENGTH(vector))` of `embedding_cache` rows with `model != ?`, `0` when none.
  4. Add `playlist_sizes(db_path=None)` → `[{id, title, videos, bytes, archived}]` sorted by `bytes` descending, built with one grouped SQL query over `playlists` joined to `playlist_items` (`removed = 0`). `bytes` uses the `storage.archive_plan` estimate per video: `LENGTH(text)*2` of `transcript_segments` + `LENGTH(vector)` of `embedding_cache` joined via `search_docs.hash` for kinds `transcript`/`slide` + `LENGTH(text)*3` of `search_docs` kinds `transcript`/`slide`. Pre-aggregate each per `video_id` in CTEs, then sum per playlist. `archived` = `archived_at IS NOT NULL`.
  5. In `usage()`, add `"path": path` to each area dict. Nothing else in `usage()` changes.
  6. Tests in `tests/test_files.py` (reuse `FilesTest.setUp`; add a playlist, a playlist item, a `search_docs` row and an `embedding_cache` row as needed).
- **acceptance:**
  - [ ] `files.db_breakdown(db)` returns groups `transcripts, search, vectors, slides, ai, library` plus `free` last; `sum(bytes)` equals `PRAGMA page_count * page_size` of the same database exactly
  - [ ] with `dbstat` raising `sqlite3.OperationalError` (mock it), every group has `bytes is None` and `transcripts` still has `rows == 1`
  - [ ] `files.vectors_other_models("m1", db)` counts only rows with another model; returns `0` on an empty table
  - [ ] `files.playlist_sizes(db)` returns `[]` with no playlists; a playlist with no transcripts has `bytes == 0`; a video in two playlists counts in both; a removed item (`removed = 1`) is not counted
  - [ ] `files.usage()["areas"][0]["path"]` equals the database path
  - [ ] no other file changes; `storage.py` untouched
- **verify:** `.venv/bin/python -m unittest`

### T3: Storage page shows database parts, playlist sizes and the drop-old-vectors button
- **role:** build
- **provider:** codex-cli
- **status:** done
- **depends on:** T2
- **files:** `web/static/app.js`, `web/static/app.css`
- **steps:**
  1. In `viewStorage()` (web/static/app.js), right after the "On this computer" section, add a section `<section class="section card storage-card">` with heading `<h2 class="h">Inside the database</h2>`. Data: `data.database` (list of `{key, label, bytes, rows}`; the last item has key `free`).
     - One row per item except `free`: label, a bar, size, row count. The bar is `<div class="storage-bar"><span style="width:N%"></span></div>` where N is the item's bytes as a percentage of the largest item's bytes (round to 1 decimal; 0 when the largest is 0). Size uses `storageBytes()`. Rows show as e.g. `228,010 rows` using `Number(rows).toLocaleString()`.
     - If any item's `bytes` is null, show no bars and write "size unknown" instead of a size, and add `<p class="note">This SQLite build can't measure sizes; row counts only.</p>`.
     - Under the list: `<p class="note">Free space inside the file: X</p>` from the `free` item, only when its bytes is greater than 0.
     - When `data.other_vectors > 0`: a note `Vectors from embedding models you no longer use: X.` and a button `<button class="btn btn-sm" data-act="storage-prune" data-size="X">Drop old vectors</button>` (X = `storageBytes(data.other_vectors)`, escaped with `esc()`).
     - When `data.database` is missing or empty, leave the section out.
  2. After that, add a section with heading `<h2 class="h">By playlist</h2>`, a note `<p class="note">Transcripts, search pieces and vectors per playlist (estimate). A video in two playlists counts in both. Finished playlists can be archived on the Sources page to free this space.</p>`, and a table `<table class="tbl tbl-cards">` with columns Playlist, Videos, Size, Status. Rows from `data.playlists` in the order given. Each cell has a `data-label` like the other tables. Title through `esc()`, wrapped in `<a href="#/sources">`. Status is "Archived" when `archived` is true, otherwise empty. Empty list: one row `<tr><td colspan="4">No playlists yet.</td></tr>`.
  3. In the click handler, add `case 'storage-prune':` next to `case 'storage-clear':`. It asks `confirm('Drop ' + size + ' of vectors from embedding models you no longer use? If you switch back to one of them, its meaning index is built again.')`; on yes it calls `queued(await api('/api/files/prune-vectors', {}), 'Drop old vectors')` inside try/catch with `toast(err.message, true)` on error, the same way `storage-backup` does. Do not reload storage in the handler: the task-finished hook already clears `S.storage` for kind `prune`.
  4. In web/static/app.css next to `.storage-card` add `.storage-bar` (height 6px, background `var(--line)`, border-radius 3px, min-width 80px) and `.storage-bar span` (display block, height 100%, background `var(--accent)`, border-radius 3px). Use only existing CSS variables.
  5. Change nothing else. No new API calls; all data comes from the existing `S.storage`.
- **acceptance:**
  - [ ] `viewStorage()` output contains "Inside the database" and "By playlist" when `S.storage` has `database` and `playlists`
  - [ ] every playlist title and every label goes through `esc()`
  - [ ] with `other_vectors` equal to 0 there is no `storage-prune` button
  - [ ] with a null `bytes` the page shows "size unknown" and no `.storage-bar`
  - [ ] `case 'storage-prune'` posts to `/api/files/prune-vectors` only after `confirm()` returns true
  - [ ] only `web/static/app.js` and `web/static/app.css` change
- **verify:** `.venv/bin/python -m unittest`

**Verify:** `.venv/bin/python -m unittest`, then open `#/settings/storage` on the real library and check the numbers add up to the database size.

**Done when:** you can see which part of the database and which playlist use the most space, free it with Archive / Remove / prune, and (in developer mode) find every data file's path without opening a terminal.
