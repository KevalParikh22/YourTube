# Application modules

This folder holds YourTube's application code, grouped by area. Each area folder is added to `sys.path` by the entry points (`dashboard.py`, `main.py`, `local_setup.py`) and by the tests, so modules import each other by bare name (`import storage`). The folders are not packages.

| Folder | What is in it |
|---|---|
| `core/` | Data and pipeline: `storage` (SQLite), `classifier` (keyword categories), `metrics` (watch time), `exporter`, `files` (backups and exports), `applog` (logging), `parallel` (split work between two workers) |
| `sources/` | Reads YouTube: `extractor` (playlists, yt-dlp), `enrich` (video details and captions) |
| `ai/` | AI providers and tasks: `llm` (providers, prices, usage), `ai_classifier`, `rater`, `summarizer`, `knowledge`, `asker` (Ask), `interests_ai` |
| `search/` | Meaning search: `embedder` (vector index), `retrieval` |
| `media/` | Local and cloud transcription and slides: `local_asr`, `cloud_asr`, `local_visual`, `voice`, `local_setup` (local AI check and models) |
| `server/` | `dashboard`: the local web server, API and job queue |
| `cli/` | `main`: the command-line pipeline |

Paths derived from `__file__` use the repo root (three folders up from a module here), so data files stay in the root of the repo.
