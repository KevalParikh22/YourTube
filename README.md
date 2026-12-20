# YourTube

A local-first assistant and knowledge base for your YouTube backlog and playlists.

Many people have a Watch Later playlist running into hundreds of videos with no way to see how many hours it actually takes to watch. YouTube provides no tools to organise, summarise, or judge which videos are worth your time. YourTube solves this on your own computer: your playlists, sign-in, notes, and data stay entirely private on your machine.

## What it does

- **Library**
  - Read playlists, including private playlists and Watch Later via browser sign-in or cookies.
  - Combine multiple playlists into one deduplicated library, or maintain separate libraries (e.g. Tech, Personal).
  - Calculate total watch time at 1x to 2x speed with daily finish-date planning.
  - Read-only: never modifies, reorders, or removes anything on YouTube.
- **Understand**
  - Fetch descriptions, chapters, and captions anonymously.
  - Transcribe videos locally with Whisper when captions are missing or inaccurate. Each transcription runs in its own short-lived process, so the dashboard stays small (about 60 MB) and the model memory is freed when the task ends.
  - Read slides, whiteboards, and on-screen code using vision models.
  - Search across titles, transcripts, chapters, summaries, and notes by words or by meaning.
- **Decide**
  - AI Watch / Skim / Skip ratings with reasons, interest matching, and specific parts worth watching.
  - Detailed video summaries with TL;DR, timestamped minutes, takeaways, and check questions.
  - Knowledge synthesis pages built across summarised videos in each category.
  - Ask questions across your library with answers citing exact video timestamps.
- **Your data**
  - Archive a finished playlist: once every video is watched or skipped, one click frees its transcripts, slide pictures and search data (often most of its space) while keeping titles, status, your notes, ratings and summaries. An archived playlist can then be removed completely. Nothing changes on YouTube.
  - Back up the library and restore any backup (Settings → Storage); clear caches and manage earlier exports.
  - Export library to CSV or JSON, and export Markdown notes formatted for Obsidian.
  - Interactive API reference (`/docs/api`) backed by OpenAPI 3.1.

## Privacy and AI

- Local first: runs on your machine; your library, sign-in cookies and database stay on your computer. If you choose a cloud AI for a task, only the text that task needs (for example a transcript to rate) is sent to that provider.
- Local AI powered by Ollama (text and vision) and Whisper (speech-to-text), with GPU acceleration on NVIDIA, AMD Radeon, and Apple Silicon.
- Optional cloud AI providers: Claude (Anthropic), Gemini (Google), OpenAI, Groq, or OpenAI-compatible endpoints.
- API keys stay in `settings.json` or environment variables; keys are never logged or sent to the browser.
- AI only suggests: ratings, category assignments, and knowledge pages are proposals you review and accept.
- Cloud AI rate limits are handled: a "too many requests" or "busy" answer is waited for and retried, and calls are then spaced out to stay under the limit (shared by every task, helper and the meaning index); a used-up daily quota stops the run, and Retry continues with the videos not done yet.
- Works on phone, tablet and desktop widths, in light and dark mode.

## Install

### Requirements

- Linux, macOS, or Windows 10/11
- Python 3.10 or newer
- ffmpeg (optional, for local transcription and slide reading)
- GPU optional: NVIDIA (CUDA), AMD Radeon, or Apple Silicon makes local AI fast; otherwise runs on CPU

### Native setup (recommended)

Linux and macOS:
```bash
bash setup/setup.sh              # app only
bash setup/setup.sh --local-ai   # app plus local AI (Ollama and a model sized for your GPU)
bash setup/setup.sh --local-ai --service   # recommended: also keep dashboard running as a service
```

Windows (PowerShell):
```powershell
powershell -ExecutionPolicy Bypass -File setup\setup.ps1            # app only
powershell -ExecutionPolicy Bypass -File setup\setup.ps1 -LocalAI   # app plus local AI
powershell -ExecutionPolicy Bypass -File setup\setup.ps1 -LocalAI -Service
```

### Docker (optional)

```bash
mkdir data
docker compose -f setup/docker-compose.yml up -d --build
docker compose -f setup/docker-compose.yml exec yourtube python dashboard.py --print-url
```

For manual setup, GPU drivers, and detailed configuration, see [docs/SETUP.md](docs/SETUP.md).

## Quick start

1. **Start the dashboard**: Run `.venv/bin/python dashboard.py` (or `bash setup/service.sh open`) and open the access link (`http://127.0.0.1:8765/?t=...`).
2. **Add a playlist**: On **Playlists**, paste a playlist URL, ID, or `WL` (Watch Later), and select **Detect my browser login**.
3. **Sync**: Click **Sync** (or run `.venv/bin/python main.py <ID> --browser auto`) to import videos into your library.
4. **Rate**: On **Library**, click **Rate unrated** to generate Watch / Skim / Skip recommendations matched to your interests.
5. **Ask**: Click the **Ask** button at bottom right to ask questions across your library with cited video moments.

## Project layout

```text
yourtube/          Application modules, grouped by area (core, sources, ai, search, media, server, cli); see yourtube/README.md
dashboard.py       Dashboard server entry point shim
main.py            CLI and sync pipeline entry point shim
local_setup.py     Local AI and GPU detection entry point shim
web/               Dashboard single-page interface (HTML, CSS, JS, API docs)
setup/             Setup and service scripts, optional requirements, Docker files
tests/             Unit test suite (unittest)
docs/              Setup guide, documentation index, architecture, OpenAPI
```

## Development

Run the test suite:
```bash
.venv/bin/python -m unittest
```

Interactive API documentation is available at `http://127.0.0.1:8765/docs/api` while the dashboard is running.
See [docs/architecture.md](docs/architecture.md) for code structure and data flow.

## License and security

- Licensed under the [MIT License](LICENSE).
- Security policies and reporting: [SECURITY.md](SECURITY.md).
- Disclaimer: YourTube is an independent open-source project and is not affiliated with or endorsed by YouTube or Google.
