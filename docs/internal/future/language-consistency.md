# One output language for every video

**Problem (working assumption, confirm with the reporter):** with videos in several languages, AI output comes back mixed: summaries follow Settings → Language, but ratings' reasons, key points, knowledge pages or category suggestions sometimes come back in the video's own language; and changing the language leaves old summaries in the old one.

**Status (2026-12-11):** done (steps 1–3, plus knowledge pages and category proposals).
- One rule, `llm.language_rule(language)`, in every prompt that writes for the user: ratings, summaries, course parts, knowledge pages, Ask answers. It says to write in the chosen language even when the video, transcript or excerpts are in another, and to keep names, code and on-screen text.
- Summaries and ratings already store their language. `storage.other_language` lists the ones in another language (`/api/state` → `other_language`); the video panel shows "Summary in X · Redo in Y" / "Rating in X · Redo in Y", and Settings → About you offers **Redo in Y** for all of them (cost confirm first). Rows saved before the language was stored are left out.
- Knowledge pages store their language (`topic_pages.language`); `knowledge.status` flags `wrong_language`, and the Knowledge page shows "In X" with **Redo in Y**, also counted by Build all. Test: `tests/test_knowledge.py`.
- Category proposals (2026-12-11): new category names and descriptions are written in Settings → Language (`discover_categories(language=)`, from `run_discover` and the leftover proposal in `run_suggest`). Existing and protected names stay exactly as written, and keywords stay in the language and script of the video titles, because they are matched against them. Tests: `tests/test_ai.py`.

**Plan**
1. Pass the same `language` setting into every prompt that writes text for the user (`rater.py`, `knowledge.py`, `asker.py`, `ai_classifier.py`), as `summarizer.py:60` already does.
2. Store the language on each summary (already returned at `summarizer.py:153`) and on ratings; show "Summary in Hindi · Redo in English" when it differs from the current setting, and add a bulk "Redo in current language".
3. Keep search language-neutral: the meaning index already matches across languages; no change.

**Done when:** a library with Hindi and English videos and Language = English produces English summaries, reasons, key points and knowledge pages.
