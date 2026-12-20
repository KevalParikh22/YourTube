# Plan: Speak your interests; AI writes them well

**Goal:** On Settings → About you, the user answers "What are you looking for?" by **speaking** (🎙 button) or typing. Local Whisper turns the voice into text on this computer. The user's AI then turns that rough text into clear learning interests: what to learn, the level, what to skip, and the goals. The result is shown as a suggestion to **Use**, **Edit** or **Discard**; nothing is saved until the user saves. Better interests mean better ratings.
**Branch:** feat/voice-interests
**Out of scope:**
- Learning interests automatically from what the user watches or skips (the user's half-finished sentence "When we are using the app," may point here; to confirm, then plan separately).
- Browser speech recognition (it sends audio to Google; the user chose local Whisper).
- Voice input anywhere else, for example Ask.

## Decisions (2026-10-29, from the user)
- Speech to text: **local Whisper** (faster-whisper, already used for transcripts). Audio never leaves the computer and is deleted right after transcription.
- AI output is a **suggestion** the user accepts, as everywhere in YourTube.

## Design notes

### A. Voice transcription (`voice.py`, new; T1)
- Constants:
  - `VOICE_DIR = os.path.join(local_asr.ROOT, "media_cache", "voice")` (git-ignored through `media_cache/`);
  - `MAX_BYTES = 8_000_000`;
  - `MAX_SECONDS = 180`;
  - `MODEL = ("small", "int8")` on the **CPU**. Short clips don't need the GPU, and the CPU path keeps Ollama's model loaded for the rewrite step. About 10 s for a 1-minute clip.
- `available() -> bool`: `local_asr.available()`.
- `_model()`: a module-level `WhisperModel` created once, guarded by a `threading.Lock`; it is reused across calls. Built through `local_asr.Transcriber("small", "cpu", "int8")`, so loading stays in one place.
- `transcribe_clip(data: bytes, mime: str, transcriber=None) -> dict` returns `{"text": str, "language": str, "seconds": float}`. Steps:
  1. Check `len(data)`: zero → `ValueError("No audio received")`; over `MAX_BYTES` → `ValueError("Recording is too long")`.
  2. Write it to `VOICE_DIR/<uuid4>.<ext>`. `ext` comes from `mime`: `webm` for `audio/webm*`, `ogg` for `audio/ogg*`, `m4a` for `audio/mp4*`; anything else → `ValueError("Unsupported audio format")`.
  3. Decode with `local_asr.decode(path)`; an ffmpeg failure → `ValueError("Could not read the recording")`.
  4. More than `MAX_SECONDS * 16000` samples → `ValueError("Recording is too long (3 minutes at most)")`.
  5. Transcribe with `transcriber or _model()`: segments are joined with spaces, and the language comes back with them.
  6. Always delete the file (`finally`).

  An empty transcript → `ValueError("No speech was heard. Try again a little closer to the microphone")`. The single lock also means one clip is transcribed at a time.
- The transcript text is **never logged**. Errors log only the reason and the clip length.

### B. Endpoint, body limit, state flag (T1)
- `dashboard.py`:
  - **Body limit:** `MAX_BODY = 12_000_000`. In `_body`, a `Content-Length` over `MAX_BODY` raises a new `BodyTooLarge` exception. `_do_post` turns it into 413 `{"error": "Request too large"}`. It must refuse before reading the body. Applies to every POST.
  - `POST /api/voice/transcribe {audio: <base64>, mime: str}`:
    - Answers 503 `{"error": "Voice input needs local transcription. Run: bash scripts/setup.sh --local-ai"}` when `voice.available()` is false.
    - Bad base64 (`binascii.Error`) → 400 "Could not read the recording". A `ValueError` from `transcribe_clip` → 400 with its message.
    - Otherwise 200 with the dict.
    - It runs synchronously, not in the Job queue: a clip takes seconds, and the user is waiting at the form.
  - `build_state()` adds `"voice": voice.available()` at the top level. Cache it once per process: `find_spec` + `which` are cheap, but state is built often.

### C. AI rewrite into interests (`interests_ai.py`, new; T2)
- `llm.TASKS` gains `"interests": "About you"`. `llm.TASK_FOLLOWS["interests"] = "rate"`: unset, it uses the ratings AI. The AI by task page lists it automatically through `task_labels`.
- `draft_interests(text: str, current: str, context: dict, complete) -> str`:
  - `text`: the user's spoken or typed answer. `strip()`; 3–4,000 characters, else `ValueError`.
  - `current`: the existing interests (may be empty). The draft keeps what still applies and folds in the new answer.
  - `context = {"library": name, "categories": [names], "language": settings["language"]}`.
  - The **system prompt** asks for plain text only, no Markdown headings, four short labelled lines, 400–900 characters in total, in the same language as the user's text:
    ```
    Learn: <topics, concrete and specific>
    Level: <beginner / intermediate / advanced, per area if mixed>
    Skip: <what is not wanted; "nothing specific" if none>
    Goal: <why: job, project, exam, curiosity>
    ```
    It also tells the model: use only what the user said or what the current interests say; never invent topics; keep the user's own terms (tool names, languages); the categories are context for vocabulary, not topics to add.
  - **Validation of the reply:**
    - Strip code fences and surrounding quotes, and collapse 3+ newlines.
    - An empty reply or one under 3 words → `ValueError("The AI returned nothing useful. Try again or write it yourself")`.
    - Cut at 2,000 characters on a line boundary.
  - Returns the text.
- `POST /api/interests/draft {text, current?, library}`:
  - If `llm.is_configured(settings, "interests")` is false → 400 "Choose an AI for About you in Settings → AI by task".
  - Builds `context` from the library (`llm.for_library`, `load_taxonomy(library=)`), calls `draft_interests` with `llm.make_completer(settings, "interests")`, and returns `{"interests": str}`.
  - AI or network errors → 502 with a short message. The output is never saved here.

### D. Client (T3, `web/index.html`, `viewAbout` only plus handlers)
- Above the Learning interests field, a card **"What are you looking for?"**:
  - **Textarea `#ai-look`** (placeholder: "Say or type it in your own words: what you want to learn, your level, what to skip, and why").
  - **🎙 Record** (`data-act="voice-rec"`, `aria-label="Record your answer"`). It is shown when `S.data.voice` is true. When false, it shows disabled with a tooltip giving the setup command.
  - **Write my interests with AI** (`data-act="interests-draft"`), disabled when `#ai-look` is empty.
- **Recording:**
  - `navigator.mediaDevices.getUserMedia({audio: true})`, then `MediaRecorder`, preferring `audio/webm;codecs=opus` (check with `MediaRecorder.isTypeSupported`, then `audio/ogg`, then `audio/mp4`).
  - While recording, the button becomes **■ Stop** with a `m:ss` timer and a pulsing red dot. It stops by itself at 3:00.
  - Escape stops; it does not discard.
  - On stop: the tracks are stopped (the mic light goes off), the blob is read as base64, and the client posts `/api/voice/transcribe`. "Transcribing…" shows on the button meanwhile.
  - The text is **appended** to `#ai-look`, so several recordings add up, and focus moves to the textarea.
  - Errors: permission denied → inline message "Allow the microphone for this page (the address bar's site settings), or type instead". Others go to an inline error under the card, plus a toast.
- **Draft:**
  - Posts `/api/interests/draft {text: #ai-look, current: #ai-interests}`, with a spinner on the button.
  - The result shows in a suggestion box under the card: a `<pre>`-like block with the text escaped, and **Use this** (fills `#ai-interests`, updates the counter, scrolls to it, focuses the Save button; does not save), **Edit** (fills it and focuses the textarea), **Discard**.
  - The existing interests validation and Save stay as they are.
- `#ai-look` text lives in `S.about.look` while the page is open; it is not stored.

## Tasks

### T1: Voice transcription endpoint and request size limit
- **worker:** codex
- **status:** done
- **files:** `voice.py` (new), `dashboard.py`, `tests/test_voice.py` (new)
- **steps:** Design notes A and B.
- **acceptance:** [ ] a fake transcriber turns a short ffmpeg-generated clip into text (skip the test when ffmpeg is missing); [ ] the temp file is gone after success and after failure; [ ] empty, oversized, bad base64, unsupported mime and too-long clips give clear 400s; [ ] 503 when unavailable; [ ] 413 for an oversized body before reading it; [ ] `/api/state` has `voice`; [ ] transcript text not in the log.
- **verify:** `.venv/bin/python -m unittest`

### T2: AI rewrite into interests
- **worker:** agy
- **status:** done
- **files:** `interests_ai.py` (new), `llm.py` (task), `dashboard.py` (endpoint), `tests/test_interests_ai.py` (new)
- **steps:** Design notes C.
- **acceptance:** [ ] the prompt includes the text, current interests and categories; [ ] the reply is cleaned (fences, quotes) and cut at 2,000 on a line boundary; [ ] errors for short input, an empty reply and an unconfigured AI; [ ] the `interests` task follows `rate`; [ ] the endpoint never saves.
- **verify:** `.venv/bin/python -m unittest`

### T3: About you card: record, transcribe, draft, use
- **worker:** codex
- **status:** done
- **depends on:** T1, T2
- **files:** `web/index.html`
- **steps:** Design notes D.
- **acceptance:** [ ] record → stop → text appears; [ ] Draft → suggestion → Use fills interests without saving; [ ] the mic is released after stop; [ ] a disabled mic with a hint when voice is unavailable; [ ] AI and transcript text escaped; [ ] keyboard reachable with labels.
- **verify:** `.venv/bin/python -m unittest` and a manual check

### T4: Check, docs, manual tests
- **worker:** claude
- **status:** done
- **depends on:** T1–T3
- **files:** `docs/SETUP.md` (About you: voice and AI drafting; the "About you" task in AI by task), `docs/internal/future/MANUAL-TESTS.md` (session S10), `SECURITY.md` (voice stays local and is deleted)
- **steps:** Check end to end on the real dashboard. Use a generated speech clip (for example `espeak-ng`, or Whisper on an existing local audio file) through the endpoint; a real microphone is left to the user (S10).
- **verify:** `.venv/bin/python -m unittest`
