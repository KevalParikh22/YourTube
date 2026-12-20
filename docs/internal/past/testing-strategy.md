# Plan: Find the small issues (layout, alignment, states) and the memory leak

**Goal (user, 2026-11-01):** find the small UI problems (alignment, spacing, cut-off text, stale states, odd buttons) without writing a test suite from scratch; agy and codex test **independently**; fix the 4.3 GB memory use.

## 1. Memory (measured 2026-11-01, separate process, RTX 3050)

| Step | Memory of the process |
|---|---|
| start | 26 MB |
| NVIDIA libraries loaded for transcription | 278 MB |
| `large-v3-turbo` loaded on the GPU and run | 1.5 GB |
| model released | **1.5 GB stays** (GPU context and libraries can't be unloaded) |
| 3 runs in a row | 1.48 GB (no growth per run) |
| `malloc_trim` (give freed heap back) | 724 MB |
| voice-note model (`small`, CPU) | +160 MB, kept forever (`voice._whisper`) |

The rest of the 4.3 GB is unexplained so far (long audio held in memory, slide reading, two jobs at once).
**Fix (M1):** run local transcription and voice notes in a **child process** per task (`multiprocessing` spawn). Everything it loads is gone when the task ends; the dashboard stays ~50 MB. Output and Stop still pass through the existing job log (the child sends lines back; Stop terminates it). Plus a memory line in the log at task end (`ru_maxrss`), and a test that the dashboard process never imports `faster_whisper`.

## 2. Testing: who does what

The workers' sandboxes can't start the dashboard or a browser (codex can't open ports; agy runs only read-only commands). So:

1. **Claude builds a test pack** (one script, run on a copy of the library, never the real one):
   - every page and dialog (Home, Library, video panel, Ask pop-up, Knowledge, Playlists, Categories, Search, each Settings page, Help, API page, shortcut overlay, task panel), at **375, 768 and 1280 px**, **light and dark** = about 150 screenshots;
   - automatic checks per page, saved as JSON: sideways scroll, elements sticking out of their box, text cut off (`scrollWidth > clientWidth` with hidden overflow), overlapping clickable elements, buttons smaller than 40 px on phone, inputs without labels, console errors, failed requests, **axe-core** accessibility violations (contrast, names, roles);
   - a short flow log: sync, rate one, archive, search, ask, Stop a task, switch pages while a task runs (stale state).
2. **agy and codex each review the whole pack separately** (same pack, no sharing), and write `findings-agy.md` / `findings-codex.md`: page, width, theme, what is wrong, how bad, the screenshot name. Gemini is strong at reading images; codex at reading the JSON and the code behind a finding.
3. **Claude merges** the two lists: issues both found first, then each one's own after checking the screenshot. You see one ranked list before anything is fixed.
4. **Fixes** go to the workers as small tasks (codex: app.css/app.js; agy: server); the pack is captured again to prove each fix (before/after screenshots).

## 3. Free tools (suggested; nothing installed yet)

| Tool | What it adds | Cost / install |
|---|---|---|
| **Playwright** (Microsoft) | Drives Chrome to take the screenshots and run the checks above; uses the Chrome already installed | free, `npm i` in a folder outside the repo (`~/yourtube-testing`) |
| **axe-core** (Deque) | Accessibility checks inside Playwright (contrast, labels, roles) | free, same folder |
| **Playwright MCP** (Microsoft) | Lets codex drive the browser itself for exploratory testing, if its MCP servers can reach the test server | free, one entry in `~/.codex/config.toml` |
| **Chrome DevTools MCP** (Google) | Console, network and performance traces for an agent | free, optional |
| **Lighthouse** (Google) | Accessibility, performance and best-practice score per page | free, `npx lighthouse` |
| **py-spy** | Where the dashboard spends time and memory, without changing code | free, `pip install` in the venv (dev only) |

Recommendation: **Playwright + axe-core** (needed for the pack), **py-spy** (memory), and **Playwright MCP for codex** as an experiment. Lighthouse and Chrome DevTools MCP only if wanted.

## Tasks (after approval)

| Id | Task | Worker |
|---|---|---|
| M1 | Transcription and voice notes in a child process; memory line in task logs | claude |
| P1 | Test pack script + capture on the test copy | claude |
| R1 | Review the pack independently | agy |
| R2 | Review the pack independently | codex |
| R3 | Merge findings into one ranked list for the user | claude |
| F* | Fixes, one small task each, then re-capture | codex / agy |
