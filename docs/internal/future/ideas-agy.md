### 1. Ideas for the Next Version (Most Valuable First)
1. **Actionable Assistant Chat (Effort: L)**
   - *User value:* Ask plain questions or commands ("plan 30m of AI videos today", "mark Python tutorials watched") and receive answers with previewed action cards to approve.
   - *Codebase:* Extend [`yourtube/asker.py:149-215`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/asker.py#L149-L215) and `POST /api/ask` ([`yourtube/dashboard.py:1157`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L1157)) with tool calling; dispatch confirmed actions to `POST /api/videos/update` ([`yourtube/dashboard.py:857`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L857)) and `POST /api/rate` ([`yourtube/dashboard.py:1239`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L1239)).
   - *Risk:* Small local models (e.g. 2B/4B in [`docs/SETUP.md:180-184`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L180-L184)) hallucinate malformed tool arguments or trigger unintended batch state changes.
2. **Learning Goals & To-Do Queue (Effort: M)**
   - *User value:* Set target goals with dates (e.g. "Learn Rust by Dec") and track remaining watch time against your daily schedule.
   - *Codebase:* Reuses watch-time pace metrics in [`yourtube/metrics.py`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/metrics.py) ([`README.md:12`](file:///run/media/keval/New%20Volume/YT%20KB/README.md#L12)), video status filtering in [`yourtube/storage.py`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/storage.py), and Home session blocks ([`docs/SETUP.md:294`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L294)).
   - *Risk:* Static plans quickly grow stale if video backlogs shift or daily watch habits change.
3. **Voice Input for Search & Ask (Effort: S)**
   - *User value:* Speak queries into Search and the Ask assistant directly without typing.
   - *Codebase:* Reuses [`yourtube/voice.py:41-70`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/voice.py#L41-L70) (`transcribe_clip`) and `POST /api/voice/transcribe` ([`yourtube/dashboard.py:837`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L837)), currently isolated to "About you" ([`docs/SETUP.md:276`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L276)).
   - *Risk:* CPU Whisper transcription adds a ~10-second latency spike per minute of speech on low-spec machines ([`docs/SETUP.md:276`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L276)).
4. **Daily Knowledge & Spaced-Repetition Review (Effort: M)**
   - *User value:* Reinforce learning with 3 quick daily review questions pulled from recently watched summaries, linking back to exact moments.
   - *Codebase:* Leverages existing `check_questions` generated in [`yourtube/summarizer.py`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/summarizer.py) ([`README.md:21`](file:///run/media/keval/New%20Volume/YT%20KB/README.md#L21), [`docs/SETUP.md:331`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L331)) and `storage.get_summary` ([`yourtube/dashboard.py:797`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L797)).
   - *Risk:* Irrelevant or pedantic questions if summary quality varies across dense technical videos.
5. **YouTube Watch-History Importer (Effort: M)**
   - *User value:* Automatically detect videos already viewed on YouTube and suggest marking them watched in YourTube with one click.
   - *Codebase:* Reuses `yt-dlp` authenticated extraction in [`yourtube/extractor.py:18`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/extractor.py#L18) with browser cookies ([`docs/SETUP.md:148-160`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L148-L160)); updates status via `storage.update_videos` ([`yourtube/dashboard.py:857`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L857)).
   - *Risk:* YouTube internal history formats change frequently without notice, breaking scraping.
6. **Mobile Remote Web Access (Effort: M)**
   - *User value:* Control library triage, playback, and voice search from your phone while away from your desk.
   - *Codebase:* Implements designed PWA spec ([`docs/future/mobile-remote-access.md:7`](file:///run/media/keval/New%20Volume/YT%20KB/docs/future/mobile-remote-access.md#L7), [`docs/future/README.md:7`](file:///run/media/keval/New%20Volume/YT%20KB/docs/future/README.md#L7)) connecting to [`yourtube/dashboard.py:473`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L473) over Tailscale.
   - *Risk:* Network connection dropouts or token expiry while browsing remotely.

### 2. First 10 Minutes: Instant Value for Friends
- **Preloaded Sample/Demo Library:** Provide a one-click demo dataset (~30 curated videos with transcripts, ratings, and knowledge synthesis) so friends can test Search, Ask, and Ratings immediately without cookie setup or waiting for downloads ([`docs/future/ideas-claude.md:30`](file:///run/media/keval/New%20Volume/YT%20KB/docs/future/ideas-claude.md#L30), [`README.md:75-82`](file:///run/media/keval/New%20Volume/YT%20KB/README.md#L75-L82)).
- **Guided 3-Step First-Run Wizard:** Replace the empty Home screen with a clear progress card: (1) Paste a public URL, (2) See total watch time & categories, (3) Ask one question ([`docs/future/ideas-claude.md:31`](file:///run/media/keval/New%20Volume/YT%20KB/docs/future/ideas-claude.md#L31), [`docs/SETUP.md:294`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L294)).
- **Zero-Setup Capability Tiers:** Clearly highlight what works instantly without AI (keyword search, duration metrics) versus what needs a free Gemini key or local model ([`docs/SETUP.md:174, 244`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L174-L244)).

### 3. Cut or Simplify
- **Multiple Libraries (`/api/libraries`):** Separate libraries ([`docs/SETUP.md:323`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L323), [`yourtube/dashboard.py:872`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L872)) complicate storage, taxonomy, and settings; playlists and categories already handle backlog segregation with far less surface area.
- **Helper AI Concurrency (`_Lane` sharing):** Splitting batches across local and cloud AI simultaneously ([`docs/SETUP.md:269`](file:///run/media/keval/New%20Volume/YT%20KB/docs/SETUP.md#L269), [`yourtube/dashboard.py:95-101`](file:///run/media/keval/New%20Volume/YT%20KB/yourtube/dashboard.py#L95-L101)) adds heavy concurrency and queueing complexity for marginal speed gain; standard sequential fallback is sufficient.

## RESULT: DONE
## Files changed
- None (read-only research review)
## Checks run
- `.venv/bin/python -m unittest` → pass (Ran 377 tests in 9.075s, OK, skipped=4)
## Notes
- All proposed features preserve core rules: YouTube playlists remain strictly read-only, and AI action proposals require explicit user confirmation.
