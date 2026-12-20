# YourTube setup guide

Everything you need to install, configure and run YourTube on your own computer. YourTube runs **locally**: your library, YouTube sign-in and API keys never leave your machine.

---

## 1. Requirements

| | Minimum | Notes |
|---|---|---|
| Operating system | Linux, macOS or Windows 10/11 | The setup script is tested on Linux. The Windows script is not yet tested. |
| Python | 3.10 or newer | `python3 --version` |
| Disk | About 300 MB for the app | Plus 2–7 GB per local AI model, if you use one |
| ffmpeg | Optional | Needed later for local transcription and slide reading (Phase 2.5) |
| GPU | Optional | A graphics card with 4 GB or more makes local AI fast: NVIDIA, AMD Radeon or Apple Silicon (see **Graphics cards** (section 5)). Without one, local models run on the CPU, more slowly. |
| Browser | Firefox, Chrome, Chromium, Brave or Edge, signed in to YouTube | Only needed for private playlists and Watch Later |

---

## 2. Quick start

### Choose how to run it

| | Native (recommended) | Docker (optional) |
|---|---|---|
| Linux | `setup/setup.sh` | Works; GPU only for the AI in Ollama on the host |
| macOS | `setup/setup.sh` | Works, but no Apple GPU inside Docker |
| Windows | `setup\setup.ps1` (not yet tested) | Works with Docker Desktop |
| Private playlists and Watch Later | Reads your browser's sign-in | Needs a `cookies.txt` export (expires) |
| Local transcription | Yes (GPU on NVIDIA, AMD Radeon, Apple Silicon) | No (the image stays small) |

Pick **native** unless you don't want Python on your computer, or you only use cloud AI and public playlists. Docker is described in **Docker (optional)** (section 3).

Download the setup script from the dashboard (**Help** page, ? icon) or use the copy in `setup/`, then run it **inside the YourTube folder** (the one containing `dashboard.py`).

**Linux and macOS**

```bash
bash setup/setup.sh              # the app only
bash setup/setup.sh --local-ai   # the app plus local AI (Ollama and a model that fits your computer)
bash setup/setup.sh --local-ai --service   # recommended: also keep the dashboard running (see "Keep it running")
```

**Windows (PowerShell)**

```powershell
powershell -ExecutionPolicy Bypass -File setup\setup.ps1            # the app only
powershell -ExecutionPolicy Bypass -File setup\setup.ps1 -LocalAI   # the app plus local AI
powershell -ExecutionPolicy Bypass -File setup\setup.ps1 -LocalAI -Service   # also keep it running (not yet tested)
```

With `--service` the dashboard is now running and opens in your browser, and you can skip the next command. Otherwise start the dashboard. It opens in your browser through its **access link** (`http://127.0.0.1:8765/?t=…`, also printed in the terminal). The link carries a private token, so other people using the same computer can't open your dashboard. After the first visit your browser remembers it, and plain http://127.0.0.1:8765 works.

```bash
.venv/bin/python dashboard.py              # Windows: .venv\Scripts\python.exe dashboard.py
```

### Keep it running

Instead of starting it by hand each time, install it as a background service. It starts when you log in and restarts by itself if it crashes. If the YourTube folder is on a drive that mounts after login, the service keeps retrying every 15 seconds until the folder is there.

```bash
bash setup/service.sh install      # Linux (systemd user service) and macOS (LaunchAgent)
bash setup/service.sh open         # open the dashboard with its access link
bash setup/service.sh status       # is it running?
bash setup/service.sh uninstall    # stop it and remove the service
bash setup/service.sh restart      # run the new code after an update
bash setup/service.sh update       # git pull, refresh dependencies, then restart
```

Add `--port 8766` to `install` and `open` to use another port. On Windows: `powershell -ExecutionPolicy Bypass -File setup\service.ps1 -Install` (also `-Open`, `-Status`, `-Restart`, `-Uninstall`; not yet tested). After updating YourTube, restart the service so it runs the new code: `bash setup/service.sh restart` on Linux and macOS, `setup\service.ps1 -Restart` on Windows. `update` needs a git checkout and the service installed (without the service it only updates).

Starting `dashboard.py` while it already runs prints "YourTube is already running on port 8765" and exits; open it with `bash setup/service.sh open` or `.venv/bin/python dashboard.py --print-url`.

### What the setup script does

| Step | What happens | Asks first? |
|---|---|---|
| 1. Python | Checks for Python 3.10 or newer | — |
| 2. Environment | Creates `.venv` and installs `requirements.txt` (yt-dlp, anthropic, and secretstorage on Linux) | No (only inside the project folder) |
| 3. ffmpeg | Checks that it is installed and tells you how to install it if not | — |
| 4. Ollama *(local AI only)* | Installs Ollama with its official installer (Linux) or `winget` (Windows), then starts it | **Yes**. The installer may ask for your password |
| 4b. Local transcription *(local AI only)* | Installs faster-whisper from `setup/requirements-local.txt` (about 400 MB; plus mlx-whisper on Apple Silicon). With an NVIDIA GPU also `setup/requirements-nvidia.txt` (CUDA libraries, about 1 GB more). With an AMD GPU it points you to **Graphics cards** (section 5). The speech model downloads on first use (~1.6 GB) | **Yes** |
| 5. Model *(local AI only)* | Downloads the model that fits your GPU and makes it YourTube's default AI | **Yes** |
| 6. Embedding model *(local AI only)* | Downloads `qwen3-embedding:0.6b` (0.64 GB) for questions and search by meaning | **Yes** |
| 7. Service *(`--service` only)* | Installs the background service (see "Keep it running") and opens the dashboard | No (only files in your user folder) |
| Done | Prints the local AI check | — |

The script is safe to run again: every step skips what is already done.

### Script options

| Option | Linux/macOS | Windows | Effect |
|---|---|---|---|
| Local AI | `--local-ai` | `-LocalAI` | Also install Ollama and a model |
| No questions | `-y` / `--yes` | `-Yes` | Answer "yes" to every question |
| Keep it running | `--service` | `-Service` | Start the dashboard at login and restart it after a crash |
| Choose the model | `YTKB_MODEL=qwen3.5:2b bash setup/setup.sh --local-ai` | `$env:YTKB_MODEL="qwen3.5:2b"` | Use this model instead of the recommendation |
| Help | `--help` | — | Show usage |

---

## 3. Manual setup (without the script)

```bash
# 1. Environment and dependencies
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
#    Debian/Ubuntu without python3-venv:
#    python3 -m venv --without-pip .venv && python3 -m pip --python .venv/bin/python install -r requirements.txt

# 2. Optional: local AI
curl -fsSL https://ollama.com/install.sh | sh     # macOS/Windows: https://ollama.com/download
ollama serve                                      # if it isn't already running as a service
.venv/bin/python local_setup.py                   # check this computer and see the recommended model
.venv/bin/python local_setup.py --pull qwen3.5:4b # download a model
.venv/bin/python local_setup.py --use qwen3.5:4b  # make it the default AI

# 3. Run
.venv/bin/python dashboard.py
```

### Docker (optional)

Install Docker (Docker Desktop on Windows and macOS), then inside the YourTube folder:

```bash
mkdir data                                  # your library, settings and logs live here
docker compose -f setup/docker-compose.yml up -d --build                # build and start; it restarts by itself
docker compose -f setup/docker-compose.yml exec yourtube python dashboard.py --print-url   # the access link to open
```

- **Your data** is in `./data` (database, settings, categories, logs, slide thumbnails). Back it up like `yt_kb.db`. Create the folder yourself before the first start. On Linux the container runs as user 1000; if your user ID is different, start it with `YTKB_UID=$(id -u) YTKB_GID=$(id -g) docker compose -f setup/docker-compose.yml up -d`.
- **Only this computer can open it:** the port is published as `127.0.0.1:8765`. Don't change it to `8765:8765`: that puts the dashboard on your network, where the localhost check doesn't protect it.
- **Private playlists and Watch Later:** the container can't read your browser's sign-in. Export a `cookies.txt` for youtube.com with a browser extension, save it as `data/cookies.txt`, and choose *cookies.txt file* with the path **`/data/cookies.txt`** when adding the playlist. The export expires after a while; export it again when syncs fail. Public playlists need nothing.
- **Local AI:** run Ollama on the computer itself, not in Docker. The container reaches it at `host.docker.internal:11434` automatically (`YTKB_OLLAMA_URL`); an address you saved in Settings → Local AI wins. Local transcription is not in the image.
- **Update:** `git pull && docker compose -f setup/docker-compose.yml up -d --build`. **Stop:** `docker compose -f setup/docker-compose.yml down` (your data stays in `./data`).

---

## 4. Adding playlists and signing in to YouTube

YourTube **only reads** your playlists. It never adds, removes or reorders anything on YouTube.

| Playlist type | Sign-in needed | How |
|---|---|---|
| Public or unlisted | No | Paste the link or ID |
| Private, or Watch Later (`WL`) | Yes | Use your browser's YouTube sign-in |

In the dashboard: **Playlists → Add or sync a playlist**, then choose **Detect my browser login**.

On the command line:

```bash
.venv/bin/python main.py --list                       # your playlists and their IDs (uses your browser sign-in)
.venv/bin/python main.py WL --browser auto            # Watch Later
.venv/bin/python main.py PLxxxxxxxx --browser auto    # any playlist by ID
.venv/bin/python main.py PLxxxxxxxx --browser firefox # a specific browser
.venv/bin/python main.py PLxxxxxxxx --cookies cookies.txt
```

**Notes by system**

- **Linux:** Chrome cookies need the `secretstorage` package (in requirements.txt) and an unlocked keyring; Firefox works without.
- **Windows:** Chrome, Edge and Brave use app-bound encryption, so their cookies usually can't be read; use Firefox or a cookies.txt export. The setup script is `setup\setup.ps1` (not yet tested on Windows).
- **macOS:** reading Chrome cookies triggers a Keychain prompt; allow it, or use Firefox.
- **Several Google accounts:** "Detect" tries each browser signed in to YouTube until one can read the playlist (one that returns it empty is used only if none returns videos). If the playlist belongs to an account not signed in to any browser, sign in with that account, or export a `cookies.txt` while it is active. Listing your playlists (`--list`) still uses the first signed-in browser. On the Playlists page, each playlist's own **Sync** button syncs that playlist again with the sign-in it last used; to add another playlist, paste its link in the box and use the main **Sync** button.
- **Keep `cookies.txt` private.** It works like your password.

---

## 5. AI setup

AI is optional. Without it, categories come from keywords. With it you get proposed categories, per-video category suggestions, and **watch ratings** (Watch / Skim / Skip with a reason and a summary). The AI only suggests: nothing changes until you accept it.

### Local AI (free, private, offline)

Set it up with `bash setup/setup.sh --local-ai`, or on **Settings → Local AI** → *Local AI on this computer* → **Download** → **Use**.

| Your GPU memory | Recommended model | Download | Notes |
|---|---|---|---|
| 8 GB or more | `qwen3.5:9b` | 6.6 GB | Best quality that fits |
| 4 GB | `qwen3.5:4b` | 3.3 GB | Default recommendation; reads text and images |
| Less than 4 GB, or CPU only | `qwen3.5:2b` | 2.7 GB | Faster, less accurate |

Any Ollama model can be downloaded by name in Settings → Local AI (for example `gemma4:e2b`).

- **Context size** (Settings → Local AI → Ollama → Edit): how much transcript the model reads at once. The default is 8192 tokens. Larger values use more memory.
- **Local only** (Settings → Local AI): blocks every cloud AI, so nothing is sent off your computer.

### Questions and search by meaning

**Ask** and **Search → By meaning** match pieces by what they mean, in any language, using a small local embedding model. Without it they still work with keywords only.

Settings → Local AI → *Local AI on this computer* → **Meaning-based search**:
- **Download** the embedding model (`qwen3-embedding:0.6b`, 0.64 GB, recommended; `qwen3-embedding:4b`, 2.5 GB, matches better but indexes about 5× slower). The index is built right after the download.
- The status line shows how many pieces are indexed. The index updates when you click **Update index** (here, or on the Search and Ask pages, which say how many pieces are not indexed yet). To update it after every sync, details fetch, transcription, slide reading, rating and summary instead, tick **Update the meaning index automatically after each task** in Settings → AI by task (off by default: with a cloud embedding AI each update is a paid call that counts toward its rate limit).
- **Rebuild** embeds everything again (for example after an Ollama or model update). **Use** switches to another downloaded model and re-indexes the library with it; vectors from the old model are dropped.

Command line: `ollama pull qwen3-embedding:0.6b`, then `.venv/bin/python main.py --embed`. Choose another model with `.venv/bin/python local_setup.py --use-embed MODEL`.

### Local transcription (videos without usable captions)

For videos with **no captions**, or captions in the **wrong script** (for example English speech that YouTube auto-captioned in Devanagari), YourTube can transcribe the audio on your computer with Whisper.

- **Run it:** Playlists → *Video details and transcripts* → **Transcribe N videos locally** (shows the audio length and an estimate), or **Transcribe locally** in a video's panel.
- **What happens:** only the original-language audio is downloaded, anonymously; the AI model is unloaded from the GPU; Whisper transcribes; and the audio is deleted. Each transcription task runs in its own process: Whisper and the graphics-card libraries (about 1.5 GB) are freed when it ends, and the dashboard itself stays around 60 MB. **Stop** ends it at once; videos already finished stay saved, and the interrupted one is transcribed next time.
- **Speed:** on an RTX 3050 (4 GB) about 2.5 min per hour of audio on the GPU (`large-v3-turbo`); on the CPU (`small`) about 10–16 min per hour (16 min measured on a Ryzen 7 7730U laptop). Choose the model in Settings → Local AI (*Speech-to-text model*; Auto picks by device).
- **No speech:** if Whisper hears nothing (music or silence), the panel says so and offers **Try again**; the batch does not pick that video again.
- **Both kept:** when a video already has captions, both transcripts are stored. The video panel's *Transcript used for search, ratings and summaries* switch picks which one counts. After switching, use **Rate again** to refresh that video's rating.
- **Needs:** `faster-whisper` (installed by `setup/setup.sh --local-ai`) and ffmpeg. Which graphics cards it uses: see **Graphics cards** (section 5).

### Graphics cards

| Card | Local AI (Ollama) | Local transcription | Slide reading |
|---|---|---|---|
| **NVIDIA** | GPU | GPU (faster-whisper, CUDA; `setup/requirements-nvidia.txt`) | GPU (through Ollama) |
| **AMD Radeon** RX 6000 / 7000 / 9000 | GPU (ROCm; on Windows RX 7000 only, others through Vulkan) | GPU after a manual step (below); otherwise CPU | GPU (through Ollama) |
| **Apple Silicon** (M1 and later) | GPU (Metal) | GPU (mlx-whisper, installed automatically) | GPU (through Ollama) |
| **Intel** Arc / integrated | Usually CPU (Ollama's Intel support is unofficial, through Vulkan) | CPU | Follows Ollama |
| Older AMD laptop graphics (e.g. Vega in Ryzen 5000) | CPU | CPU | CPU |
| No graphics card | CPU | CPU | CPU |

Settings → Local AI → *Local AI on this computer* shows the card YourTube found and sizes the recommended model to it. Apple Silicon shares memory with the system, so about 65 % of it counts as graphics memory.

**AMD: transcription on the GPU (manual, not yet tested).** faster-whisper runs on AMD cards through CTranslate2's ROCm build:
1. Install AMD's ROCm 7.2 runtime (Linux: AMD's `amdgpu-install`; Windows: the ROCm 7.2 wheels from AMD, since the 7.1.1 HIP SDK installer doesn't work with it).
2. Download `rocm-python-wheels-Linux.zip` or `rocm-python-wheels-Windows.zip` from the latest release at https://github.com/OpenNMT/CTranslate2/releases, unzip it, and install the wheel for your Python version: `.venv/bin/python -m pip install --force-reinstall --no-deps ctranslate2-*.whl`.
3. Restart YourTube. The next transcription job's first line says it runs on the GPU.

### Slides, whiteboards and on-screen code

Many tutorials put the real content on screen. YourTube can read it with the local vision model (the Ollama model, for example `qwen3.5:4b`, which reads images).

- **Choose videos:** tick **Has slides / whiteboard / on-screen code** in a video's panel, switch on **Slides** for a category (Categories page), or click **Mark N suggested videos** (Playlists page). Suggestions come from titles ("lecture", "explained", "system design"…) and from transcripts where the speaker refers to the screen.
- **Run it:** Playlists → *Slides and whiteboards* → **Read slides for N videos**, or **Read slides now** in a video's panel.
- **What happens:** only the video picture is downloaded (no audio), anonymously, at 480p (720p for small text: Settings → Local AI → *Slide frame quality*). Frames are picked at scene changes and at least every 30 seconds, near-duplicates are dropped, and the vision model reads each frame, skipping frames of a person talking. The video is deleted; small thumbnails (a few KB each) are kept in `frames/`.
- **What you get:** a clickable slide strip and the on-screen text in the video panel; a **Slides** filter in search; slide text in ratings and in exported notes.
- **Speed (RTX 3050):** about 1.5–2 min per 10 min of video, plus the download.
- **Vision model:** Settings → Local AI → *Vision model (slides)*. Only models that can read images can be picked.

### Cloud AI

On **Settings → Cloud AI**, click **Set up** next to a provider, paste the key, then **Save and test**. You can also set the key as an environment variable instead of saving it.

| Provider | Key from | Environment variable | Example models |
|---|---|---|---|
| Claude (Anthropic) | console.anthropic.com | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` (cheapest), `claude-sonnet-5-5`, `claude-opus-5-5` |
| Gemini (Google) | aistudio.google.com | `GEMINI_API_KEY` | `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro` |
| Groq | console.groq.com | `GROQ_API_KEY` | `llama-3.3-70b-versatile`; also cloud transcription (`whisper-large-v3-turbo`, about $0.04 per audio hour) |
| OpenAI | platform.openai.com | `OPENAI_API_KEY` | `gpt-5.4-mini`; also cloud transcription (`whisper-1`, about $0.36 per audio hour, shuts down 26 Feb 2027) and the meaning index (`text-embedding-3-small`) |
| Open-weight (OpenAI-compatible: OpenRouter, Together…) | the host's site | `OPENAI_COMPAT_API_KEY` | depends on the host; set the Server URL too |
| LM Studio (local) | — | — | load a model and start its local server |

### Which AI does what

In **Settings → AI by task** (*Which AI does what*), pick a **Default** AI, then optionally a different one for **Categories**, **Ratings**, **Summaries**, **Questions and answers** and **About you** (drafting your interests). Example: a free local model for categories and Claude for ratings. A rating run shows the estimated tokens and cost before it starts. **Summaries**, **Questions and answers** and **About you** use the same AI as ratings unless you pick one.

**Transcription, Slide reading and Meaning search index** (same table): where the heavy steps run. Each is **This computer** unless you choose a cloud service with a key:

| Step | Cloud choices | What is sent | Rough cost |
|---|---|---|---|
| Transcription | Groq, OpenAI, Gemini | the video's audio (deleted here afterwards) | Groq $0.04, Gemini ≈ $0.09, OpenAI $0.36 per audio hour. Gemini's timestamps are approximate |
| Slide reading | Claude, Gemini, OpenAI, OpenAI-compatible | the slide frames (about 40 for a 30-minute talk) | well under $0.01 per video |
| Meaning search index | Gemini, OpenAI | all indexed text (titles, transcripts, notes…) | about $0.10 (Gemini) or $0.02 (OpenAI) for 9,000 pieces |

Switching the index to another service builds a new index; the old one is kept, so switching back is instant. Every cloud run shows its estimated cost first and asks before it starts. **Local only** (Settings → Local AI) blocks all of them.

**Helper** (the table's second column, for Ratings, Summaries, Transcription and Slide reading): a cloud service when the main AI is local, or this computer when the main AI is cloud. A big batch is shared: each takes the next video when it is free, so the batch finishes sooner, and the task log says which AI did each video. The cost shown before a run is the most the cloud part can cost.

### Settings

Settings has a side menu: **General** (default playback speed and theme, kept in this browser), **About you**, **AI by task**, **Cloud AI**, **Local AI**, **Sync and details**, **Storage** and **Scoring** (how scores are calculated). General also links to the **API reference**.

**About you:**
- **What are you looking for?** Say it (🎙 **Record**, up to 3 minutes; you can record several times) or type it, in your own words. **Write my interests with AI** turns it into four short lines (Learn, Level, Skip, Goal), keeping what still applies from your current interests. **Use this** puts the draft into Interests; nothing is saved until you press **Save**. Voice is turned into text on your computer by Whisper (`small` model on the CPU, about 10 seconds per minute of speech; the first use downloads it, ~0.5 GB) and the recording is deleted right away. The model is loaded for each recording and released afterwards, so it takes no memory in between. It needs local transcription (`bash setup/setup.sh --local-ai`); the browser asks once for microphone access.
- **Interests:** what you want to learn. Ratings favour videos that match. Optional; if filled in, at least 3 words and at most 2,000 characters.
- **Language:** summaries, ratings (reasons, key points, minutes), course parts, knowledge pages and Ask answers are written in this language (default English), even for videos in another language; names, code and on-screen text stay as they are. A summary or rating made in another language says so in the video panel with **Redo in …**, and Settings → About you counts them with a **Redo in …** button for all of them (it shows the cost first). Ones made before the language was saved are not counted.

**Sync and details:** fetch details for new videos after each sync, use descriptions in search and AI, and suggest categories for new videos after each sync.

**Storage:** what YourTube keeps on this computer (the data folder, and the size of the database, slide pictures, media cache, logs, backups and exports), with:
- **Clear** for slide pictures (their text stays), the media cache, and old logs (today's log stays);
- **Back up now:** a copy of the library and your categories in `backups/` (never `settings.json`, so no API keys). The newest 10 are kept;
- **Restore** a backup: only while no task runs. Your current library is backed up first, then replaced; the page reloads;
- **Exports:** every export (CSV, JSON, notes, knowledge pages, answers) is also saved in `exports/`, to download again or delete.
- **Inside the database:** how much of the library file is meaning-search vectors, the search index, transcripts, slide text, AI results and the rest, with **Drop old vectors** when vectors from an embedding model you no longer use are still stored;
- **By playlist:** roughly how much transcript and search data each playlist holds (finished playlists can be archived on the Playlists page);
- **Developer** (only with **Developer mode** on in Settings → General): the path of every data folder with a Copy button, each database table with its rows and size, which protections are on (key values are never shown), and **Open data folder**, which works only from a browser on this computer and not in Docker.

**API reference** (Settings → General, or `/docs/api`): every endpoint the dashboard uses, with **Try it out**. It runs against your real library, works offline and needs the same access link. The description is `docs/openapi.json`, also served at `/api/openapi.json`.

### Getting around

The top bar holds the main pages and, on the right, a light/dark switch (moon or sun), Search, Settings and Help. On a phone the pages sit on their own row under the bar:

- **Home**: time left and your finish date (set minutes a day, days a week and speed), your next course lesson, today's session, what you're watching, the AI's top picks, and what needs you (suggestions to review, videos to rate, a failed sync, out-of-date knowledge pages, unsorted videos). Opening the dashboard lands here.
- **Courses**: the next part to watch, every course and learning path with its progress and finish date, and long videos you can turn into a course.
- **Library**: every video, with filters, search and actions. Sort by **AI score** and filter by **Watch / Skim / Skip / Not rated**; **Rate N unrated** and **Skip the N AI skips** (with Undo) appear above the list.
- **Knowledge**: topic pages built from summaries. The first time, it shows how: per category **Summarise 5**, then **Build** once 3 videos are summarised.
- **Playlists** and **Categories**.

Old links to Plan and Triage open Home and the Library (sorted by AI score). **Ask** is the round chat button at the bottom right: it opens a small panel, and **Open full page** continues the same conversation on the Ask page. **Help** shows this guide, the downloads and the keyboard shortcuts.

| Key | Action |
|---|---|
| `/` | Search |
| `A` | Ask your library |
| `?` | Show keyboard shortcuts |
| `G` then `H` `O` `L` `K` `Y` `C` `S` | Home, Courses, Library, Knowledge, Playlists, Categories, Settings |
| `G` then `?` | Help |
| `Esc` | Close the dialog, Ask panel or video panel |
| `J` / `K` | Next / previous video in the video panel |

Shortcuts are ignored while you type in a field.

---

## 6. Everyday use

| Task | Dashboard | Command line |
|---|---|---|
| Sync a playlist | Playlists → Sync (a playlist already synced says **Check for new videos**: it reads the playlist again, adds new videos and flags removed ones; nothing changes on YouTube) | `.venv/bin/python main.py <ID> --browser auto` |
| Free the space of a finished playlist | Playlists → a playlist whose videos are all watched or skipped shows **All watched** and **Archive**. The confirm says how much space it frees. Titles, status, notes, ratings and summaries stay; transcripts, slide pictures and search data are deleted, so those videos leave Search and Ask. A video also in an unfinished playlist keeps everything. Set an archived video back to unwatched and its details are fetched again. Nothing changes on YouTube | — |
| Remove a playlist from YourTube | Playlists → **Remove** on its row (**Remove completely** once it is archived; it also frees the space on disk). The dialog counts what happens first. Videos only in that playlist are removed with their subtitles, transcripts, ratings, summaries and slides; ones with your notes keep their notes, title and status (and the notes are downloaded as a .zip first); videos also in other playlists stay. Nothing changes on YouTube. Sync it again later to add it back (its fetched data starts over) | — |
| Follow a channel | Open one of its videos → **Follow channel**, or Playlists → **Followed channels** → paste a channel link, @handle or video link → **Follow**. The videos it has now are not added; every new upload is, at the next check (every 6 hours by default, while the dashboard runs; **Check now** checks at once). New videos go to a source named after the channel, get their details, and are rated and summarised unless you choose less for that channel. **Unfollow** keeps the videos already added. Under **Suggested from what you watch**, channels with 3 or more videos you watched or are watching get a **Follow** button; **Not interested** stops suggesting one | — |
| See new videos from channels you follow | Home → **New from followed channels**: up to 5 unwatched videos added in the last 7 days from channels you follow, newest first. The card is hidden when there are none | — |
| Learn a whole channel | Playlists → **Followed channels** → **Import all** on the channel. It first says how many videos the channel has and what summarising them costs; then it adds them all, fetches their details and transcripts, and summarises them (500 or more wait for the night queue). Topic pages with 3+ summaries then build by themselves; **Knowledge** on that channel (or Knowledge → **Pages from** → the channel) shows them, and **Ask** asks within that channel | — |
| Build all knowledge pages | Knowledge → **Build all (N)** builds every stale topic page and every topic with at least 3 summaries in one queued task; N is how many need building. The button is hidden when nothing needs building and disabled until an AI is set up for summaries | — |
| Remove single videos from YourTube | Library → tick the videos → **Remove from YourTube**. The video and everything YourTube keeps for it go: notes, subtitles, transcripts, slides, ratings, summaries and search data. Nothing changes on YouTube, and a playlist sync will not add it back; adding it again by its own link (Playlists → paste the video link → Sync) does | — |
| Add one video | Playlists → paste the video link → Sync. It goes to the source *Added one by one*, which only grows; its details are fetched right away | — |
| Separate libraries (e.g. Tech, Health, Personal) | Playlists → **Libraries** → Create; move playlists with the Library column; switch at the top of the page. Each library has its own categories, interests, time left, ratings and answers | — |
| See or manage running tasks | The status button in the header: what runs, what waits (Remove), recent results. Tasks run in three lanes at the same time: **YouTube** (syncs, details), **This computer** (local AI, transcription, slides, index) and **Cloud** (cloud AI). Each lane runs one task at a time and queues the rest; each running task has its own log and Stop | — |
| Fetch descriptions, chapters and captions | Playlists → Video details → Fetch | `.venv/bin/python main.py --details 200` |
| Rate videos (Watch / Skim / Skip) | Library → **Rate N unrated** (or Home → Needs you), or tick videos → **Rate selected**, then sort by AI score. A cloud AI that answers "too many requests" or "busy" is waited for and tried again (up to 3 times), and later requests are spaced out so the batch stays under the limit. A used-up daily quota stops the run at once; ratings so far are kept and **Retry** carries on with the rest | — |
| Filter the Library by transcript or summary state | Library → filter chips **Has transcript** (videos with a transcript), **Not summarised** (videos with a transcript that are not summarised yet) and **Summarised**. A card with a transcript shows a **transcript** mark, and an **indexed** mark when search by meaning and Ask can find it; **Not in meaning index** lists the others | — |
| Set a daily cloud AI budget | Settings → Cloud AI → **Daily budget (USD)**: a number from 0 to 1000 (step 0.5), or empty for no cap. It covers every cloud AI, including Claude. Once today's recorded cloud AI cost reaches the budget, cloud work stops cleanly and the budget resets at local midnight. Local models are not affected | — |
| Ratings use less transcript | A rating sends at most 48,000 characters of transcript (about 12k tokens, roughly a 50-minute talk in full). Longer transcripts are sampled evenly across the whole video, so the end still counts, and the prompt says "evenly sampled excerpts". Summaries still use the full budget; local models with a smaller context keep their smaller budget | — |
| Read slides, whiteboards and on-screen code | Mark videos (panel, category **Slides** switch, or suggestions), then Playlists → Read slides | — |
| Transcribe videos without usable captions on this computer | Playlists → Transcribe N videos locally, or a video's panel. If Whisper hears no speech (music or silence), the panel says so and offers **Try again**; the batch doesn't pick that video again | — |
| Search titles, chapters, transcripts, summaries and notes | Search box in the header (or press `/`), then click a hit to jump to that moment. Tick **By meaning** to also find the same idea in other words or another language | — |
| Ask a question across your videos | **Ask** → type the question → click a number in the answer to play that moment. Ask follow-ups below the answer ("and where does he show the code?"); **+ New question** starts over. Past conversations stay in the list on the right; **Export note** saves one as Markdown | — |
| Summarise a video | Open it → **Summarise** (or select videos → Summarise selected). About 1–2 minutes per video with a local model. You get a TL;DR, minutes with timestamps, key claims and quotes, check-yourself questions, takeaways, related moments in your other videos, and Learn more (prerequisites, deeper, other views, YouTube searches). A second call then checks the summary against the transcript and fixes what it got wrong (`summary_check`) | — |
| Check how accurate a summary is | Open the video's full page → **Summary** → **Check with Gemini** (or **Settings → Scoring** → **Check 5 random short videos**). Gemini watches the video on YouTube and judges 5 statements from its summary and rating as right, partly right or wrong, with what the video really says and anything important the summary left out. It needs a Gemini key, sends the video link and the statements to Google, and takes 1–3 minutes a video. Settings → Scoring shows the average per model that wrote the notes. The check never changes a summary or rating | Gemini key |
| Create your first categories | A new library has none. Write what you want to learn in Settings → **About you**, then Categories → **Create categories from my interests**: one category per interest your videos cover, each a single topic ("Fitness", not "Health & Fitness"). Review and apply, or **Add category** yourself | — |
| Sort videos into categories | Categories → **Save and re-sort** sorts by keywords, instantly. **Sort N unsorted videos with AI** places the rest; if 3 or more fit no category, the same run proposes new categories for them, which you accept or dismiss. Nothing moves until you accept (Library → AI suggestions) | — |
| Split a category that joins topics ("Health, Fitness & Wellness") | On its row: **Split into topics** → confirm. It becomes Health, Fitness and Wellness (a topic you already have is reused), and its videos get AI suggestions to review | — |
| Turn a long video into a course | **Courses** tab (top bar, or `G` then `O`) → **Make a course** lists unwatched videos longer than 40 min (they need a transcript): choose a pace (parts a week, or minutes a day) → **Make course**. The video panel's **Make a course** does the same. It is split into 20–40 min parts (at chapters, else at pauses in the speech), and each part gets a summary, a one-line **Remember** recap, key points with timestamps, 1–3 tasks (Try, Build, Decide or Read, each with a time estimate and how you know it is done), the tools, links and terms it names (with the moment they come up; a link only when the video says the address), and a 2–3 question quiz, using the Summaries AI (one call per part, plus one for the course overview; with the night queue on, a long video waits for the night). The course page opens at once and shows each part as soon as it is written; if the task stops (Stop, or a used-up AI quota), **Continue** writes only the missing parts and keeps your ticks. The course page shows **What you'll learn** (outcomes, who it is for, what to know first), an **Up next** card with the next part in full and **Mark part watched**, then **All parts** by week (or day, with a daily pace, counted at your playback speed): click a part to open it. The heading gives the date you finish at that pace. **▶ Watch** plays from the part's start; ticks for watched parts and done tasks are saved, and **My notes** under each part saves your own notes when you click away (they are in the export too). Under **Check yourself**, a wrong answer offers **▶ Replay the moment** (the video at the point that explains it) and you can try again; right answers are saved. **More** → **Skip what you know** asks one question per part you have not watched; parts you answer right are ticked as known, so the plan and finish date only count the rest. **More** → **Rewrite with the new format** writes a course made before 2026-12-20 again with recaps, tasks with times, and tools and terms (same parts; ticks on parts and your notes are kept, task and quiz ticks start again). Change the pace there, **Export Markdown**, or **More** → **End course** (the parts stay). Home shows the **Next lesson** at the top; the Courses tab lists every course and learning path with its progress and finish date. Summarising a video too long for one AI call also makes these parts first and writes the summary from them, so a course on it later costs only the overview call | — |
| Follow several videos as one plan (learning path) | Library → tick 2 or more videos (in the order you want them, as listed) → **Make a learning path** → name it. Or, for a whole playlist (2 to 50 videos), click **Learning path** on its row in Playlists: the path is named after it and keeps its order. Videos without a course get one first (one AI task; their parts appear as they are written). The path page (**Courses** tab → **Learning paths**) lists every part of every video by week or by day with one pace and one finish date; ticks are the same as on each video's course page (**Open course** for its quiz and actions). **Reorder videos** (↑/↓) changes the order and the weeks at once; **Export Markdown** saves the whole plan as one file. **Rename** or **Delete path** there; deleting keeps the courses | — |
| Mark videos you watched on YouTube | Playlists → **Watched on YouTube** → **Check my YouTube history** (uses the Sign-in chosen for syncing; needs a browser login or cookies.txt). It reads the newest 300 videos of your YouTube watch history, read-only. Library videos found there that aren't marked watched show on Home under **Watched on YouTube?**: **Watched**, **Not watched** (never suggested again), or all at once. YouTube's history only says you opened a video, not that you finished it | — |
| See your week (weekly digest) | Home → **This week**: videos added, finished and skipped in the last 7 days, the time left and the new finish date at Home's minutes a day, days a week and speed. **Download as Markdown** saves it as a note (with your top picks and one question to review); a copy goes to `exports/` | — |
| Remember what you watched (daily review) | Home → **Daily review**: up to 3 questions a day from the summaries of videos you watched or are watching. **Show answer**, then **I knew it** or **Not yet**; **Watch the answer from …** opens the moment that explains it. A question you knew comes back later each time (after 3, 7, 16, 35, then 90 days); one you didn't comes back tomorrow. It appears once a watched video has a summary (Summarise in the video panel) | — |
| Set a target with a date (learning goal) | Home → **Goals** → **Add a goal**: name it, pick an optional due date and the categories it covers (every video in them counts, including ones a later sync adds). For single videos: select them in the Library → **Make a goal**. Each goal shows videos watched, time left at your speed, the finish date at Home's minutes a day and days a week, and whether that makes the due date (if not, about how many minutes a day would), plus the next video to watch. **Mark reached** moves it to the reached goals; Delete keeps its videos | — |
| Look around before adding your own (sample library) | An empty Home shows **Welcome to YourTube** with three steps (add a playlist, choose an AI, rate) and **Try the sample library**: 8 made-up videos with transcripts, ratings, summaries and two answered questions, written by hand, so search, ratings and Ask can be seen without signing in or setting up an AI. It is its own library (pick it in the library menu at the top); a banner says so, with **Back to my library** and **Remove the sample**. Playlists you add while it is open go to your first library. Removing it deletes the sample videos, the sample answers and anything you did with them. The **Get started** card stays on Home until the three steps are done or you click Hide | — |
| See what works on this computer | Help → **What can I do now?** (also linked from Home's Get started card): what works already (watch time, keyword sorting, title search, and on this computer the meaning index, transcription, slide reading and voice notes) and, for each thing that doesn't, the one step it needs (a free Gemini key or a local model, fetching video details, Whisper, an image-reading model). **Check again** after a change | — |
| Knowledge pages | **Knowledge** tab → **Summarise 5** for a category, then **Build** (or Update) once 3 are summarised → Open; every point links to the moment it comes from; **Export note** for Obsidian | — |
| Ask about one video | Open the video → **Ask about this video** | — |
| Category suggestions after sync | Settings → Sync and details → checkbox | `main.py <ID> --browser auto --ai` |
| Check local AI | AI → Local AI on this computer | `.venv/bin/python local_setup.py` |
| Export notes for Obsidian / note apps (Markdown) | Library → Export → Notes (.zip), the selection bar's **Export notes**, or **Export note** in a video's panel | — |
| Back up or restore the library | Settings → **Storage** → Back up now, or Restore on a backup | — |
| Export your library | Library → Export → CSV or JSON (a copy is kept in Settings → Storage → Exports) | `curl -o library.csv "http://127.0.0.1:8765/api/export?format=csv"` (dashboard running) |

---

### Use it from your phone

The computer keeps doing the work; the phone opens the same dashboard over **Tailscale**, a free private network between your own devices. It works at home and away, and the phone can install it as an app. The computer must be on with YourTube running (the background service does that).

1. Install Tailscale on this computer and on your phone, signed in to the same account. In the Tailscale admin console → DNS, turn on **HTTPS certificates**.
2. On this computer run `tailscale serve --bg 8765` (your dashboard port). **Never use `tailscale funnel`**: it puts the dashboard on the public internet.
3. Settings → General → **Open from my phone**: check the Tailscale name (found by itself when Tailscale is running, else copy it from the Tailscale app) and press **Turn on**.
4. Copy the access link shown there and open it **once** on your phone; it holds your access token, so send it only to your own phone. After that the phone remembers it.
5. Install it: Chrome on Android → **Install app**; Safari on iPhone → **Share → Add to Home Screen**.

Only that one Tailscale name is accepted besides this computer, and the access link is still required. Anyone you share your Tailscale network with could reach the page, so keep the network to your own devices. Phone access can only be turned on or off on this computer; **Turn off** refuses the phone straight away.

## 7. Configuration reference

### Files (all in the YourTube folder, none committed to git)

With `YTKB_DATA_DIR` set (Docker sets it to `/data`), all of these except `.venv/` live in that folder instead.

| File | Contents | Safe to delete? |
|---|---|---|
| `yt_kb.db` | Your library: playlists, videos, statuses, notes, transcripts, ratings, questions and answers | **No**. This is your data; back it up |
| `settings.json` | AI settings and API keys, interests, language, transcript switches | Yes (you lose AI settings and keys) |
| `taxonomy.json` | Your categories and their keywords | Yes (you start with no categories again) |
| `reports/` | Old static reports from earlier versions (no longer written) | Yes |
| `frames/` | Slide thumbnails for the slide strip | Yes (the strip disappears; read slides again to restore it) |
| `media_cache/` | Temporary audio and video while processing; emptied after each job, and anything a cut-off task left is deleted when YourTube starts | Yes |
| `backups/` | Library backups from Settings → Storage (`yourtube-<date>-<time>.db`, with a folder of category files beside each); the newest 10 are kept | Yes (but they are your way back) |
| `exports/` | A copy of every export you downloaded | Yes |
| `logs/` | `yourtube.log` (and up to 5 older copies of 2 MB each): failures with their cause, fix and details. Keys, cookies and the access token are blanked out | Yes |
| `.venv/` | The Python environment | Yes (run the setup again) |

### `settings.json` keys

Normally edited through the AI, Categories and Playlists pages. Edit it by hand only while the dashboard is stopped.

| Key | Default | Meaning |
|---|---|---|
| `provider` | `"none"` | Default AI: `anthropic`, `gemini`, `openai_compat`, `ollama`, `lmstudio` or `none` |
| `providers.<name>.model` | per provider | Model name |
| `providers.<name>.base_url` | per provider | Server URL (Ollama: `http://localhost:11434`) |
| `providers.<name>.api_key` | `""` | API key (or use the environment variable) |
| `providers.ollama.num_ctx` | `8192` | Ollama context size in tokens |
| `tasks.categorize`, `tasks.rate`, `tasks.summarize`, `tasks.ask` | unset | Provider for that job; unset means the default (`summarize` and `ask` follow `rate`) |
| `dashboard_token` | created on first start | The dashboard's access token. Delete it to make a new one (old links stop working) |
| `show_descriptions` | `false` | Show video descriptions open in the video panel (they are collapsed by default) |
| `local_only` | `false` | Block every cloud AI |
| `developer` | `false` | Developer mode: the Developer card in Settings → Storage |
| `daily_cap` | `null` | Daily USD budget for cloud AI (empty or 0 = no cap; a number up to 1000, step 0.5). Cloud work stops for the day when today's recorded cost reaches it; resets at local midnight. Local models are not affected |
| `remote_host` | `""` | This computer's Tailscale name (`*.ts.net`) that a phone may open the dashboard at; empty = off. Set it in Settings → General → **Open from my phone**, only on this computer |
| `channel_suggestions_hidden` | `[]` | Channel names you clicked **Not interested** on under Followed channels → Suggested from what you watch (newest 200 kept) |
| `accuracy_model` | `"gemini-pro-latest"` | The Gemini model that watches videos for the accuracy check. When its daily quota is used up, the check uses the Gemini model set up in Cloud AI instead |
| `summary_check` | `true` | After writing a summary, one more call to the Summaries AI checks every note, claim, quiz answer and takeaway against the transcript, fixes or removes wrong ones and adds up to 3 missed main points as takeaways. The summary says "Checked against the transcript". Skipped for videos too long for one call. `false` turns it off |
| `night` | `{"on": false, "minutes": 90, "start": "01:00", "end": "06:00"}` | Night queue: Rate and Summarise of videos longer than `minutes` wait for `start`; a night task still running at `end` stops and the rest waits for the next night. Waiting tasks are kept across restarts |
| `visuals.<category>` | off | Read slides for videos in this category |
| `vision_model` | `""` | Ollama model that reads frames; empty means the Ollama text model |
| `visual_height` | `480` | Frame quality for slide reading: `480` or `720` |
| `rating_formula` | `{}` | Overrides for how scores are computed: `depth`, `value`, `freshness` (weights 0–1), `interest_penalty` (0–5, default 2), `interest_bonus` (0–2, default 0.5) |
| `use_descriptions` | `true` | Search video descriptions and send them to the AI (they are fetched with the captions either way) |
| `embed_model` | `"qwen3-embedding:0.6b"` | Ollama model for meaning-based search and questions (Phase 2) |
| `asr_model` | `"auto"` | Local speech-to-text model: `auto` (large-v3-turbo on a GPU, small on the CPU), `large-v3-turbo`, `small` or `medium`. On Apple Silicon `auto` uses `mlx-community/whisper-large-v3-turbo`; another `mlx-community/...` name is used as given |
| `interests` | `""` | What you want to learn (used by ratings) |
| `language` | `"English"` | Language for summaries and reasons |
| `auto_after_sync` | `false` | Suggest categories after each sync |
| `details_after_sync` | `false` | Fetch video details for new videos after each sync (up to 50) |
| `transcripts.<category>` | music-like names off | Whether to fetch captions for a category |
| `presets` | `[]` | Categories the AI must keep exactly ("Keep") |

### Environment variables

| Variable | Effect |
|---|---|
| `YTKB_DB` | Use another database file (handy for testing) |
| `YTKB_TAXONOMY` | Use another categories file |
| `YTKB_SETTINGS` | Use another settings file |
| `YTKB_LOG_DIR` | Write `yourtube.log` to another folder |
| `YTKB_DATA_DIR` | Keep the database, settings, categories, logs, slide thumbnails, temporary media, backups and exports in this folder (Docker: `/data`). The variables above still win |
| `YTKB_OLLAMA_URL` | Ollama address to use while the saved one is the default `http://localhost:11434` (Docker: `http://host.docker.internal:11434`) |
| `YTKB_UID`, `YTKB_GID` | Docker only: the user the container runs as (default 1000), so it can write to `./data` |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENAI_COMPAT_API_KEY` | API keys, used when no key is saved in Settings → Cloud AI (`OPENAI_API_KEY` is now for OpenAI itself; OpenRouter and other OpenAI-compatible hosts use `OPENAI_COMPAT_API_KEY`) |
| `YTKB_MODEL` | Model the setup script downloads instead of the recommendation |

### Command-line reference

```text
dashboard.py   [--port 8765] [--host 127.0.0.1] [--no-open] [--print-url]   # --print-url: show the access link and exit
               # --host 0.0.0.0 only inside Docker (the published port stays on 127.0.0.1)
main.py        [URL|ID|WL] [--browser auto|firefox|chrome|chromium|brave|edge] [--cookies FILE]
               [--ai] [--list] [--details [N]]
local_setup.py [--pull MODEL] [--use MODEL] [--recommended] [--embed-model] [--use-embed MODEL] [--gpu-vendor]
setup/service.sh {install|uninstall|status|open|restart|update} [--port N]
main.py        --embed          # update the meaning-based search index
```

---

## 8. Updating

```bash
bash setup/service.sh update             # git pull, refresh dependencies, restart the service
# or by hand:
git pull                                   # if you got YourTube with git
bash setup/setup.sh                      # refresh dependencies
bash setup/service.sh restart            # if you use the background service (Windows: setup\service.ps1 -Restart)
.venv/bin/python -m pip install -U yt-dlp  # when syncs suddenly fail: YouTube changed something
# venv made --without-pip ("No module named pip"): python3 -m pip --python .venv/bin/python install -U yt-dlp
```

Your database is upgraded automatically when the dashboard starts. Back up `yt_kb.db` before big updates.

---

## 9. Troubleshooting

When something fails, the task's card shows the cause and a fix. **Try again** re-runs it; **Dismiss** hides it. Every failure is also written to `logs/yourtube.log` with the details; the Help page (? icon) shows recent problems and can download the log to attach to a bug report.

| Problem | Fix |
|---|---|
| A sync fails, and trying again fails too | Read the cause on the card, or in Help → Logs → Show recent problems. A playlist re-syncs with the access it was added with; for a private playlist or Watch Later choose your browser login before adding it. |
| The dashboard doesn't open after a restart | `bash setup/service.sh status`; if it isn't installed, start it with `.venv/bin/python dashboard.py` or install the service. |
| "The playlist does not exist" | Wrong ID, or a private playlist read without a sign-in. Run `main.py --list`. |
| "YouTube rotated the … sign-in during the read" (yt-dlp: "cookies are no longer valid") | YouTube replaced the browser's sign-in while YourTube was reading it, so the private playlist looked missing. YourTube already retries once. Open youtube.com in that browser, reload the page, wait a minute, then sync again; or use a `cookies.txt` exported from a private window. |
| Private playlist has 0 videos | The chosen browser isn't signed in to YouTube. Try **Detect**, or another browser. |
| "Confirm you're not a bot" during Fetch details | YouTube is rate-limiting. Wait an hour or two; progress is kept. |
| Ollama "not running" | Run `ollama serve` (or `systemctl start ollama`). |
| Local model very slow | The model doesn't fit in GPU memory. Pick a smaller one, or lower the context size. |
| AI returns errors | Settings → Cloud AI or Local AI → **Save and test** shows the exact error. |
| Rate or summarise long videos at night | Settings → AI by task → **Night queue**: tick it, choose the length (default over 90 min), the start time (default 01:00) and the end time (default 06:00). Rate and Summarise then run the shorter videos right away and queue the long ones for the night; the task list shows them with **Run now** and **Remove**. A night task still running at the end time stops, and the videos it hasn't done wait for the next night. The dashboard must be running at night (`bash setup/service.sh install`). Waiting tasks are kept when it stops or restarts; one whose start time passed while it was off runs if the night is still on, else the next night | — |
| How much did the cloud AI use? | Settings → Cloud AI → **Usage** lists calls, tokens and approximate cost per task and model, today and over the last 30 days; each task's log also ends with an "AI use" line. Costs use approximate list prices (a model without one shows "price unknown"); the provider's console has the exact bill. |
| What has run on this video? | Open it and expand **Activity** at the bottom of the video panel: every details fetch, transcription, slide reading, rating and summary, when it ran, with which model, whether it failed (and why), and the cloud AI tokens and approximate cost it used. Meaning-index updates show as *Added to meaning index* (without tokens: one update covers many videos). Work from before this list existed shows without tokens. Cards show *transcript*, *summarised* and *indexed* marks next to the rating, and the Library's **Show** list has **Not in meaning index** next to the transcript and summary filters below. |
| `pip install` says "externally-managed-environment" | Don't install into the system Python. Run `bash setup/setup.sh`, or `python3 -m pip --python .venv/bin/python install -r requirements.txt` |
| Local transcription "needs faster-whisper" | `bash setup/setup.sh --local-ai`, or `.venv/bin/python -m pip install -r setup/requirements-local.txt` |
| Local transcription very slow | It runs on the CPU: check the GPU line in Settings → Local AI. NVIDIA: `.venv/bin/python -m pip install -r setup/requirements-nvidia.txt`. AMD: see **Graphics cards** (section 5). Intel GPUs and older laptop graphics always use the CPU. |
| Docker: the dashboard can't reach Ollama | Ollama must run on the computer itself. Docker Desktop (Windows, macOS) reaches it as is. On Linux Ollama listens only on 127.0.0.1, which containers can't reach: set `OLLAMA_HOST=172.17.0.1` (Docker's bridge address, see `ip addr show docker0`) in Ollama's service with `sudo systemctl edit ollama`. Avoid `0.0.0.0` unless a firewall blocks port 11434, since that opens Ollama to your network. |
| Docker: "Permission denied" under `/data` | Create `./data` before the first start, and start with `YTKB_UID=$(id -u) YTKB_GID=$(id -g) docker compose -f setup/docker-compose.yml up -d`. |
| Answers say "keywords only" | The meaning index is off: download the embedding model (`ollama pull qwen3-embedding:0.6b`), then run `.venv/bin/python main.py --embed`. |
| An answer misses something you know is in a video | Fetch details (or transcribe) for that video first. Try other words: the small local model links meanings well but not always (it misses "offline" for "running locally"). |
| The dashboard says "Open your dashboard link" | Open the link printed when it started, or get it with `.venv/bin/python dashboard.py --print-url`. Each browser needs the link once. |
| Dashboard won't start: port in use | `.venv/bin/python dashboard.py --port 8770` |
| Windows script blocked | Run it with `powershell -ExecutionPolicy Bypass -File setup\setup.ps1` |

---

## 10. Privacy and safety

- **YouTube:** read-only. Playlists are read with your browser sign-in, and per-video details are read **without** it.
- **Cookies:** read locally and sent only to youtube.com; never stored or logged by YourTube.
- **AI:** only titles, descriptions and transcripts are sent, and only to the AI you choose. A question sends the question and about 8 matching excerpts. With **Local only**, nothing leaves your computer.
- **Fonts:** Inter and Source Serif 4 are bundled in `web/static` under the SIL Open Font License (`web/static/OFL.txt`), so the dashboard asks no font server.
- **Dashboard:** listens only on 127.0.0.1 (in Docker the port is published on 127.0.0.1 only) and refuses requests from other websites. It has no password, so on a shared computer other local users could open it. With **Open from my phone** on, it also answers this computer's Tailscale name (through `tailscale serve`), still only with the access link.
- **Your choices:** which videos you open, finish, skip or move to another category are recorded in the library database (`video_events`), so a later version can learn your taste. They stay on this computer, are never sent to an AI, and are deleted with the video. Settings → Scoring → **Learning from your choices** shows how many there are.
- **API keys:** stored in `settings.json`, which is created readable only by you. On NTFS/FAT drives that protection doesn't apply, so prefer environment variables there.

## 11. Uninstall

Delete the YourTube folder. If you installed Ollama only for YourTube, remove its models with `ollama rm <model>` and uninstall it as described at https://ollama.com.
