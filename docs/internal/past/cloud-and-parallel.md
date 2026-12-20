# Plan: Local and cloud AI side by side: parallel lanes, a helper AI, and cloud alternatives for every local step

**Goal:**
- Local and cloud AI work **at the same time**:
  - **Lanes:** a cloud task (Claude rates videos) runs while a local one runs (your GPU transcribes), and YouTube reads run beside both.
  - **Helper AI:** one big batch (rate 300 videos, transcribe 40, read slides of 10) is shared between the local model and a cloud model. Each takes the next video as soon as it is free, so the batch finishes sooner.
- Every local-only step gets a **cloud alternative**:
  - **transcription:** Groq Whisper, OpenAI Whisper or Gemini audio;
  - **slide reading:** Claude, Gemini or an OpenAI-compatible vision model;
  - **meaning search index:** Gemini or OpenAI embeddings.

  Local stays the default. A cloud choice is always opt-in, shows its cost first, and is blocked by **Local only**.

**Branch:** feat/cloud-and-parallel (cut from master once the user has decided on feat/remove-playlist)

**Out of scope:**
- Cloud summaries, ratings and Ask: they already work through `settings["tasks"]`.
- Running two *local* tasks at once. One GPU stays one lane, because Whisper and Ollama would fight for its memory.
- Any change to how playlists are read. YouTube reads stay anonymous for per-video work and paced.
- Deepgram, AssemblyAI and other new speech vendors.

## Decisions (2026-10-31, from the user)
- **Parallel:** both lanes and the helper AI.
- **Cloud transcription:** Groq Whisper, OpenAI Whisper and Gemini audio.
- **Other cloud alternatives:** slide reading (vision) and the meaning-search index (embeddings).
- **Local stays the default** ("we are still using local. If it's fine, then let's continue").

## Design notes

### A. Lanes in the task queue (T1, `dashboard.py`)
Today `dashboard.Job` runs one task at a time. It captures output with `contextlib.redirect_stdout`, which is process-wide, so two tasks at once would mix their logs. Job functions call `JOB.stop_requested()` globally.

- **`LANES = ("youtube", "local", "cloud")`:** each lane has its own pending list, worker thread, state, output buffer and stop `threading.Event`. One task runs per lane, so up to three tasks run at once.
- **`lane_for(kind, settings) -> str`** decides the lane when the task is queued:
  - `sync`, `details`, `remove` and any unknown kind → `youtube`.
  - `pull` → `local`.
  - `asr` → `local` if `llm.media_provider(settings, "transcribe") == "local"`, else `cloud`.
  - `visual` follows `media_provider(settings, "slides")` the same way.
  - `embed` follows `media_provider(settings, "embed")` the same way.
  - AI kinds use `llm.is_local(settings, task)`, mapped as:
    - `rate`, `knowledge`: the `rate` task;
    - `summarize`: `summarize`;
    - `suggest`, `discover`, `split`: `categorize`.

    The lane is `local` if that is local, else `cloud`.
  - A task running with a helper AI (section D) uses its **main** provider's lane.
- **`Job.start(kind, label, fn, key=None, lane=None)`:** `lane=None` → `lane_for(kind, llm.load_settings())`. The duplicate check (kind + key) covers every lane. The return value is unchanged: `{id, position}`, where position is the place in its own lane (0 = started now).
- **Output and stop per task (contextvars):**
  - On first use, `sys.stdout` is replaced once by `_RoutedStdout(sys.__stdout__)`. Its `write` sends text to `_OUT.get()` (a `contextvars.ContextVar`) when set, otherwise to the real stdout.
  - Each lane thread sets `_OUT` to its task's buffer, and `_STOP` (a ContextVar) to its task's Event.
  - `Job.stop_requested()` returns `_STOP.get().is_set()`, or False outside a task. Existing job functions keep working unchanged.
  - Helper threads started inside a task must run under `contextvars.copy_context().run(...)`, so their prints reach the same buffer (`parallel.share` does this; section D).
  - `contextlib.redirect_stdout` is removed from `_run`.
- **Auto-embed:** `_run` no longer embeds inline. After a successful task whose kind is in `AUTO_EMBED_KINDS`, it calls `JOB.start("embed", "Update meaning index", run, key="auto")`. The embed goes to its own lane and is queued once, however many tasks finish.
- **Snapshot (keeps the old shape for older code):**
  - `snapshot()` adds:
    - `lanes: [{lane, running, id, kind, label, log, stopping, started_at}]` (every lane, running or idle);
    - `lane` on each `queue` item.
  - The top-level `running/id/kind/label/log/stopping/ok/...` mirror the **most recently started running task**, or else the last finished one, as today.
  - `recent` stays the last 5 finished tasks across lanes, newest first, now with `lane`.
- **Cancel:**
  - `request_stop(task_id)` stops that running task or removes that waiting one.
  - `request_stop(None)` stops **every** running task.
  - `retry` and `dismiss` work per task id as today.
- **SQLite:** `storage.get_connection` passes `timeout=30`, so concurrent writers from two lanes wait instead of failing with "database is locked". No WAL: the data sits on an NTFS drive that was damaged once, so don't change the journal mode.
- **YouTube politeness:** `extractor.YT_LOCK = threading.Lock()`. Hold it around each single YouTube request:
  - `extract_video`, `extract_playlist` (or the yt-dlp call inside them);
  - `local_asr.download_audio`;
  - `local_visual.download_video`;
  - enrich's per-video read.

  Lanes then never hit YouTube at the same moment. The existing pacing sleeps happen **outside** the lock.

### B. Providers and routing for media tasks (T2, `llm.py`)
- **New providers** in `PROVIDERS`, both `kind: "openai"`, so they also work as chat providers:
  - `"groq"`:
    - label "Groq";
    - `env: "GROQ_API_KEY"`;
    - `base_url: "https://api.groq.com/openai/v1"`;
    - `model: "llama-3.3-70b-versatile"`;
    - `models: ["llama-3.3-70b-versatile"]`.
  - `"openai"`:
    - label "OpenAI";
    - `env: "OPENAI_API_KEY"`;
    - `base_url: "https://api.openai.com/v1"`;
    - `model: "gpt-5.4-mini"` (spikes/cloud-media.md);
    - `models: [...]`.

    `openai_compat` keeps its own saved key. Change its `env` to `"OPENAI_COMPAT_API_KEY"` and migrate in `load_settings()`: nothing moves, because saved keys live per provider.
- **Media tasks:** `MEDIA_TASKS` maps each task to its label and allowed providers (`"local"` = this computer):
  - `"transcribe"`: label "Transcription"; `["local", "groq", "openai", "gemini"]`.
  - `"slides"`: label "Slide reading"; `["local", "anthropic", "gemini", "openai", "openai_compat"]`.
  - `"embed"`: label "Meaning search index"; `["local", "gemini", "openai"]`.

  They are stored in the same `settings["tasks"]` dict. Unset means `"local"`. They are **not** added to `TASKS` (those are text completers).
- **`media_provider(settings, task) -> str`:** the saved value if allowed, configured (key present) and not blocked by `local_only`; otherwise `"local"`. A blocked or unconfigured choice falls back to local and never errors.
- **Helpers:** `settings["helpers"] = {"rate"|"summarize"|"transcribe"|"slides": provider}` (unset = no helper).
  - **`helper_for(settings, task) -> Optional[str]`:** the provider, only when configured, not blocked by `local_only`, and different from the main provider of that task.
  - The helper must be **cloud when the main provider is local**, and local when the main one is cloud. Otherwise there is no gain, so None.
- **`public_settings()`:**
  - adds `media_tasks: {task: {label, providers, uses}}` and `helpers`;
  - its provider list includes groq and openai;
  - keys are never included (unchanged rule).
- **`/api/ai/settings`** accepts `tasks.transcribe|slides|embed` (validated against `MEDIA_TASKS`) and `helpers` (validated per task).
- **Prices** (numbers in `spikes/cloud-media.md`: groq turbo $0.04/h, whisper-1 $0.36/h, Gemini audio ≈ $0.09/h, gemini-embedding-001 $0.15/M, text-embedding-3-small $0.02/M):
  - `MEDIA_PRICES = {("groq", "whisper-large-v3-turbo"): per audio hour, ("openai", "whisper-1"): per hour, ("gemini", <model>): per hour}`;
  - per-image token estimates for vision;
  - per-million-token prices for the embedding models.

  R1 fills in the numbers.

### C. Cloud transcription (T3 `cloud_asr.py`, T4 wiring)
- `cloud_asr.transcribe(path, provider, settings, progress=lambda p: None) -> (segments, language)`:
  - `segments`: `[{"start": float, "dur": float, "text": str}]`, the same shape `storage.save_local_transcript` takes.
  - **Prepare:** ffmpeg → mono 16 kHz **MP3 at 32 kbps** (`MEDIA_CACHE/<uuid>_%03d.mp3`; OpenAI refuses OGG), cut into **chunks of `CHUNK_SECONDS = 600`** with `-f segment`. Each chunk is ~2.4 MB, far under every upload limit (20–25 MB). Chunk files are always deleted (`finally`).
  - **groq / openai:** multipart `POST {base_url}/audio/transcriptions`, built with stdlib (`uuid` boundary, `urllib.request`):
    - fields: `model`, `response_format=verbose_json`, `timestamp_granularities[]=segment`, `file`;
    - header `Authorization: Bearer <key>`;
    - models: groq `whisper-large-v3-turbo`, openai `whisper-1` (the only OpenAI model with segment times; it shuts down 2027-02-26, so the OpenAI row's hint says so and recommends Groq).
    - Segment times are offset by the chunk's start. The language comes from the first chunk.
    - 429/5xx are retried up to 3 times with backoff 5, 15 and 45 s. Other errors raise `CloudASRError` with a short message.
  - **gemini:**
    - Each chunk goes as `inline_data` (`audio/mp3`, base64; model `gemini-3.8-flash` unless the saved Gemini model is set) to `generateContent`, with a prompt asking for JSON `[{"start": seconds, "text": "..."}]` in the spoken language plus `"language"`. Use `responseMimeType: application/json`.
    - Validate:
      - starts sorted and inside the chunk;
      - text non-empty;
      - drop bad rows; a chunk with nothing valid raises.
    - `dur` is the gap to the next start.
    - Its timestamps are approximate, and the job log says so once.
  - **Never logs** audio, keys or transcript text; logs only seconds, chunks and the provider.
- **Storage:**
  - Cloud transcripts are saved with the existing `save_local_transcript(vid, segments, language, model=f"{provider}:{model}")`.
  - They keep `source = 'local-asr'`, which now means "made by YourTube's transcription". This avoids touching `_active_source` and every reader.
  - The UI label becomes "YourTube transcript (<model>)" instead of "local transcript".
- **`local_asr.run_asr` (T4):**
  - takes the engine from `llm.media_provider(settings, "transcribe")`;
  - for a cloud engine:
    - skips `available()` (faster-whisper not needed; ffmpeg still is);
    - skips `unload_ollama`, the GPU temperature pause and model loading;
    - calls `cloud_asr.transcribe(path, ...)` per video, instead of decode + `Transcriber`.
  - The opening line names the engine and the estimated cost: "Groq whisper-large-v3-turbo · about $0.12 for 3.1 h of audio. Audio is uploaded to Groq, then deleted here."
- `/api/asr/estimate` (or the existing estimate endpoint for asr; T9 reads which exists) returns `cost` for cloud engines. The client confirms the cost before starting, as rating does.

### D. Helper AI: one batch shared by two AIs (T5 `parallel.py`, used in T5/T6)
- `parallel.share(items, workers: dict[str, Callable[[item], None]], should_stop, on_error) -> dict[str, int]`:
  - one thread per worker name;
  - each thread pulls the next item from a shared `queue.Queue` until it is empty or `should_stop()`;
  - threads run under `contextvars.copy_context().run`, so output and stop reach the task (section A);
  - returns how many items each worker finished;
  - an exception from a worker call goes to `on_error(name, item, exc)` and that worker continues. After 3 consecutive errors, that worker stops and the other carries on.
  - Printing is guarded by one `threading.Lock` so lines don't interleave mid-line.
- **Ratings (`rater.run_rate`) and summaries (`summarizer.run_summarize`):** the per-video body moves into `_rate_one(v, complete, budget, model, context)` and `_summarize_one(...)`.
  - **With no helper:** the same loop as today; the output is unchanged except the counts line.
  - **With a helper:** two workers, each with its own `make_completer`, `context_chars` and `model_for`, built by passing a settings copy where `tasks[task] = helper`.
  - Progress lines carry a short worker tag: `[12/300] 7.5 WATCH Title · Claude`.
  - The summary line gives counts per worker: "300 rated: 212 by Ollama qwen3.5:4b, 88 by Claude Haiku."
- **Transcription and slides (T6):** the same approach. The local worker uses Whisper or the Ollama vision model; the cloud worker uses `cloud_asr` or cloud vision. Downloads are serialised by `YT_LOCK` (section A).
  - Only the **local** worker unloads Ollama and pauses for heat; the cloud worker never touches the GPU.
- **Cost confirmation:** with a helper, the estimate shows the **maximum** cloud cost (as if the cloud did every item) plus "less if the local model keeps up".

### E. Cloud slide reading (T7)
- **`llm.see(settings, provider, image_bytes, prompt) -> str`:** one image plus text, returning text. The request format depends on the provider kind:
  - anthropic: an `image` block, base64 `image/jpeg`;
  - gemini: `inline_data`;
  - openai kind: an `image_url` data URL.

  It uses the provider's saved model (it must accept images; R1 lists the vision-capable defaults) with temperature 0 and a JSON reply requested where the API allows it.
- **`local_visual.read_frame(path, see)`:** `see(image_bytes, prompt) -> reply text`. The JSON parsing and validation stay as they are.
  - `run_visual` builds `see` from `media_provider(settings, "slides")`: local = the current Ollama call (moved into `_ollama_see`), else `llm.see` with that provider.
  - Frames are downscaled to a maximum width of 768 px before a cloud upload (ffmpeg or the existing thumbnail code).
- The opening line names the provider and estimates the cost: frames × image tokens × price.

### F. Cloud meaning index (T8, `embedder.py`, callers)
- **`embedder.embedder_for(settings) -> Embedder`:** an object with `.model` (the cache key), `.docs(texts) -> List[List[float]]` and `.queries(texts) -> List[List[float]]`. Vectors are unit-normalised.
  - **local:** today's Ollama `/api/embed` with `QUERY_PREFIX` for queries; `.model` = the Ollama model name (unchanged, so existing vectors stay valid).
  - **gemini:**
    - `batchEmbedContents` with `taskType` `RETRIEVAL_DOCUMENT` for docs and `RETRIEVAL_QUERY` for queries;
    - `.model = "gemini:<model>"`;
    - batches of 100.
  - **openai:** `POST /embeddings`, `.model = "openai:<model>"`, batches of 256.
- `run_embed`, `retrieval.retrieve`, `asker.check_citations` and `summarizer.related_moments`/`candidates` use `embedder_for(settings)` instead of building the Ollama call themselves.
- **Switching provider** works like switching the local embedding model today:
  - vectors are cached per `.model`, so switching back is instant;
  - the index for the new one is built by an `embed` task.

  The confirm says how many pieces are sent and the estimated cost, and that the library's text goes to that provider.
- `local_only` → always local.

### G. Settings UI (T10, `web/index.html`)
- **Settings → AI by task:** below the text tasks, a "Media" group with three rows (Transcription, Slide reading, Meaning search index). Each row is a select of the allowed providers (`media_tasks`). A provider without a key is disabled with "add a key in Cloud AI". Under each row is one line on what is sent:
  - "Audio is uploaded to Groq and deleted here afterwards";
  - "Slide frames are sent to …";
  - "All indexed text is sent to …".
- **Helper AI:** a select per task (Ratings, Summaries, Transcription, Slide reading) under the heading **"Helper AI (works at the same time)"**, with the hint "Shares big batches with your main AI so they finish sooner. Costs apply to the videos the cloud AI does." Only providers that pass `helper_for`'s rule are offered; otherwise the select shows "None".
- **Cloud AI page:** key fields for Groq and OpenAI, the same as the other providers (env var shown, the key never echoed).
- **Task pill and panel:**
  - the pill shows the number running ("2 running");
  - the panel lists each lane's running task (lane name: "YouTube", "This computer", "Cloud"), its log, and its own Stop button (`POST /api/job/cancel {id}`);
  - waiting tasks show their lane.
- The cost confirmations for transcription and slides use the estimates from sections C and E.

### H. Security and privacy (applies to every task)
- `local_only` blocks every cloud media provider and helper. `media_provider` and `helper_for` fall back to local or None.
- Keys stay server-side. Uploads go only to the provider's configured base URL.
- Audio, chunk files and frames are deleted after use, as today. Nothing new is logged that contains keys, audio or transcript text: `applog` redaction covers the new keys through `set_secret` where keys are loaded.
- No dashboard security check changes: token, `X-YTKB` and Host stay as they are.

## Tasks

### R1: Confirm cloud APIs, models and prices
- **worker:** claude (web research)
- **status:** done (`spikes/cloud-media.md`)
- **files:** `spikes/cloud-media.md` (new)
- **steps:** Check the current official docs for each of the following. Record each with its source link, then update `MEDIA_PRICES` defaults and model names in this plan if they differ.
  1. **Groq** and **OpenAI** `/audio/transcriptions`:
     - models;
     - `verbose_json` segment timestamps;
     - upload limits;
     - accepted formats (ogg/opus);
     - price per hour.
  2. **Gemini audio:**
     - inline size limit;
     - tokens per second of audio;
     - price;
     - the current flash model.
  3. **Vision-capable defaults and image token costs** for Claude (haiku-5-5), Gemini flash and OpenAI.
  4. **Gemini and OpenAI embedding models:**
     - dimension;
     - batch limits;
     - price.
  5. The current small OpenAI chat model name.
- **acceptance:**
  - [ ] every number in sections B–F has a source or is marked "estimate"
  - [ ] no code changes
- **verify:** none (document)

### T1: Lanes, per-task output and stop, auto-embed as a task, SQLite timeout, YouTube lock
- **worker:** claude (concurrency)
- **status:** done
- **files:** `dashboard.py`, `storage.py` (`get_connection` timeout), `extractor.py` (`YT_LOCK` + use), `local_asr.py`/`local_visual.py`/`enrich.py` (hold `YT_LOCK` around the download/read call only), `tests/test_queue.py`
- **steps:** Design notes A.
- **acceptance:**
  - [ ] a `local` and a `cloud` task run at the same time; a second `local` task waits
  - [ ] each task's log holds only its own prints, including prints from threads started with `copy_context().run`
  - [ ] Stop on one lane leaves the other running; `request_stop(None)` stops all
  - [ ] the old snapshot fields still work (existing tests pass); `lanes` and the queue `lane` are present
  - [ ] auto-embed is queued once after two finishing tasks
  - [ ] two threads writing through `get_connection` don't raise "database is locked" in a test that holds a write for 1 s
  - [ ] lane_for unit tests for every kind
- **verify:** `.venv/bin/python -m unittest`

### T2: Groq and OpenAI providers, media routing, helpers in settings
- **worker:** agy
- **status:** done
- **depends on:** R1
- **files:** `llm.py`, `dashboard.py` (`/api/ai/settings` validation only), `tests/test_ai.py`, `tests/test_dashboard.py`
- **steps:** Design notes B.
- **acceptance:**
  - [ ] `media_provider` falls back to local when the provider is unconfigured, not allowed, or blocked by `local_only`
  - [ ] `helper_for` follows the local↔cloud rule, and is None under `local_only`
  - [ ] `public_settings` has `media_tasks` and `helpers`, and never a key
  - [ ] the settings endpoint refuses an unknown provider or task
  - [ ] the openai_compat env rename keeps saved keys
- **verify:** `.venv/bin/python -m unittest`

### T3: Cloud transcription module
- **worker:** agy
- **status:** done
- **depends on:** T2
- **files:** `cloud_asr.py` (new), `tests/test_cloud_asr.py` (new)
- **steps:** Design notes C, the module part only. HTTP goes through one small `_post(url, headers, body, timeout)` that the tests patch.
- **acceptance:**
  - [ ] multipart body correct (fields, file part)
  - [ ] chunk offsets applied
  - [ ] retries on 429 then succeeds
  - [ ] Gemini rows validated (unsorted, outside-chunk and empty rows dropped)
  - [ ] chunk files deleted on success and on error (an ffmpeg-made 25 s tone, cut with `CHUNK_SECONDS` patched to 10; skipped without ffmpeg)
  - [ ] no key in exception text
- **verify:** `.venv/bin/python -m unittest`

### T4: Transcription jobs use the chosen engine
- **worker:** codex
- **status:** done
- **depends on:** T1, T3
- **files:** `local_asr.py`, `dashboard.py` (estimate cost for cloud engines), `tests/test_asr.py`
- **steps:** Design notes C, the `run_asr` and estimate parts.
- **acceptance:**
  - [ ] with `tasks.transcribe = "groq"` and a fake `cloud_asr.transcribe`, `run_asr` saves segments with model `groq:...`
  - [ ] no Ollama unload and no faster-whisper needed
  - [ ] the opening line names the engine and cost
  - [ ] local behaviour unchanged (existing tests pass)
- **verify:** `.venv/bin/python -m unittest`

### T5: parallel.share and helper AI for ratings and summaries
- **worker:** agy
- **status:** done
- **depends on:** T1, T2
- **files:** `parallel.py` (new), `rater.py`, `summarizer.py`, `tests/test_parallel.py` (new), `tests/test_rater.py`, `tests/test_summarizer.py`
- **steps:** Design notes D (ratings and summaries).
- **acceptance:**
  - [ ] with two fake completers (one slow), every video is rated exactly once and both workers do some
  - [ ] the counts line per worker
  - [ ] stop halts both
  - [ ] 3 errors in a row stop one worker and the other finishes
  - [ ] with no helper, the output and behaviour are as today
- **verify:** `.venv/bin/python -m unittest`

### T6: Helper AI for transcription
- **worker:** codex
- **status:** done
- **depends on:** T4, T5
- **files:** `local_asr.py`, `tests/test_asr.py`
- **steps:** Design notes D (transcription): a local worker and a cloud worker share the queue; downloads go through `YT_LOCK`; only the local worker unloads Ollama and cools down. (The slide-reading helper is part of T7.)
- **acceptance:**
  - [ ] with fakes, both engines transcribe, each video once
  - [ ] the model saved per video names its engine
  - [ ] stop works
- **verify:** `.venv/bin/python -m unittest`

### T7: Cloud slide reading (and its helper)
- **worker:** agy
- **status:** done
- **depends on:** T2, T5
- **files:** `llm.py` (`see`), `local_visual.py`, `tests/test_visual.py`, `tests/test_ai.py`
- **steps:** Design notes E, plus the helper from D for `slides`.
- **acceptance:**
  - [ ] the request body per provider kind (anthropic, gemini, openai), with fake HTTP
  - [ ] `read_frame` validation unchanged
  - [ ] the cost line
  - [ ] the helper shares frames between videos, never within one video (a video is one item)
  - [ ] local unchanged
- **verify:** `.venv/bin/python -m unittest`

### T8: Cloud embeddings for the meaning index
- **worker:** agy
- **status:** done
- **depends on:** T2
- **files:** `embedder.py`, `retrieval.py`, `asker.py`, `summarizer.py`, `local_setup.py` (`embed_status` names the provider), `tests/test_retrieval.py`, `tests/test_ask.py`
- **steps:** Design notes F.
- **acceptance:**
  - [ ] local vectors keep their cache key (no re-embedding after upgrade)
  - [ ] gemini/openai request shapes with fake HTTP (doc and query task types)
  - [ ] switching provider builds a separate cache, and switching back needs no work
  - [ ] retrieval and citation checks use the same embedder as the index
- **verify:** `.venv/bin/python -m unittest`

### T9: Endpoints, lanes for media jobs, estimates
- **worker:** codex
- **status:** done
- **depends on:** T4, T6, T7, T8
- **files:** `dashboard.py`, `tests/test_dashboard.py`
- **steps:**
  1. Make sure every `JOB.start` call for asr/visual/embed/rate/summarize/suggest/discover/split/knowledge gets the right lane (through `lane_for`).
  2. The estimate endpoints for asr, visual and embed (switch) return `cost` and `sends` (what leaves the computer).
  3. The embed provider switch endpoint (reusing the existing embed model switch).
- **acceptance:**
  - [ ] the lanes appear in `/api/job`
  - [ ] the estimates for cloud choices include the cost, and the local ones say free
  - [ ] the switch queues a rebuild for the new provider
- **verify:** `.venv/bin/python -m unittest`

### T10: Settings and task panel UI
- **worker:** codex
- **status:** done
- **depends on:** T9
- **files:** `web/index.html`
- **steps:** Design notes G.
- **acceptance:**
  - [ ] the Media rows and Helper AI selects save and reload
  - [ ] keyless providers disabled with the hint
  - [ ] the Groq/OpenAI key fields
  - [ ] the task pill shows "N running"; the panel shows each lane with its own Stop
  - [ ] cost confirms for cloud transcription/slides/index
  - [ ] AI text and errors escaped
  - [ ] works at phone width
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T11: Check, docs, manual tests
- **worker:** claude
- **status:** done
- **depends on:** T1–T10
- **files:**
  - `docs/SETUP.md` (Cloud AI keys for Groq/OpenAI; Which AI does what: media rows and helper; what is sent; costs; lanes in "See or manage running tasks"; env vars `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENAI_COMPAT_API_KEY`);
  - `docs/internal/future/MANUAL-TESTS.md` (session S14);
  - `SECURITY.md` (what each cloud choice uploads);
  - CLAUDE.md (local).
- **steps:** On a copy of the real library, with the test server on port 8798 (no real keys in tests):
  1. Run a local rating batch and a fake-cloud task together.
  2. Run the helper with Ollama plus a stub cloud.
  3. Check the logs stay separate and Stop works per lane.

  Real Groq/OpenAI/Gemini runs are left to the user (S14).
- **verify:** `.venv/bin/python -m unittest`

## Open questions for the user
- **Budget cap:** should a helper or cloud engine stop when a run would pass a cost limit (for example $1 per task), or is the cost confirmation enough? (Assumed: the confirmation is enough.)
- **Helper preference:** when the cloud helper is much faster, it will do most of a batch, and cost. Should there be a "cloud does at most N per run" limit? (Assumed: no.)
