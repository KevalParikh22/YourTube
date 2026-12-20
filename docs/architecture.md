# Architecture

Map of the codebase. The user guide is `docs/SETUP.md`.

## Folders

- **Project root:** Entry point shims (`dashboard.py`, `main.py`, `local_setup.py`), the main dependency manifest (`requirements.txt`), configuration, and local data files (`yt_kb.db`, `settings.json`, `taxonomy.json`).
- **`yourtube/<area>/`:** Application modules grouped by area (`core/` (storage, classifier, metrics, exporter, files, applog, parallel), `sources/` (extractor, enrich: reads YouTube), `ai/` (llm and the AI tasks: rating, summaries, knowledge, Ask, interests), `search/` (embedder, retrieval), `media/` (local and cloud transcription, slides, voice, local AI setup), `server/` (dashboard), `cli/` (main)). Every area folder is added to `sys.path` by entry points and tests.
- **`web/`:** Dashboard frontend: `web/index.html` (markup), `web/static/app.js` and `app.css` (the app, served no-cache), fonts and icon, `web/static/api.html` plus the pinned `swagger/` bundle for `/docs/api`. Everything under `/static/` goes through the `dashboard.STATIC` allow-list.
- **`yourtube/core/files.py`:** Settings → Storage: `usage()`, `backup()` / `restore()` (SQLite backup API; never settings.json), `clear(key)`, `save_export()` (every export is also kept in `exports/`).
- **`docs/openapi.json`:** OpenAPI 3.1 description of every `/api/` route; `tests/test_openapi.py` fails when a route is added without it.
- **`docs/`:** Documentation index (`docs/README.md`), setup guide (`docs/SETUP.md`), architecture map and the API description (`docs/openapi.json`).
- **`setup/`:** Everything for installing and running: setup and service scripts (`setup.sh`, `service.sh`, `setup.ps1`, `service.ps1`), optional dependency lists (`requirements-local.txt`, `requirements-nvidia.txt`) and the optional Docker files (`Dockerfile`, `Dockerfile.dockerignore`, `docker-compose.yml`; run with `docker compose -f setup/docker-compose.yml up -d`).
- **`tests/`:** `unittest` coverage by module; test setup redirects DB, taxonomy, and settings to temporary files (`tests/__init__.py`).

## Data flow

1. **Ingest:** The root `main.py` runs `yourtube/cli/main.py`, which calls `extractor.extract_playlist_metadata` (or dashboard sync routes through the same pipeline). `extractor.py` uses `yt-dlp` to read playlist metadata; private playlists and Watch Later can use browser or file cookies.
2. **Classify and persist:** `yourtube/core/classifier.py` applies taxonomy rules; `yourtube/core/storage.py` saves playlist/video state to SQLite. Missing source videos are flagged as removed and kept locally.
3. **Enrich and analyze:** `yourtube/sources/enrich.py` fetches descriptions, chapters, and captions; `yourtube/media/local_asr.py` optionally transcribes locally with Whisper; `yourtube/media/local_visual.py` reads slide frames. `yourtube/ai/ai_classifier.py` proposes category suggestions, while `yourtube/ai/rater.py` rates videos. `yourtube/ai/llm.py` provides configurable AI providers.
4. **Search and ask:** `yourtube/core/storage.py` maintains text search (SQLite FTS5) and transcript sources; `yourtube/search/embedder.py` builds meaning-based vector indexes; `yourtube/search/retrieval.py` retrieves matching material; `yourtube/ai/asker.py` answers with cited moments.
5. **Present and export:** `dashboard.py` (via `yourtube/server/dashboard.py`) serves the local API and `web/index.html`; `yourtube/core/metrics.py` and `yourtube/core/exporter.py` provide watch-time calculations and export formats (CSV, JSON, Markdown notes).

## Key modules

- **Root entry points:** `dashboard.py`, `main.py`, and `local_setup.py` are thin shims that insert the `yourtube/<area>/` folders onto `sys.path` and run the corresponding module via `runpy`.
- **`yourtube/cli/main.py`:** CLI and sync pipeline; options include browser/cookies, playlist listing, details, AI suggestions, and embedding.
- **`yourtube/server/dashboard.py`:** Local HTTP server, API handlers, and queued background jobs (`dashboard.Job`).
- **`yourtube/core/storage.py`:** SQLite schema/migrations and persistence for playlists, video details, transcripts, search, embeddings, Q&A, and libraries.
- **`yourtube/core/classifier.py`, `yourtube/sources/enrich.py`, `yourtube/media/local_asr.py`, `cloud_asr.py`, `local_visual.py`, `yourtube/ai/ai_classifier.py`, `rater.py`:** Categorization, metadata/caption fetching, local or cloud transcription and slide reading, AI category proposals, and ratings.
- **`yourtube/ai/llm.py`, `asker.py`, `summarizer.py`, `knowledge.py`, `yourtube/search/embedder.py`, `retrieval.py`:** AI provider configuration, question answering, summaries, knowledge pages, embedding and retrieval.
- **`yourtube/core/metrics.py`, `exporter.py`, `digest.py`, `sample_library.py`, `yourtube/media/voice.py`:** Watch-time metrics, exports, the weekly digest, the sample library, and voice recording transcription.

## Run and test

- Setup: `bash setup/setup.sh` (optionally `--local-ai`, `--service`); details in `docs/SETUP.md`.
- Dashboard: `.venv/bin/python dashboard.py` at `http://127.0.0.1:8765`.
- CLI sync: `.venv/bin/python main.py "<playlist URL | ID | WL>"`.
- Local AI setup: `.venv/bin/python local_setup.py`.
- Tests: `.venv/bin/python -m unittest`. `tests/test_live.py` is opt-in via `YTKB_LIVE=1`.
