# Plan: A real Home, a Library that does Triage, guided Knowledge, specific categories

**Goal:**
- The top menu is **Home · Library · Knowledge · Playlists · Categories**. Each page has one clear job; Plan and Triage are absorbed.
- **Home** is a dashboard: time left and finish date, today's session, what you're watching, the AI's top picks, and what needs you.
- **Library** gains the Triage tools: sort by AI score, Watch / Skim / Skip filters, Rate, and "Skip the AI skips" with Undo.
- **Knowledge** guides first use.
- Dropdowns look the same everywhere.
- Categories can be made **more specific**: "Split with AI" proposes 2–5 single-topic categories from a broad one's videos.

**Branch:** feat/home-and-categories
**Out of scope:**
- New AI features beyond Split.
- Merging the user's categories: the user wants specific, standalone categories, not merges.
- Changing the Library's left rail.

## Decisions (2026-10-30, from the user)
- **Home + 4 pages.** Plan and Triage pages go away; their useful parts move to Home and Library.
- **Categories stay standalone and get more specific.** No merging. A **Split with AI** button, plus proposals that prefer single-topic names over "A & B" combos.
- **Near-copy merging only for true duplicates.** "Productivity and Career Growth" = "Productivity & Career", but "AI Agents" may be its own category. This reverts the "shared word + one new word" rule from 2026-10-29.
- **Knowledge stays in the top menu**, with a first-use guide.

## Design notes

### A. Routes and menu (T3)
- `TABS = [['home','Home'], ['','Library'], ['knowledge','Knowledge'], ['sources','Playlists'], ['categories','Categories']]`.
- Route behaviour:
  - Opening the app with **no hash** (or `#`) goes to `#/home`.
  - `#/` stays the Library, so every existing `href="#/"` with `data-act="v-cat"` and the like keeps working.
  - The logo links to `#/home`.
- Redirects in `renderView`:
  - `#/plan` → `#/home`.
  - `#/triage` → `#/` with `S.view.sort = 'score'` and `S.view.status = 'todo'`.
- Shortcuts (`SHORTCUTS`, overlay, Help table, docs):
  - `G` then `H` goes to **Home**;
  - Help moves to `G` then `?`;
  - `G P` and `G T` are removed;
  - the others stay (`L` Library, `K` Knowledge, `Y` Playlists, `C` Categories, `S` Settings).

### B. Home `#/home` (T1, new `viewHome()`)
The client computes everything from `/api/state`, reusing the existing Plan and session code (`S.plan`, `S.session`, `sortList`, `finish()` logic, `session-done`). Sections, top to bottom:
1. **Headline:** "**29h 18m** left at 2× · done by **Dec 11**".
   - Under it, one aligned **form row** of labelled controls, not selects inside the headline:
     - Minutes a day (number);
     - Days a week (number);
     - Speed (select).
   - They reuse `data-change="p-mins"`, `"p-days"` and `"speed"`, and use the standard control height (T4).
2. **Today's session:** the existing session picker (category, minutes, order) and its list with "Done" (`session-done`). Moved from Plan unchanged, except that the controls sit in the same aligned form row style.
3. **Continue watching:** up to 5 `in_progress` videos; thumbnail rows open the drawer.
4. **Top picks:** up to 5 unwatched videos with verdict `watch`, highest score first. "See all →" goes to `#/` with `sort = score`, `verdict = watch`. Hidden when nothing is rated; then it shows "Rate your videos to get picks" plus the Rate button (`rate-batch`).
5. **Needs you:** a short list of action links, each shown only when its count is above 0:
   - "N AI suggestions to review" → Library, AI suggestions view;
   - "N videos not rated yet" → Rate button;
   - "Last sync failed" → `#/sources`;
   - "N knowledge pages out of date" (from `S.knowledge.list` if loaded) → `#/knowledge`;
   - "N unsorted" → `#/categories`.
6. **Time by category:** the Plan page's table (category, left, time at speed, study days, done by). A collapsed `<details>`, open by default on wide screens.
- Empty library: the existing `emptyState()`.

### C. Library absorbs Triage (T2)
- `S.view.sort` gains `'score'` ("AI score", highest first; unrated last, in playlist order). `S.view.verdict` is new: `'' | 'watch' | 'skim' | 'skip' | 'unrated'`.
- **Above the list, when any video in view is rated:**
  - verdict chips with counts ("All · Watch 12 · Skim 4 · Skip 3 · Not rated 293"), `data-act="v-verdict"`;
  - **Rate N unrated** (`rate-batch`, existing cost confirmation);
  - **Skip the N AI skips** (existing `accept-skips` logic and `triageUndo`; the Undo toast stays).
- Rows already show the verdict and score badge (check); if not, reuse Triage's badge markup.
- Remove `viewTriage`, `triageList` and the `S.triage` state once their logic has moved. Keep `triageUndo`/`accept-skips`, renamed if needed. Delete dead code rather than leaving it.

### D. Knowledge guide (T3)
- When no page has been built yet, the Knowledge list shows a 3-step guide:
  1. "Pick a category you're studying";
  2. "Summarise at least 3 of its videos";
  3. "Build its page".
- **Per category:** "N of M summarised", a **Summarise 5** button, and **Build** once 3 or more are summarised.
  - **Summarise 5** posts `/api/summarize/estimate`, then `/api/summarize`, for up to 5 unsummarised, unwatched videos first.
  - **Build** goes through the existing build endpoint.
- The guide stays as a collapsed "How this works" once pages exist.

### E. Dropdown and control consistency (T4)
- One rule for every `select`, `input[type=number]` and `input[type=text]` outside the guide:
  - `font-size: 13.5px` explicitly, never inherited from a heading (the Plan headline made selects 18 px);
  - `height: 34px`;
  - the same padding and the chevron vertically centred.
- **Form rows:** `.form-row { display:flex; flex-wrap:wrap; gap:16px; align-items:flex-end }` with `label.field` stacks (label above control), used by Home and anywhere a control sits in running text.
- **Sweep every page** for selects inside headings or sentences and move them into a form row. Check: no control's font-size above 14 px; controls in one row share the same height and baseline.

### F. Categories: specific, not merged (T5 server, T6 client)
- **Near-copy rule** (`ai_classifier._same_topic`): revert to equal ignoring case, word subset, or Jaccard ≥ 0.5. Drop the "shared word + one new" clause.
  - Update `SameTopicTest`: "AI Agents", "AI Tools" and "Career Growth" stay new. "Productivity and Career Growth" and "Coding" still merge.
  - Keep the closest-match choice.
- **Discover prompt:** "Prefer specific, single-topic categories (for example "AI Agents", "Time Management") over broad combined ones ("A & B"). Never return a variant of an existing name."
- **Split** (`ai_classifier.split_category(name, videos, other_names, complete, max_new=5) -> [{name, description, keywords}]`):
  - **Input:** the category's videos (title, channel, plus `storage.ai_context` excerpts, packed to `llm.context_chars(settings, "categorize")`) and the names of the other categories in the library.
  - **Output:** 2–5 specific, single-topic categories that together cover most of its videos. Names must not duplicate any other category (`_same_topic` against `other_names`; duplicates are dropped). Keywords 5–12, lowercase.
  - A reply with fewer than 2 valid categories raises `LLMError("The AI could not find distinct topics in this category")`.
- `run_split(name, library, should_stop)`: job kind `split`, key = name.
  - Stores `settings["libraries"][lib]["split"]` (library 1: top-level `settings["split"]`) = `{category, categories:[...], model, created_at}` via `llm.set_library_settings`.
  - Prints a plain summary.
- **Endpoints:**
  - `POST /api/categories/split {name, library}` queues the job. It refuses a category with fewer than 6 videos (400 "Too few videos to split").
  - `POST /api/categories/split/apply {library, names:[...]}`:
    1. Adds the chosen categories to the taxonomy with their keywords, protected (`presets`), and clears the stored split.
    2. Queues `run_suggest` for the old category's videos (`scope="category:<name>"`, a new scope in `storage.videos_for_ai`: videos currently in that category, **including locked ones**, with no pending suggestion). Here `save_suggestions` takes `include_locked=True`, so hand-set videos get a suggestion too; it is only applied when the user accepts it.

    The old category stays, for leftovers; the user can delete it later.
  - `POST /api/categories/split/dismiss {library}`.
- **Client (T6):**
  - A **Split with AI** button on each category row with ≥ 6 videos (`data-job-btn`).
  - A stored split shows as a panel at the top of Categories: "Split **Productivity & Career** (71 videos) into:", then one checkbox row per proposed category (name, description, keywords), with **Create and sort**, **Dismiss**.
  - After Apply: a toast and a "Review N suggestions →" link appear once the suggest job finishes.

## Tasks

### T1: Home page
- **worker:** codex
- **status:** done
- **files:** `web/index.html`
- **steps:** Design notes B (add `viewHome`, route `home`; leave `viewPlan` in place until T3).
- **acceptance:** [ ] the six sections render from state; [ ] the controls change the finish date live; [ ] the session picker works as before; [ ] the links land on the right filtered views; [ ] empty states.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T2: Library absorbs Triage
- **worker:** codex
- **status:** done
- **depends on:** T1
- **files:** `web/index.html`
- **steps:** Design notes C.
- **acceptance:** [ ] AI score sort; [ ] verdict chips filter with counts; [ ] Rate and Skip-the-skips with Undo work from the Library; [ ] Triage code removed with no dead references.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T3: Menu, redirects, shortcuts, Knowledge guide
- **worker:** codex
- **status:** done
- **depends on:** T2
- **files:** `web/index.html`
- **steps:** Design notes A and D; remove `viewPlan` (its parts now live in Home).
- **acceptance:** [ ] five menu items; [ ] an empty hash opens Home; [ ] `#/plan` and `#/triage` redirect; [ ] shortcuts, overlay and Help table agree; [ ] the Knowledge guide with per-category Summarise 5 / Build.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T4: Dropdown and control consistency
- **worker:** codex
- **status:** done
- **depends on:** T3
- **files:** `web/index.html`
- **steps:** Design notes E.
- **acceptance:** [ ] every select is 13.5 px and 34 px tall with a centred chevron; [ ] no control inside a heading or sentence; [ ] rows of controls share a baseline at desktop and phone width.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T5: Specific categories: stricter near-copies, prompt, Split (server)
- **worker:** agy
- **status:** done
- **files:** `ai_classifier.py`, `storage.py` (`category:` scope, `include_locked`), `llm.py` (split in library settings, `public_settings`), `dashboard.py` (endpoints), `tests/test_ai.py`, `tests/test_dashboard.py`
- **steps:** Design notes F (server).
- **acceptance:** [ ] `_same_topic` reverted with tests; [ ] `split_category` validation (dedupe, 2–5, keywords) with a fake completer; [ ] apply adds protected categories and queues suggestions for that category's videos, including locked ones; [ ] too-few-videos refused; [ ] split stored per library.
- **verify:** `.venv/bin/python -m unittest`

### T6: Split with AI (client)
- **worker:** codex
- **status:** done
- **depends on:** T4, T5
- **files:** `web/index.html`
- **steps:** Design notes F (client).
- **acceptance:** [ ] the button on categories with 6+ videos; [ ] the split panel with checkboxes; [ ] Create and sort; [ ] Dismiss; [ ] AI text escaped.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T7: Check, docs, manual tests
- **worker:** claude
- **status:** done
- **depends on:** T1–T6
- **files:** `docs/SETUP.md` (menu, Home, Library triage tools, Knowledge guide, Split, shortcuts), `docs/internal/future/MANUAL-TESTS.md` (session S11; mark Triage/Plan steps in older sessions as moved), `README.md` if it names pages
- **steps:** Check at desktop and phone width; run Split on a real broad category (Productivity & Career) without applying, then dismiss.
- **verify:** `.venv/bin/python -m unittest`
