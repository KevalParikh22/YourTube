# Plan: A tidy repo and a proper README

**Goal (user, 2026-11-01):** the root folder has 27 Python modules mixed with config. Organise the code, and make the GitHub repo explain the project professionally: why it exists, what it does, how to install and use it.

**Branch:** feat/repo-tidy, built in the worktree `~/yourtube-wt-tidy`. Never check it out in the main folder (the dashboard service serves that folder).

**Hard constraints:**
- Every command people already use keeps working unchanged: `.venv/bin/python dashboard.py`, `main.py`, `local_setup.py`, `scripts/setup.sh`, `scripts/service.sh`, the systemd unit / LaunchAgent, `Dockerfile`, `docker compose`, and every command in `docs/SETUP.md`.
- **The data files stay where they are**: `yt_kb.db`, `settings.json`, `taxonomy*.json`, `cookies*.txt`, `logs/`, `frames/`, `media_cache/`, `backups/`, `exports/`, `reports/` remain in the repo root (or `YTKB_DATA_DIR`). Moving code must not move any data path.
- No new dependencies. No behaviour change. Tests must pass unchanged apart from import setup.

## Design notes

### A. Code into `yourtube/` (T1)
- Move every application module from the root into `yourtube/` with `git mv` (history kept): ai_classifier, applog, asker, classifier, cloud_asr, dashboard, embedder, enrich, exporter, extractor, files, interests_ai, knowledge, llm, local_asr, local_setup, local_visual, main, metrics, parallel, rater, retrieval, storage, summarizer, tools, voice.
- **Imports stay bare** (`import storage`, `mock.patch("llm.make_completer")`): `yourtube/` is put first on `sys.path`. This keeps every module, test and mock string working with no rewrite. `yourtube/__init__.py` is NOT added (it is a folder of modules, not a package import), and `yourtube/README.md` says so in two lines.
- **Root entry points stay, as thin shims** (each ~6 lines): `dashboard.py`, `main.py`, `local_setup.py`:
  ```python
  #!/usr/bin/env python3
  """Entry point; the code lives in yourtube/ (see yourtube/README.md)."""
  import os, runpy, sys
  sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "yourtube"))
  runpy.run_module("dashboard", run_name="__main__")
  ```
  Keep the executable bit where the original had it.
- **Paths: the most important part.** Every module that derives a folder from `__file__` (today: applog, classifier, cloud_asr, dashboard, files, llm, local_asr, local_visual, storage) must now use the **repo root = parent of `yourtube/`**, so data, `web/`, `docs/`, `scripts/` and `requirements*.txt` resolve exactly as before. Add one helper in the module with the fewest dependencies or repeat `os.path.dirname(os.path.dirname(os.path.abspath(__file__)))`; match the existing style.
- `tests/__init__.py` inserts `yourtube/` on `sys.path` first. `spikes/` scripts that import app modules (common.py, answer_eval.py, embed_eval.py) get the same `sys.path` line.
- `dashboard.DOWNLOADS`, `STATIC_DIR`, `WEB_DIR`, the OpenAPI path, and `tests/test_openapi.py` (reads `dashboard.py` source for the parity regex: point it at `yourtube/server/dashboard.py`) must all keep working.
- Dockerfile: unchanged if it copies `.` and runs `dashboard.py`; check.
- **Checks the worker runs:** full `unittest`; `grep -n "__file__" yourtube/*.py` and justify each; `python dashboard.py --help`, `python main.py --help`, `python local_setup.py --help` from the root.

### B. README and repo docs (T2)
`README.md` rewritten as the project's front page (concise, professional, no marketing fluff, no emojis), sections in order:
1. **YourTube**: one-line description; 3-sentence "why": a long Watch Later backlog nobody can see the size of, nothing that sorts or judges it, and everything should stay on your own computer.
2. **What it does**: short feature list grouped as Library (playlists incl. private and Watch Later via browser sign-in, one deduplicated library, multiple libraries, watch time at 1x to 2x, never changes YouTube), Understand (transcripts, local transcription, slide reading, search by words and by meaning), Decide (AI Watch/Skim/Skip ratings with reasons and parts worth watching, summaries, knowledge pages, Ask with cited moments), Tools (playlist length calculator, compare playlists), Your data (backups, restore, exports, Markdown notes for Obsidian, API reference).
3. **Privacy and AI**: local first (Ollama, Whisper), optional cloud AIs (Claude, Gemini, OpenAI, Groq, OpenAI-compatible), keys stay in settings.json, AI only suggests.
4. **Install**: Linux/macOS `bash scripts/setup.sh` (+ `--local-ai`, `--service`), Windows `scripts/setup.ps1`, Docker; requirements (Python 3.10+, ffmpeg, optional NVIDIA/AMD/Apple GPU). Link `docs/SETUP.md` for everything else. Commands copied exactly from SETUP.md.
5. **Quick start**: open the dashboard link, add a playlist, sync, rate, ask (5 steps).
6. **Project layout**: a small tree: `yourtube/` (code, one module per stage), `web/` (dashboard UI), `scripts/`, `tests/`, `docs/` (SETUP, PRDs, plans, research), `spikes/` (experiments).
7. **Development**: run tests, the API reference at `/docs/api`, `docs/architecture.md`.
8. **Licence** (MIT) and security (SECURITY.md).
- Also `docs/README.md`: an index of the docs folder (one line per file).
- Update `docs/architecture.md`, the "Run locally" paths in `AGENTS.md` are unchanged; `docs/SETUP.md` only where it names module files.

### C. GitHub repo page (T3, claude)
`gh repo edit` description and topics, after the README is merged.

## Tasks

### T1: Move the code into yourtube/
- **worker:** codex
- **status:** todo
- **files:** all root `*.py` (git mv), `yourtube/README.md` (new), root shims `dashboard.py` `main.py` `local_setup.py`, `tests/__init__.py`, `tests/test_openapi.py`, `spikes/common.py` `answer_eval.py` `embed_eval.py`, `Dockerfile` only if needed
- **steps:** Design notes A.
- **acceptance:**
  - [ ] the root has no application modules except the three shims
  - [ ] every `__file__`-derived path resolves to the repo root as before (data, web, docs, scripts)
  - [ ] the three entry points run from the root (`--help`)
  - [ ] full suite passes
- **verify:** `.venv/bin/python -m unittest`

### T2: README and docs index
- **worker:** agy
- **status:** todo
- **depends on:** T1
- **files:** `README.md`, `docs/README.md` (new), `docs/architecture.md`, `docs/SETUP.md` (module names only)
- **steps:** Design notes B. Facts come from `docs/SETUP.md`, `CLAUDE.md` and the code; do not invent features or commands.
- **acceptance:**
  - [ ] every command in README exists in SETUP.md or the scripts
  - [ ] no feature listed that the app lacks
- **verify:** `.venv/bin/python -m unittest`

### T3: Check and GitHub page
- **worker:** claude
- **status:** todo
- **depends on:** T1, T2
- **steps:** run the dashboard from the worktree on a test copy; `bash -n scripts/*.sh`; read the README; after merge, `gh repo edit` description + topics; restart the service.
- **verify:** `.venv/bin/python -m unittest`
