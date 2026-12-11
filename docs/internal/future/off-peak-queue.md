# Schedule big summaries for the night

**Problem:** A 3–5 hour video eats a large share of a provider's per-minute or daily limit and blocks the cloud lane for everything else.

**Status (2026-12-11):** steps 1 to 4, the daily budget cap and the night queue limits are done.
- Settings → AI by task → **Night queue** (`settings.night`: on, minutes, start; off by default). With it on, `/api/rate` and `/api/summarize` (`Handler._queued_split`) queue videos longer than the limit as a second task with `not_before` set to the next start time; the shorter ones run now.
- `Job.start(not_before=)`: the lane worker runs due tasks first and sleeps until the earliest start time or until woken (`_Lane.wake`), so a night task never holds up daytime work. `Job.run_now` / `POST /api/job/run-now` clears the wait; the task panel shows "Later", the start time, **Run now** and **Remove**, and the bar shows "☾ N at night".
- Night queue limits (done 2026-12-11): `settings.night.end` (default 06:00, Settings → **End at**). A night task (`Job.start(resume=)`) only starts inside the window (`_in_window`; one that became due while the lane was busy past the end waits for the next night) and stops at the end (`Job._end_night`); `_after_night` queues it again for the next start, and the task function skips videos already done. Waiting night tasks are saved in `storage.queued_tasks` (ids plus `_RESUME` args) and `restore_queued_tasks()` queues them again at start: a missed start time runs now if the window is open, else the next night. Run now clears the night flag, so that task runs to the end.
- Step 4: a transcript that would be sampled to fit one call (and is longer than 40 min) is summarised in 20–40 min parts first (`summarizer.summarize_parts`, one call each), and the summary is written from the part notes (`summarize_video`). The parts are saved in the `courses` table, so a course on that video reuses them, and summarising it again reuses them too.
- Daily budget cap: Settings → Cloud AI → **Daily budget (USD)** (`settings.daily_cap`, `POST /api/ai/settings`). Non-local AI requests check today's spending (`storage.cost_since`) and stop with `QuotaError` when the cap is reached, ending batches cleanly until midnight.
- The cost estimate before Summarise (and before a channel import) counts the part calls of videos that will be summarised in parts (`summarizer._parts_cost`, `in_parts`).

**Plan**
1. Setting: "Videos longer than [90] min: run AI tasks [now / at night]" plus a night window (default 01:00–06:00) and an optional daily token cap (from [token-tracking.md](token-tracking.md)).
2. `Job.start` gets an optional `not_before` time; long-video tasks are queued with it and shown in the task list as "Waiting for 01:00 (long video)". A "Run now" button clears it.
3. The lane worker skips tasks whose `not_before` is in the future; a timer thread wakes the lane at the window start. The dashboard must be running (service mode, `scripts/service.sh`).
4. Split very long transcripts into chunks and summarise in parts (also needed by [video-course.md](video-course.md)).

**Done when:** a 4 h video selected for Summarise in the afternoon waits, runs at night, and the morning view shows it done without blocking daytime tasks.
