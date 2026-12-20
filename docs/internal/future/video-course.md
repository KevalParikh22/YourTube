# A 4–5 hour video becomes a weekly course

**Update (2026-12-20):** **Courses** tab (`#/courses`, `G O`: Up next, course and path cards with finish dates, Make a course list), course page as Up next card + collapsible outline (`partBody`, `More` menu), Home **Next lesson** card replaces the two lists. Parts now have `recap`, actions as `{kind, text, minutes, done_when}` (old strings still read), `refs` (tools/links/terms; links only when in the transcript); `courses.overview` (one call after the last part, `summarizer.course_overview`), `courses.notes` (`POST /api/course/notes`), remake (`POST /api/course {remake: true}`, `storage.course_for_remake`). Checked with Gemini flash-lite on a copy of the real course.

**Status (2026-11-21):** done except reminders (step 4); ideas 1 (quiz per part), 4 (placement check: "Skip what you know" asks each unwatched part's first quiz question and ticks the right ones; frontend only), 3 (daily pace: `courses.daily_minutes`, days grouped at the playback speed, also in the export via `?speed=`) and 2 (part 1 ready first, with Continue after a stop; parts not written yet are stored as `{"start", "end", "pending": true}`) below are done too.
- `summarizer.split_parts` cuts at the chapter start nearest each 30 min mark, else at the longest pause between caption lines within 20–40 min (a cheap stand-in for asking the LLM where topics change). `summarize_parts` makes one call per part: title, summary, 3–6 timed points, 1–3 actions. `run_course` reuses parts already made by a long summary.
- `courses` table (`storage.save_parts`, `get_course`, `set_course_pace`, `set_course_progress`, `list_courses`): parts, parts per week (NULL: parts only, no course), progress (`p<i>` part watched, `a<i>.<j>` action done). Weeks are computed from the pace, so changing it never loses progress; making the parts again resets it.
- API: `GET/POST /api/course`, `POST /api/course/progress`, `GET /api/course/markdown` (`exporter.course_markdown`). A new course is a `course` task in the Summaries AI's lane and goes through the night queue.
- UI: video panel → **Make a weekly course** (videos over 40 min); `#/course?id=` page with weeks, **▶ Watch** from the part's start, ticks, pace, Export Markdown, End course; Home → **Courses**.

**Problem:** Long videos (courses, workshops, podcasts) don't get watched. Core idea of the project, not built yet: turn one long video into a plan you can actually finish, with actions.

**Plan**
1. Split: use chapters when present, else cut the transcript into 20–40 min parts at topic changes (LLM over chunked transcript).
2. For each part: summary, key points, 1–3 concrete actions/exercises, and the time range to watch.
3. Schedule: "N parts per week" → a course page with weeks, parts, watch links that seek to the part, a checkbox per action, progress stored per part (extend video status to parts).
4. Reminders: optional, later (needs notifications).
5. Export the course as Markdown (`exporter.py`).

Depends on chunked summarising from [off-peak-queue.md](off-peak-queue.md) and benefits from [token-tracking.md](token-tracking.md) for cost.

**Done when:** a 4 h video produces a 3–4 week course page with parts, actions and progress that survives reloads.

## Next: ideas from courseit.xyz (checked on its site, 2026-11-20)

CourseIt turns a YouTube video or playlist (up to 20 h) into lessons with notes and a quiz, split into days by a daily time budget (30–120 min). What its site confirms, and what would help here, most useful first:

| # | Idea | Why it helps finish a long video | Size |
|---|------|----------------------------------|------|
| 1 **Done** | **Quiz per part with "replay the moment"**: 2–3 questions in the part prompt, each with its time; a wrong answer seeks to that time (reuse `play-at`) | Recall instead of passive watching; fixing a gap costs one click | M |
| 2 **Done** | **Part 1 ready first**: `summarize_parts` saves after each part, the course page shows parts as they arrive | Start while the rest is made (a 4 h course otherwise waits for every call, or for the night) | S |
| 3 **Done** | **Daily pace in minutes**: "N min a day" next to "parts a week", with a finish date from the parts' lengths | Fits a daily habit; a date gives a goal | S |
| 4 **Done** | **Placement check**: a few quiz questions up front; parts you already know are ticked | Skips the intro parts that make people drop long tutorials | M (needs 1) |
| 5 **Done** | **Roadmap** (built as "learning paths"): chain several courses (or a playlist) into one plan | A playlist course is the next step after one long video | L |

CourseIt does not offer export, reminders or offline/local AI; YourTube already has Markdown export and runs locally. Its splitting method is not described on the site, so splitting at topic changes with the LLM stays an open idea (step 1 of the plan uses chapters and pauses).

## Pending (2026-11-22, updated 2026-12-11)

Everything above marked **Done** is merged (PRs #6 and #7). What is left:

### 1. Check the course with a real AI
Every course feature so far was tested with a fake AI on a scratch copy. Still to check by hand (local list S13.1–S13.12 in `docs/internal/future/MANUAL-TESTS.md`, which is not in git):
- Parts are 20–40 min and start at sensible places (chapters or topic changes), not mid-sentence.
- Part summaries, key points and actions are useful; the quiz questions are fair and their "Replay the moment" times are right.
- Parts appear one by one while the course is written; Stop then **Continue** writes only the missing ones.
- A daily pace gives days that fit; the finish date is right; the Markdown export matches the page.
- **Skip what you know** questions are fair enough to decide a part can be skipped.
- A 3–4 h video summarised in parts: the estimate is several times a normal one, and the summary covers the whole video.
- Night queue: a course on a long video waits for the night start time.

### 2. Roadmap of several courses (idea 5): done 2026-11-22
Built as **learning paths**: `course_paths` table (title, library, video order, pace), `GET/POST /api/path`, `/api/path/update`, `/api/path/delete`, a `#/path?id=` page with one pace and finish date over every part, and Home → Learning paths. Also done (in `f2bdaab`, tests 2026-12-11): **Export Markdown** for the whole path (`GET /api/path/markdown?id=&speed=`, `exporter.path_markdown`, weeks or days across every video in the path's order), **Reorder videos** on the path page (↑/↓, `POST /api/path/update {video_ids}`, which accepts only a reordering of the same videos), and **Learning path** on a playlist row (Playlists page and Library header; 2 to 50 active videos, named after the playlist, in playlist order). Tests: `PathEndpointTest` in `tests/test_course.py`.

### 3. Reminders (plan step 4)
A nudge when today's or this week's parts are due. Needs notifications, which the app does not have yet.

### 4. Known limits
- Courses made before 2026-11-21 have no quiz, so the quiz and **Skip what you know** do not show for them; their parts must be made again to get one (this resets their ticks).
- **Skip what you know** asks one question per part, so a lucky guess can tick a part; it can be unticked by hand.
- Splitting uses chapters or pauses in the speech, not the AI, to find topic changes (plan step 1).
