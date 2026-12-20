# Plan: A simpler Categories page

**Goal:** the Categories page does three obvious things:
1. **add or edit** categories;
2. **re-sort by keywords**;
3. **sort unsorted videos with AI**.

When the AI finds videos that fit no category, it proposes new categories for them in the same step. There is no separate "propose" button. A category whose name joins topics can be split into its topics from that category's own row. Split with AI and Separate combined categories are removed.

**Branch:** feat/simple-categories. Build it in a worktree (`~/yourtube-wt-simple`); never check it out in the main folder, because the dashboard service serves that folder.

**Out of scope:**
- The per-row switches (Protect from AI, Transcripts, Slides).
- Library settings.
- How keyword sorting works.
- Videos in more than one category.

## What the user said (2026-10-31)
- **Too many buttons.** Today the top row has five actions: Save and re-sort, Add category, Propose categories with AI, Sort N unsorted with AI, and a Review link. Then come the Separate combined categories panel, and Split with AI on every row with 6+ videos.
- **Keep:** "Add category" and "Save and re-sort".
- **Unclear:** "Propose categories with AI" next to "Sort 15 unsorted with AI". Is the 15 videos or categories? What is the difference?
- **Not wanted:**
  - **Separate combined categories.** Combined names only happen when categories were made from a playlist or library; they are not a normal state.
  - **Split with AI** buttons. If a user wants to split a category, a plain command is enough.
- **The brief:** "Don't over-engineer; what the user actually wants; useful and simple."

## Decisions (orchestrator, for the user to confirm with the plan)
1. **One AI button with a clear name.**
   - With categories: **Sort N unsorted videos with AI**. It puts unsorted *videos* into the existing categories, as today.
   - Videos that fit no category are no longer a dead end. The same run then proposes **new categories for those videos only**: single-topic, led by the About you interests. They show in the existing proposal panel for the user to accept or dismiss.
   - So "propose" is no longer a separate step.
2. **No categories yet:** the same button reads **Create categories from my interests**. It runs today's proposal on the whole library: the interests decide the topics, and the videos show which ones are used. Without interests, it says to fill in About you first.
3. **No "propose from scratch" button once categories exist.** Rebuilding the whole set is rare; the user deletes categories, and the empty state then offers creation again.
4. **Splitting is a plain row command.**
   - A category whose name joins topics ("Health, Fitness & Wellness") shows **Split into topics** next to Delete. No other category shows it.
   - It splits by the name, with no AI guessing names: Health, Fitness, Wellness. An existing topic is reused.
   - After a confirm listing the result, the old category is replaced, and its videos get AI suggestions (when an AI is set up), reviewed as usual.
   - This reuses `ai_classifier.separate_topics` and `POST /api/categories/separate` with one name.
5. **Remove:**
   - Split with AI: `split_category`, `run_split`, `/api/categories/split{,/apply,/dismiss}`, the `split` library setting, `viewSplit`, its handlers, `JOB_TEXT.split` and its tests.
   - Separate combined categories: `viewSeparate`, `sep-*` handlers, `S.separate`, the "N categories join several topics" note.
   - Deletion beats addition.
6. **Top row after the change:**
   - **Save and re-sort**;
   - **Add category**;
   - the one AI button (Sort N unsorted videos with AI, or Create categories from my interests, or a "Set up AI sorting →" link when no AI is set up);
   - the "Review N suggestions →" link when suggestions wait.

## Design notes

### A. Sort, then propose for the leftovers (T2, `ai_classifier.py`)
- `discover_categories(..., only_new: bool = False)`:
  - With `only_new`, the prompt says: "These videos fit none of the existing categories. Propose only NEW categories for them; do not repeat existing ones."
  - The result drops entries whose `existing` or `preset` is true. Validation and the one-topic rule are unchanged.
- `run_suggest(scope, library, should_stop)`: after storing suggestions (current code), take the videos it marked no-match (`no_match` list).
  - When `scope == "unsorted"`, `len(no_match) >= LEFTOVER_MIN` (3) and not stopped:
    1. print "N videos fit none of your categories. Asking the AI for new categories for them…";
    2. call `discover_categories(leftover_videos, complete, presets=..., taxonomy=..., interests=..., only_new=True, max_categories=5, max_chars=budget)`.
  - If it returns any, store it as the library's `proposal` (same shape as today, plus `"for_videos": len(no_match)`), and print "Proposed K new categories. Review them on the Categories page."
  - An `LLMError` here prints a `Warning:` line and does not fail the run.
- `run_discover` stays: it powers **Create categories from my interests** (`POST /api/ai/discover`). That endpoint now refuses when the library already has categories (400 "This library already has categories. Sort unsorted videos instead."), so it only serves the empty state.

### B. Remove Split with AI and Separate (T1, server)
- `ai_classifier.py`: delete `split_category`, `run_split`, `SPLIT_SYSTEM`. Keep `_one_topic`, `_topics`, `_same_topic`, `is_combined`, `separate_topics`.
- `dashboard.py`:
  - delete `/api/categories/split`, `/split/apply`, `/split/dismiss`;
  - keep `/api/categories/separate`; it already accepts one name, and the client uses `preview` for the confirm text.
- `llm.py`: remove `split` from `LIBRARY_KEYS` and `public_settings`. A saved `split` value in settings.json is simply ignored; don't migrate.
- `storage.videos_for_ai` `category:` scope stays: Separate uses it.
- Tests: delete the Split tests (`SplitTest`, `test_split_*` in test_ai/test_dashboard) and keep the Separate ones.

### C. Categories page (T3, `web/index.html`)
- **Top row** as in decision 6. The AI button:
  - categories exist → `data-act="ai-suggest"`, label `Sort ${n} unsorted ${n === 1 ? 'video' : 'videos'} with AI`, disabled with today's titles when nothing to sort;
  - no categories → `data-act="ai-discover"`, label "Create categories from my interests". It is disabled when `!ai.interests`, with an inline link "Write your interests in About you first →" (`#/settings/about`).
- **Lede text:** "Categories sort your videos. Keywords sort instantly on this computer; the AI sorts the rest and, for videos that fit nothing, proposes new categories for you to accept."
- **Proposal panel heading:** when `ai.proposal.for_videos`, show "New categories for N videos that fit none". Otherwise keep today's heading.
- **Row:** for `isCombined(name)`, add `<button class="btn-text" data-act="split-topics" data-name>Split into topics</button>` before Delete.
  - `isCombined` mirrors the server: split on `&`, `,`, `+`, `/`, ` and `, giving 2+ non-empty parts.
  - Handler:
    1. `saveTax(collectTax())`;
    2. `GET` preview via `POST /api/categories/separate {names:[name], preview:true}`;
    3. confirm: "Split “X” into A, B and C (C already exists)? Its N videos get AI suggestions to review.";
    4. `POST` without preview, then `load()`; if `queued`, `refreshJob()`.
- **Remove:** `viewSplit` and its call, `viewSeparate`, `separatePreview`, `S.separate`, the joined-topics note, the `sep-*`, `split-cat`, `split-apply` and `split-dismiss` handlers, `JOB_TEXT.split`, and the `[data-sep-name]` change hook.
- The "no categories yet" note stays, worded for the new button.

## Tasks

### T1: Remove Split with AI (server)
- **worker:** codex
- **status:** todo
- **files:** `ai_classifier.py`, `dashboard.py`, `llm.py`, `tests/test_ai.py`, `tests/test_dashboard.py`
- **steps:** Design notes B.
- **acceptance:**
  - [ ] no `split_category`, `run_split` or `/api/categories/split*` remain (grep)
  - [ ] `public_settings` has no `split`
  - [ ] the Separate endpoint and its tests still pass
  - [ ] the full suite passes
- **verify:** `.venv/bin/python -m unittest`

### T2: Sorting proposes categories for videos that fit none
- **worker:** codex
- **status:** todo
- **depends on:** T1
- **files:** `ai_classifier.py`, `dashboard.py` (`/api/ai/discover` refusal), `tests/test_ai.py`, `tests/test_dashboard.py`
- **steps:** Design notes A.
- **acceptance:**
  - [ ] with a fake completer, `run_suggest("unsorted")` that leaves 3+ no-match videos stores a `proposal` with only new categories and `for_videos`
  - [ ] fewer than 3 leftovers: no proposal
  - [ ] a proposal error only warns
  - [ ] `/api/ai/discover` refuses when categories exist and works when empty
- **verify:** `.venv/bin/python -m unittest`

### T3: Categories page: three actions, row split command
- **worker:** codex
- **status:** todo
- **depends on:** T1, T2
- **files:** `web/index.html`
- **steps:** Design notes C.
- **acceptance:**
  - [ ] the top row shows only Save and re-sort, Add category, the one AI button (or its setup link), and the Review link
  - [ ] the empty library shows Create categories from my interests, disabled without interests
  - [ ] Split into topics appears only on combined names and works end to end
  - [ ] no leftover Split or Separate UI
  - [ ] phone width
- **verify:** `.venv/bin/python -m unittest` and a manual check on the test server (copy of the library)

### T4: Docs and check
- **worker:** claude
- **status:** todo
- **depends on:** T1–T3
- **files:** `docs/SETUP.md` (Everyday use rows: create categories, sort, split a combined category; remove the Split with AI and Separate rows), `docs/internal/future/MANUAL-TESTS.md` (S11.6 → the new flow; new session S15), CLAUDE.md (local)
- **steps:** On the test server with a copy of the library:
  1. sort unsorted with the local model and see the leftover proposal;
  2. split one combined category from its row;
  3. check the empty state in a new library.
- **verify:** `.venv/bin/python -m unittest`
