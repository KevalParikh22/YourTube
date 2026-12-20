# Plan: Finished playlists free their space; less code

**Goal (user, 2026-11-01):**
1. **Remove the Tools page** (playlist length): Home already covers it, and other sites do it.
2. **A finished playlist can be cleaned up:** first **Archive** (frees the heavy data, keeps what matters), then on an archived playlist **Remove completely**. Only when the user clicks.
3. **Remove code that isn't needed;** stop over-engineering.
4. Knowledge: untouched until the user has tried it.

**Branch:** feat/cleanup-and-trim, worktree `~/yourtube-wt-trim`.

## Facts (measured 2026-11-01 on the real library, read-only)
- `yt_kb.db` is 113 MB for 277 videos: meaning-index vectors 35 MB, transcripts 7 MB, search pieces 7 MB plus their FTS index.
- `media_cache/` holds 82 MB of leftovers from tasks cut off by a restart (it should be empty between tasks).
- SQLite never shrinks the file by itself: deleted rows only free space after `VACUUM`.
- Dead code scan: `exporter.generate_youtube_watch_queue_urls` (+ its single-URL helper if only used there), `storage.rebuild_search_index`, `storage.summarized_ids` (each used only by tests), `goSearch` in app.js, `.tri-reason` in app.css; stale "Triage" texts in `rater.py` (3) and the "Plan page" hint in app.js. About 60 lines.

## Design notes

### A. Remove Tools (T1)
Delete `yourtube/tools.py`, `POST /api/tools/length` and its OpenAPI entry, `tests/test_tools.py` and the Tools tests in `tests/test_dashboard.py`, `viewTools` and every `tools*` function, `S.tools`, the `#/tools` tab and route, the `G T` shortcut, the Tools CSS, SETUP rows, CLAUDE.md lines. `#/tools` redirects to Home (old bookmarks).

### B. Archive a finished playlist (T3 server, T4 UI)
- **Ready to archive:** every active video in the playlist is done (`completed` or `skipped`).
- **Which videos lose data:** only videos whose every source is archived or this playlist. A video also in another, unfinished playlist keeps everything.
- **Kept:** the video row (title, channel, duration, status, notes, category), `video_details` (description, chapters, upload date: small), `video_ratings`, `video_summaries`, the search pieces of kinds `title`, `notes`, `summary`.
- **Deleted:** `transcript_segments` (both sources), `visual_segments`, `media_jobs`, search pieces of kinds `transcript`, `description`, `chapter`, `slide`; then orphaned `embedding_cache` rows are pruned (reuse the existing prune), and `frames/<id>/` folders are deleted.
- **Marked:** new column `videos.archived INTEGER DEFAULT 0` (migration in `init_db`), and `playlists.archived_at TIMESTAMP`.
- **Nothing refetches an archived video:** `videos_needing_details`, `videos_needing_asr`, the visual queue and `videos_for_rating` skip `archived = 1`. If the user sets an archived video back to unwatched, `archived` goes to 0 and its `video_details` row is deleted so details are fetched again (one line in `update_videos`).
- **Free the space:** after deleting, run `VACUUM` (needs no open transaction; it takes a few seconds on 100 MB). The job prints the size before and after.
- **API:** `GET /api/playlists/archive?id=` → `{ready, videos, keeps_data: <shared videos>, frees_bytes (estimate)}`; `POST /api/playlists/archive {id}` → job kind `archive`, lane youtube (it holds the DB), refused unless ready. Add both to `docs/openapi.json`.
- A later sync of an archived playlist works as today; new videos are normal videos, and `archived_at` is cleared when the playlist gets unfinished videos again.
- **Remove completely** is the existing **Remove** (`storage.remove_playlist`); it gains a `VACUUM` at the end so the space really comes back.

### C. Playlists page (T4)
- Row of a finished, not archived playlist: a line "All watched" and the button **Archive** (title: "Keeps titles, status, notes, ratings and summaries; deletes transcripts, slide pictures and search data to free about N MB. Nothing changes on YouTube.").
- Confirm: "Archive “X”? N videos keep their title, status, notes, rating and summary. Their transcripts, slide pictures and search index are deleted (about N MB). They leave Search and Ask. Nothing changes on YouTube."
- Row of an archived playlist: "Archived <date>" and **Remove completely** (the existing Remove dialog). The Check for new videos button stays.
- Settings → Storage shows the new size after a refresh (no change needed).

### D. Leftovers in media_cache (T2)
At dashboard start (nothing can be running then), delete files directly in `media_cache/` and in `media_cache/asr/`, `media_cache/visual/`, `media_cache/voice/` (not folders, never anything outside `media_cache`). Log the size freed. Test with a temp `YTKB_DATA_DIR`.

### E. Dead code (T2)
Delete the items listed under Facts with their tests; fix the stale Triage/Plan texts ("Review them in the Library").

## Tasks

### T1: Remove the Tools page
- **worker:** codex
- **status:** todo
- **files:** `yourtube/tools.py` (delete), `yourtube/server/dashboard.py`, `docs/openapi.json`, `tests/test_tools.py` (delete), `tests/test_dashboard.py`, `web/static/app.js`, `web/static/app.css`, `docs/SETUP.md`
- **steps:** Design notes A.
- **acceptance:** no `tools`/`Tools` page code left (grep `viewTools`, `/api/tools`, `S.tools`); `#/tools` opens Home; suite passes.
- **verify:** `.venv/bin/python -m unittest`

### T2: Dead code and media_cache leftovers
- **worker:** agy
- **status:** todo
- **files:** `yourtube/core/exporter.py`, `yourtube/core/storage.py`, `yourtube/ai/rater.py`, `yourtube/server/dashboard.py` (startup clean), `web/static/app.js`, `web/static/app.css`, tests that used the removed functions, `tests/test_dashboard.py` (startup clean test)
- **steps:** Design notes D and E.
- **verify:** `.venv/bin/python -m unittest`

### T3: Archive, server
- **worker:** claude
- **status:** todo
- **depends on:** T1, T2
- **files:** `yourtube/core/storage.py`, `yourtube/server/dashboard.py`, `docs/openapi.json`, `tests/test_storage.py`, `tests/test_dashboard.py`
- **steps:** Design notes B.
- **acceptance:** tests: not ready → refused; shared video keeps its transcript; kept data survives; vectors pruned; DB file shrinks after VACUUM; archived videos are not queued for details/ASR/slides/rating; unwatching restores fetching.
- **verify:** `.venv/bin/python -m unittest`

### T4: Archive and Remove completely on the Playlists page
- **worker:** codex
- **status:** todo
- **depends on:** T3
- **files:** `web/static/app.js`
- **steps:** Design notes C.
- **verify:** `.venv/bin/python -m unittest` and the test copy

### T5: Docs and check
- **worker:** claude
- **status:** todo
- **depends on:** T1–T4
- **files:** `docs/SETUP.md` (Everyday use: Archive / Remove completely; files table), CLAUDE.md (local)
- **steps:** on a copy of the library: mark one playlist all watched, archive, check size before/after, Search/Ask no longer show it, notes kept; Remove completely.
- **verify:** `.venv/bin/python -m unittest`
