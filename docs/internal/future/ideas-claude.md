# Ideas for the next version (Claude, 2026-11-01)

## 1. The assistant: one chat that can act (L)
- **What you get:** "Plan my week: 30 minutes a day, AI first", "mark everything from that n8n course as watched", "what did I learn about prompt caching?", "rate the new videos and skip the weak ones". It answers, and anything that changes your library appears as **action cards** you approve (Apply / Change / Cancel). Nothing changes until you click, the same rule as today.
- **How:** the Ask pop-up becomes the assistant. The model gets a small set of tools that map to what already exists: `search` (`storage.search` / `retrieval.retrieve`), `ask` (`asker.ask`), `list_videos` (filters like the Library), `plan_session` (Home's session builder), `set_status` / `set_category` (`update_videos`), `rate`, `summarise`, `archive_plan`. Reads run at once; writes return a proposal. Local models with tool calling (Qwen 3.5) or Claude/Gemini through `llm.make_completer`, with a new `assistant` task.
- **Risk:** small local models pick the wrong tool; keep the tool list short, validate every argument, and show what was understood.

## 2. Voice everywhere (S)
- A mic button in Search, Ask and the assistant. `voice.py` already turns a short clip into text on this computer (Whisper, CPU, deleted after); today it only feeds About you.
- **Risk:** CPU Whisper takes ~10 s per minute of speech; fine for questions, not for dictation.

## 3. Learning goals and a to-do list (M)
- A goal is a sentence plus a date ("Build an n8n agent by 15 Dec"), linked to categories or videos. Home shows each goal's videos left, time left, the finish date at your pace, and today's next video. Done videos tick off; the assistant can create goals and fill them.
- **How:** one `goals` table, a Goals card on Home, the existing metrics and session code.

## 4. Remember what you watched: review and quiz (M)
- Summaries already contain check-yourself questions. A short daily review ("3 questions from last week's videos"), spaced out over time, with a link back to the moment that answers each one.

## 5. "Watched on YouTube" without clicking (M)
- With your sign-in, read your YouTube watch history (yt-dlp can read the history feed) and **suggest** marking those videos watched in YourTube. Read-only on YouTube, a suggestion here.
- **Risk:** history access may break when YouTube changes; keep it optional.

## 6. Weekly digest (S)
- Every Monday, a page (and a Markdown note): new videos in your playlists, top 5 picks, what you finished, the new finish date, one question to review.

## 7. Phone (designed already)
- `mobile-remote-access.md`: the phone as a remote over Tailscale, installable as an app. Pairs well with voice (2) and the assistant (1).

## For friends trying it (first 10 minutes)
1. **Demo library:** a "Try with sample data" button that loads ~40 public videos with transcripts and ratings, so people see ratings, Ask and Knowledge without signing in or waiting.
2. **First-run path on Home:** three steps with ticks: add a playlist → pick an AI (local or a free Gemini key) → rate. Today the empty Home doesn't say what to do.
3. **README:** two screenshots and a 60-second GIF at the top; the install in one command.
4. **Sharing:** the repo is private. Either add them as collaborators on GitHub, or make it public after the release checklist (licence, security note and CI exist already).

## Cut or simplify
- **Multiple libraries:** touches storage, settings, every category endpoint and the UI. Categories plus playlists cover most of it; consider hiding it behind a setting or removing it if nobody uses a second library.
- **Helper AI (two AIs sharing one task):** a lot of code (lanes, parallel sharing, estimates) for a speed-up; the retry/fallback could stay while the split goes.
