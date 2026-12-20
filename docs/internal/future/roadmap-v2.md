# YourTube v2: roadmap proposal (2026-11-01)

Merged from three separate reviews: [Claude](ideas-claude.md), [codex](ideas-codex.md), [agy](ideas-agy.md). agy read Claude's file while working, so its overlap with Claude is not fully independent; codex's is.
Nothing here is built. The owner picks what goes first.

## What all three proposed

| # | Feature | What you get | Built on | Effort | Who proposed |
|---|---|---|---|---|---|
| 1 | **AI assistant that can act** | One chat (the Ask pop-up grows into it): "plan my week, 30 min a day, AI first", "mark the n8n course as watched", "what did I learn about X?". Changes appear as action cards you approve; nothing changes until you click | `asker.ask`, `storage.search`, `retrieval.retrieve`, `update_videos`, `rater`, `summarizer`, Home's session builder; a new `assistant` AI task with a short list of tools | L | all three |
| 2 **On hold (2026-12-12): the user is making a voice model** | **Voice search and voice Ask** | A mic button in Search, Ask and the assistant; you see and can edit the text before it runs | `voice.py` + `POST /api/voice/transcribe` (local Whisper, clip deleted after) | S | all three |
| 3 **Built 2026-12-12** (goals; the assistant filling them waits for #1) | **Learning goals and to-do** | Goals with a date ("Build an n8n agent by 15 Dec") linked to categories/videos; Home shows time left, the finish date at your pace and today's next video; the assistant can create and fill them | `metrics`, Home session, statuses; one `goals` table | M | all three |
| 4 **Built 2026-12-12** (made-up videos in their own library) | **Sample library and first-run path** | Friends see ratings, search and cited answers in 2 minutes without signing in to YouTube or installing a model; Home shows 3 steps: add a playlist → pick an AI → rate | a bundled demo dataset, kept clearly separate from the real library | M | all three |

## Proposed by two

| # | Feature | Effort | Who |
|---|---|---|---|
| 5 **Built 2026-12-19** | **Daily review**: 3 questions a day from summaries of recently watched videos, spaced over time, each linking to the answering moment | M | Claude, agy |
| 6 **Built 2026-12-19** | **"Watched on YouTube" suggestions**: read your YouTube history (sign-in, read-only) and suggest marking those videos watched | M | Claude, agy |
| 7 **Built 2026-12-19** | **Phone as a remote** (already designed: [mobile-remote-access.md](mobile-remote-access.md)) | M | Claude, agy |
| 8 **Built 2026-12-12** (Help page, linked from Get started) | **"What can I do now?" check**: one card saying what works already (keyword search, watch time) and what needs a free key or a model, with the next step | S | codex, agy |

## Proposed by one
- **Built 2026-12-19:** **Weekly digest** (Claude): new videos, top picks, what you finished, the new finish date. S.
- **"Not found" honesty in answers** (codex): when evidence is weak, say so clearly instead of a thin answer. S, part of #1.

## Simplify or cut (for discussion)
- **Multiple libraries** (Claude, agy): touches storage, settings and every category endpoint; categories and playlists cover most uses. Option: hide behind a setting, or remove if nobody uses a second library.
- **Helper AI splitting one task between two AIs** (Claude, agy): much concurrency code for a speed-up; keep the fallback to the other AI on failure, drop the split.
- **Writing sorted playlists back to YouTube** (codex): stays out; YourTube never changes YouTube.
- **First run** (codex): don't lead with local AI, Whisper, slides or the meaning index; they are optional upgrades after people see the core value.

## Suggested order
1. **#4 sample library + first-run path, and #8 the readiness card**: needed before sharing with friends, so their first 10 minutes work.
2. **#2 voice input**: small, and every later feature uses it.
3. **#1 assistant** (read-only tools first: search, ask, plan; then write actions with approval cards).
4. **#3 goals**, which the assistant then fills.
5. #5, #6, #7 by what friends ask for.

## Sharing with friends and colleagues
The GitHub repo is private. Two ways:
- **Add them as collaborators** (GitHub → Settings → Collaborators): they can read and comment; nothing else changes.
- **Make it public**: the licence (MIT), SECURITY.md and CI exist; the development notes are already excluded. Earlier commits still contain the old planning documents.
