"""
Local web dashboard for YourTube - Phase 0.
Serves web/index.html plus a small JSON API over the local SQLite database.
Standard library only; binds to 127.0.0.1 so nothing is exposed to the network.

    python dashboard.py [--port 8765] [--no-open]
"""
import os
# yt-dlp's old plugin loader registers a module named 'extractor' that hides ours (extractor.py); no plugins are used
os.environ.setdefault("YTDLP_NO_PLUGINS", "1")
import io
import re
import sys
import json
import base64
import binascii
import argparse
import hmac
import secrets
import threading
from http.cookies import SimpleCookie
import webbrowser
import contextvars
import shutil
import sqlite3
import subprocess
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

import storage
import llm
import applog
import files
import voice
import interests_ai
from classifier import load_taxonomy, save_taxonomy, classify_video, FALLBACK_CATEGORY
from exporter import videos_to_csv, video_markdown, course_markdown, path_markdown, markdown_zip, safe_filename

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB_DIR = os.path.join(ROOT_DIR, "web")
# The only files /download/ serves (name -> path, content type); nothing else on disk is reachable
DOWNLOADS = {
    "setup.sh": (os.path.join(ROOT_DIR, "setup", "setup.sh"), "text/x-shellscript; charset=utf-8"),
    "setup.ps1": (os.path.join(ROOT_DIR, "setup", "setup.ps1"), "text/plain; charset=utf-8"),
    "SETUP.md": (os.path.join(ROOT_DIR, "docs", "SETUP.md"), "text/markdown; charset=utf-8"),
    "yourtube.log": (applog.LOG_FILE, "text/plain; charset=utf-8"),
}
STATIC_DIR = os.path.join(WEB_DIR, "static")
# The only static assets /static/ serves (name -> path, content type)
STATIC = {
    "inter.woff2": (os.path.join(STATIC_DIR, "inter.woff2"), "font/woff2"),
    "source-serif-4.woff2": (os.path.join(STATIC_DIR, "source-serif-4.woff2"), "font/woff2"),
    "icon.svg": (os.path.join(STATIC_DIR, "icon.svg"), "image/svg+xml"),
    "manifest.webmanifest": (os.path.join(STATIC_DIR, "manifest.webmanifest"), "application/manifest+json"),
    "icon-192.png": (os.path.join(STATIC_DIR, "icon-192.png"), "image/png"),
    "icon-512.png": (os.path.join(STATIC_DIR, "icon-512.png"), "image/png"),
    "icon-maskable-512.png": (os.path.join(STATIC_DIR, "icon-maskable-512.png"), "image/png"),
    "apple-touch-icon.png": (os.path.join(STATIC_DIR, "apple-touch-icon.png"), "image/png"),
    "OFL.txt": (os.path.join(STATIC_DIR, "OFL.txt"), "text/plain"),
    "app.css": (os.path.join(STATIC_DIR, "app.css"), "text/css; charset=utf-8"),
    "app.js": (os.path.join(STATIC_DIR, "app.js"), "text/javascript; charset=utf-8"),
    # swagger-ui-dist, pinned (web/static/swagger/VERSION.txt), for the /docs/api page
    "swagger/swagger-ui-bundle.js": (os.path.join(STATIC_DIR, "swagger", "swagger-ui-bundle.js"), "text/javascript; charset=utf-8"),
    "swagger/swagger-ui.css": (os.path.join(STATIC_DIR, "swagger", "swagger-ui.css"), "text/css; charset=utf-8"),
    "swagger/LICENSE": (os.path.join(STATIC_DIR, "swagger", "LICENSE"), "text/plain; charset=utf-8"),
}
NO_CACHE_STATIC = {"app.css", "app.js"}   # change with every update; read from disk per request like index.html
FRAMES_DIR = os.path.join(os.environ.get("YTKB_DATA_DIR") or ROOT_DIR, "frames")
_FRAME_PATH = re.compile(r"^/frames/([\w-]{1,32})/(\d{1,6})\.jpg$")   # only frames/<video id>/<second>.jpg
ALLOWED_BROWSERS = {"auto", "chrome", "edge", "firefox", "brave", "opera", "vivaldi", "chromium", "safari"}
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}
# Phones fetch the app manifest and its icons without cookies; they say nothing about the library
PUBLIC_STATIC = {"manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"}
# Open from my phone (docs/internal/future/mobile-remote-access.md): one Tailscale name may be added to the allowed
# hosts. Only *.ts.net names: Tailscale serve keeps them inside the user's own tailnet (Funnel is never suggested).
REMOTE_HOST_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.ts\.net$")
_remote_cache = {"mtime": None, "host": ""}

def remote_host():
    """The Tailscale name the phone may use, or "" (off). Read from settings.json, again only when it changes."""
    try:
        mtime = os.path.getmtime(llm.SETTINGS_PATH)
    except OSError:
        mtime = None
    if mtime != _remote_cache["mtime"]:
        host = llm.load_settings().get("remote_host") or ""
        _remote_cache.update(mtime=mtime, host=host if isinstance(host, str) and REMOTE_HOST_RE.match(host) else "")
    return _remote_cache["host"]

def tailscale_name():
    """This computer's Tailscale name (from `tailscale status --json`), or None when Tailscale isn't there."""
    exe = shutil.which("tailscale")
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "status", "--json"], capture_output=True, text=True, timeout=5)
        name = (json.loads(out.stdout or "{}").get("Self") or {}).get("DNSName") or ""
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    name = name.rstrip(".").lower()
    return name if REMOTE_HOST_RE.match(name) else None
MAX_BODY = 12_000_000
_VOICE_AVAILABLE = None


class BodyTooLarge(Exception):
    pass

# Access token (always on, decided 2026-10-28): protects the dashboard from other users of a shared computer.
# main() sets TOKEN; None turns the check off (tests that build a server directly).
TOKEN = None
TOKEN_COOKIE = "ytkb_token"
TOKEN_HELP = ("<!doctype html><meta charset=utf-8><title>YourTube</title><body style='font:15px system-ui;margin:48px;max-width:560px'>"
              "<h1 style='font-size:20px'>Open your dashboard link</h1><p>For your privacy, this dashboard opens only with its access link. "
              "Use the link printed in the terminal where you started it, or run:</p>"
              "<pre style='background:#eee;padding:10px'>.venv/bin/python dashboard.py --print-url{port}</pre>"
              "<p>After that, this browser remembers it.</p></body>")

def load_token():
    """The dashboard's access token, created on first use and kept in settings.json (readable only by you)."""
    settings = llm.load_settings()
    if not settings.get("dashboard_token"):
        settings["dashboard_token"] = secrets.token_urlsafe(24)
        llm.save_settings(settings)
    return settings["dashboard_token"]

def _same(a, b):
    return hmac.compare_digest(str(a).encode("utf-8"), str(b).encode("utf-8"))

LANES = ("youtube", "local", "cloud")   # reading YouTube, this computer's GPU/CPU, cloud AI: one task each at a time
_AI_TASK = {"rate": "rate", "knowledge": "rate", "summarize": "summarize", "course": "summarize", "suggest": "categorize", "discover": "categorize"}
_MEDIA_TASK = {"asr": "transcribe", "visual": "slides", "embed": "embed"}

def lane_for(kind, settings):
    """The lane a task kind runs in: work on this computer, cloud AI, or everything else (YouTube reads, library)."""
    if kind in ("pull", "backup"):
        return "local"
    if kind == "accuracy":   # always Gemini: it is the one AI that can watch a video by its link
        return "cloud"
    if kind in _MEDIA_TASK:
        return "local" if llm.media_provider(settings, _MEDIA_TASK[kind]) == "local" else "cloud"
    if kind in _AI_TASK:
        return "local" if llm.is_local(settings, _AI_TASK[kind]) else "cloud"
    return "youtube"

# Per-task console output and stop flag. Context variables (not redirect_stdout, which is process-wide) let tasks in
# different lanes print and stop independently; helper threads started with contextvars.copy_context().run share them.
_OUT = contextvars.ContextVar("job_out", default=None)
_STOP = contextvars.ContextVar("job_stop", default=None)

class _RoutedStdout:
    def __init__(self, real):
        self.real = real

    def write(self, text):
        out = _OUT.get()
        return (self.real if out is None else out).write(text)

    def flush(self):
        out = _OUT.get()
        (self.real if out is None else out).flush()

    def __getattr__(self, name):
        return getattr(self.real, name)

def _idle(lane=None):
    return {"id": 0, "running": False, "ok": None, "log": "", "kind": None, "label": None, "lane": lane,
            "started_at": None, "finished_at": None, "dismissed": False}

class _Lane:
    def __init__(self, name):
        self.name = name
        self.pending = []    # [{'id', 'kind', 'label', 'fn', 'key', 'retry_key', 'lane', 'queued_at', 'not_before'}]
        self.state = _idle(name)
        self.buf = io.StringIO()
        self.stop = threading.Event()
        self.worker = None
        self.wake = threading.Event()   # set when a task is added or let run now: a worker waiting for a start time looks again

class Job:
    """
    Background tasks (syncs, details, AI runs, transcription, downloads) in queues, one per lane (LANES): each lane
    runs one task at a time and the rest wait their turn, so a cloud AI task can run while the GPU transcribes.
    The same task (kind + key, default the label) can't be queued twice in any lane. Console output is captured per task.
    """
    HISTORY = 5   # finished tasks kept for the status panel

    def __init__(self):
        self.lock = threading.Lock()
        self.lanes = {name: _Lane(name) for name in LANES}
        self.last = _idle()  # the last finished task, with its log (shown when nothing runs)
        self.done = []       # recent finished tasks, newest first (without logs)
        self.tasks = {}      # retry functions for retained finished tasks
        self._next = 1

    def stop_requested(self):
        """True when the task calling this was asked to stop (False outside a task)."""
        stop = _STOP.get()
        return stop is not None and stop.is_set()

    def busy(self, kind, lane):
        with self.lock:
            state = self.lanes[lane].state
            return bool(state["running"] and state["kind"] == kind)

    def request_stop(self, task_id=None):
        """Stops a running task, or takes a waiting one off its queue. Without an id: stops every running task."""
        with self.lock:
            for lane in self.lanes.values():
                removed = next((t for t in lane.pending if task_id is not None and t["id"] == task_id), None)
                if removed is not None:
                    lane.pending = [t for t in lane.pending if t["id"] != task_id]
                    if removed.get("saved") is not None:
                        storage.delete_queued_task(removed["saved"])
                    return True
            hit = False
            for lane in self.lanes.values():
                if lane.state["running"] and task_id in (None, lane.state["id"]):
                    lane.stop.set()
                    hit = True
            return hit

    def snapshot(self):
        with self.lock:
            running = [l for l in self.lanes.values() if l.state["running"]]
            if running:   # the old single-task fields follow the most recently started task
                lane = max(running, key=lambda l: l.state["id"])
                snap = {k: v for k, v in lane.state.items() if k != "key"}
                snap["log"], snap["stopping"] = lane.buf.getvalue(), lane.stop.is_set()
            else:
                snap = {**self.last, "stopping": False}
            snap["lanes"] = [{"lane": l.name, "running": l.state["running"], "id": l.state["id"] if l.state["running"] else None,
                              "kind": l.state["kind"] if l.state["running"] else None,
                              "label": l.state["label"] if l.state["running"] else None,
                              "started_at": l.state["started_at"] if l.state["running"] else None,
                              "log": l.buf.getvalue() if l.state["running"] else "",
                              "stopping": bool(l.state["running"] and l.stop.is_set())} for l in self.lanes.values()]
            snap["queue"] = sorted(({k: t.get(k) for k in ("id", "kind", "label", "lane", "queued_at", "not_before")}
                                    for l in self.lanes.values() for t in l.pending), key=lambda t: t["id"])
            snap["recent"] = list(self.done)
            snap["dismissed"] = bool(snap.get("dismissed"))
        return snap

    def start(self, kind, label, fn, key=None, lane=None, not_before=None, resume=None, saved=None):
        """
        Queues a task in its lane (lane_for(kind) unless given). Returns {'id', 'position', 'lane'} (position 0 =
        started now), or None when the same task (kind + key, default the label) is already waiting or running.
        not_before (local time, ISO 'YYYY-MM-DDTHH:MM:SS'): the task waits until then; tasks queued after it that
        are due run first.
        resume (with not_before): makes it a night task. It is saved in storage.queued_tasks so a restart doesn't
        lose it (resume holds the ids and what _RESUME needs to rebuild fn; saved = its row when already there),
        it only starts inside the night window, and it stops at the window's end, the rest waiting a day.
        """
        lane = lane or lane_for(kind, llm.load_settings())
        retry_key = key if key is not None else label
        key = json.dumps([kind, retry_key], sort_keys=True, default=str)
        with self.lock:
            for l in self.lanes.values():
                if (l.state["running"] and l.state.get("key") == key) or any(t["key"] == key for t in l.pending):
                    return None
            night = resume is not None and not_before is not None
            if night and saved is None:   # a small insert; under the lock so the duplicate check above still holds
                saved = storage.save_queued_task(kind, label, resume, not_before)
            target = self.lanes[lane]
            task = {"id": self._next, "kind": kind, "label": label, "fn": fn, "key": key, "retry_key": retry_key, "lane": lane,
                    "queued_at": datetime.now().isoformat(timespec="seconds"), "not_before": not_before,
                    "night": night, "resume": resume, "saved": saved if night else None}
            self._next += 1
            target.pending.append(task)
            position = len(target.pending) - (0 if target.state["running"] else 1)
            target.wake.set()
            if not (target.worker and target.worker.is_alive()):
                target.worker = threading.Thread(target=self._work, args=(target,), daemon=True)
                target.worker.start()
        return {"id": task["id"], "position": position, "lane": lane}

    def run_now(self, task_id):
        """Lets a task waiting for its start time (not_before) run as soon as its lane is free. False when not found."""
        with self.lock:
            for lane in self.lanes.values():
                for t in lane.pending:
                    if t["id"] == task_id and t.get("not_before"):
                        t["not_before"] = None
                        t["night"] = False   # run now means now, and to the end; still saved until it finishes
                        lane.wake.set()
                        return True
        return False

    def retry(self, task_id):
        with self.lock:
            finished = next((t for t in self.done if t["id"] == task_id), None)
            # only a lane's latest finished task, if it failed: a later run of that lane replaces the failure
            if (finished is None or finished["ok"] or finished.get("stopped")
                    or next(t for t in self.done if t["lane"] == finished["lane"]) is not finished):
                return None
            task = self.tasks.get(task_id)
        if task is None:
            return None
        return self.start(task["kind"], task["label"], task["fn"], key=task["retry_key"], lane=task["lane"])

    def dismiss(self, task_id):
        with self.lock:
            if self.last.get("id") != task_id:
                return False
            self.last["dismissed"] = True
            return True

    def _work(self, lane):
        if not isinstance(sys.stdout, _RoutedStdout):
            sys.stdout = _RoutedStdout(sys.stdout)
        while True:
            window = llm.night_settings(llm.load_settings())   # read outside the lock: it opens settings.json
            moved = []
            with self.lock:
                if not lane.pending:
                    lane.worker = None
                    return
                clock = datetime.now()
                now = clock.isoformat(timespec="seconds")
                if not _in_window(clock, window["start"], window["end"]):
                    # a night task that became due while the lane was busy past the window waits for the next night
                    for t in lane.pending:
                        if t.get("night") and t["not_before"] and t["not_before"] <= now:
                            t["not_before"] = _next_time(window["start"], clock)
                            moved.append(t)
                task = next((t for t in lane.pending if not t.get("not_before") or t["not_before"] <= now), None)
                if task is None:   # only tasks waiting for a start time: sleep until the first, or until woken
                    first = min(datetime.fromisoformat(t["not_before"]) for t in lane.pending)
                    # shortcut: wakes at least every 5 min, so a clock change (sleep, DST) is picked up late by up to that
                    wait = min(max((first - datetime.now()).total_seconds(), 1), 300)
                    lane.wake.clear()   # under the lock: a start() after this sets it again, so no wake-up is lost
                else:
                    lane.pending.remove(task)
                    self.tasks[task["id"]] = task
                    lane.buf = io.StringIO()
                    lane.stop = threading.Event()
                    lane.state = {**_idle(lane.name), "id": task["id"], "key": task["key"], "running": True, "kind": task["kind"],
                                  "label": task["label"], "started_at": datetime.now().isoformat(timespec="seconds")}
            for t in moved:
                if t.get("saved") is not None:
                    storage.set_queued_task_time(t["saved"], t["not_before"])
            if task is None:
                lane.wake.wait(wait)
                continue
            timer = None
            if task.get("night"):   # started inside the window (checked above): stop it when the window ends
                ends = datetime.fromisoformat(_next_time(window["end"], clock))
                timer = threading.Timer(max((ends - datetime.now()).total_seconds(), 0), self._end_night, (lane, task))
                timer.daemon = True
                timer.start()
            self._run(lane, task["fn"])
            if timer is not None:
                timer.cancel()
            self._after_night(task)

    def _end_night(self, lane, task):
        """The night window ended while this night task runs: stop it cleanly; _after_night queues the rest."""
        with self.lock:
            if lane.state["running"] and lane.state["id"] == task["id"]:
                task["ended"] = True
                lane.buf.write("\nThe night window has ended. Videos not done yet wait for the next night.\n")
                lane.stop.set()

    def _after_night(self, task):
        """A saved night task finished: forget it, or, when the window ended first, queue it again for the next night.
        Its task function skips videos already done, so running it again only does the rest."""
        saved = task.get("saved")
        if saved is None:
            return
        try:
            if task.get("ended"):
                at = _next_time(llm.night_settings(llm.load_settings())["start"])
                storage.set_queued_task_time(saved, at)
                if self.start(task["kind"], task["label"], task["fn"], key=task["retry_key"], lane=task["lane"],
                              not_before=at, resume=task["resume"], saved=saved) is None:
                    storage.delete_queued_task(saved)
            else:   # done, failed or stopped by the user: Retry covers a failure
                storage.delete_queued_task(saved)
        except Exception:   # never let this end the lane's worker thread
            applog.get("job").exception("Could not update the night queue")

    def _run(self, lane, fn):
        ok = False
        out, stop = _OUT.set(lane.buf), _STOP.set(lane.stop)
        usage = llm.start_run()   # this task's cloud AI calls, from its own thread and its helper threads
        try:
            ok = fn()
        except Exception as e:  # surface anything unexpected in the job log
            lane.buf.write(f"\nUnexpected error: {e}\n")
            applog.get("job").exception("Unexpected error in task %s", lane.state.get("label"))
        finally:
            _OUT.reset(out)
            _STOP.reset(stop)
        line = llm.run_usage_line(usage)
        if line:
            lane.buf.write(line + "\n")
        with self.lock:
            stopped = lane.stop.is_set()
            state = {**lane.state, "running": False, "ok": bool(ok), "stopped": stopped, "log": lane.buf.getvalue(),
                     "finished_at": datetime.now().isoformat(timespec="seconds")}
            state.pop("key", None)
            lane.state = _idle(lane.name)
            self.last = state
            self.done.insert(0, {k: state.get(k) for k in ("id", "kind", "label", "lane", "ok", "stopped", "started_at", "finished_at")})
            del self.done[self.HISTORY:]
            retained = {t["id"] for t in self.done}
            self.tasks = {task_id: task for task_id, task in self.tasks.items() if task_id in retained}
        applog.log_task(state.get("kind"), state.get("label"), bool(ok), stopped,
                        state.get("started_at"), state.get("finished_at"), state["log"])
        # With Settings → "Update the meaning index automatically" on, keep the index current after anything that adds
        # or changes searchable text, as its own task. Off (the default), Search and Ask offer Update index instead.
        # shortcut: an index update already running doesn't queue another, so text saved meanwhile waits for the next one
        if ok and not stopped and state["kind"] in AUTO_EMBED_KINDS:
            import embedder
            try:
                settings = llm.load_settings()
                if settings.get("auto_index") and embedder.available(settings):
                    self.start("embed", "Update meaning index",
                               lambda: embedder.run_embed(should_stop=self.stop_requested, quiet=True), key="auto")
            except Exception:  # never let this end the lane's worker thread
                applog.get("job").exception("Could not queue the meaning index update")

def _library_name(library):
    return next((l["name"] for l in storage.get_libraries() if l["id"] == library), "all libraries")

def _sync(url, browser, cookies_file, library=1):
    from main import run_pipeline  # deferred so the dashboard starts even if yt-dlp is missing
    settings = llm.load_settings()
    ok = run_pipeline(url, browser_cookies=browser, cookies_file=cookies_file, library=library)
    if ok and settings["auto_after_sync"] and llm.is_configured(settings, "categorize") and not JOB.stop_requested():
        from ai_classifier import run_suggest
        print()
        run_suggest("unsorted", library=library, should_stop=JOB.stop_requested)
    if ok and settings.get("details_after_sync"):
        from enrich import run_enrich
        print()
        run_enrich(limit=AFTER_SYNC_DETAILS_LIMIT, should_stop=JOB.stop_requested)  # a failure here doesn't fail the sync
    return ok

AFTER_SYNC_DETAILS_LIMIT = 50

def _remove_playlist(playlist_id, title):
    """Removes a playlist from YourTube only (storage.remove_playlist); the YouTube playlist is never touched."""
    print(f'Removing "{title}" from YourTube. Nothing changes on YouTube.')
    done = storage.remove_playlist(playlist_id)
    _delete_frames(done["cleared"])
    n = lambda k, word: f"{done[k]} {word}{'' if done[k] == 1 else 's'}"
    print(f"   {n('removed', 'video')} removed with their subtitles, ratings and summaries.")
    if done["kept_notes"]:
        print(f"   {n('kept_notes', 'video')} with your notes kept their notes.")
    if done["shared"]:
        print(f"   {n('shared', 'video')} also in other playlists stayed.")
    _vacuum()
    return True

def _remove_videos(ids):
    """Removes videos from YourTube only (storage.remove_videos); YouTube playlists are never touched."""
    print(f"Removing {len(ids)} video{'' if len(ids) == 1 else 's'} from YourTube. Nothing changes on YouTube.")
    gone = storage.remove_videos(ids)
    _delete_frames(gone)
    print(f"   {len(gone)} removed with their notes, subtitles, slides, ratings, summaries and search data. "
          "A playlist sync won't add them again; adding one by its link does.")
    _vacuum()
    return True

def _delete_frames(video_ids):
    for vid in video_ids:
        if re.fullmatch(r"[\w-]+", vid):   # never a path outside frames/
            shutil.rmtree(os.path.join(FRAMES_DIR, vid), ignore_errors=True)

def _vacuum():
    """SQLite keeps freed pages until VACUUM; another task writing at the same time only delays it."""
    try:
        saved = storage.vacuum()
        print(f"   The library file is {max(saved, 0) / 1e6:.1f} MB smaller.")
    except sqlite3.Error as e:
        print(f"Warning: could not compact the library file now ({e}); the space is reused by new data.")

def _prune_vectors():
    """Drops meaning-search vectors made by embedding models other than the one in use; switching back re-indexes."""
    import embedder
    model = embedder.model_name(llm.load_settings())
    print(f"Dropped {storage.prune_embeddings(model)} vectors not made by {model}.")
    _vacuum()
    return True

def _archive_playlist(playlist_id, title):
    """Frees a finished playlist's transcripts, slide text and search data (storage.archive_playlist)."""
    print(f'Archiving "{title}". Titles, status, notes, ratings and summaries stay. Nothing changes on YouTube.')
    done = storage.archive_playlist(playlist_id)
    _delete_frames(done["archived"])
    print(f"   {len(done['archived'])} videos archived."
          + (f" {done['shared']} also in an unfinished playlist kept everything." if done["shared"] else ""))
    _vacuum()
    return True

def _add_video(video_id, library=1):
    """Adds one video by its link to the 'Added one by one' source, sorts it by keywords and fetches its details."""
    from classifier import classify_playlist_videos
    from extractor import extract_video
    print(f"Step 1: Reading the video {video_id} (without your sign-in)")
    try:
        video = extract_video(video_id)
    except Exception as e:
        print(f"Error: could not read the video: {e}")
        return False
    print(f"   {video['title']} · {video['channel']} · {round(video['duration_seconds'] / 60)} min")
    print("\nStep 2: Sorting into a category")
    classify_playlist_videos([video], load_taxonomy(library=library))
    print(f"   {video['category']}")
    print("\nStep 3: Saving")
    source = storage.SINGLE_SOURCE if library == 1 else {**storage.SINGLE_SOURCE, "id": f"_single-{library}"}
    counts = storage.save_playlist(source, [video], partial=True, library_id=library)
    print("   Added to the library (source: Added one by one)." if counts["added"] else "   Already in the library; refreshed.")
    settings = llm.load_settings()
    if settings.get("auto_after_sync") and llm.is_configured(settings, "categorize"):
        from ai_classifier import run_suggest
        print()
        run_suggest("unsorted")
    from enrich import run_enrich
    print()
    run_enrich(video_ids=[video_id], should_stop=JOB.stop_requested)   # its details now; a failure here doesn't fail the add
    return True

def _next_time(hh_mm, now=None):
    """The next local time it is hh_mm ('01:00'), as ISO 'YYYY-MM-DDTHH:MM:SS': today if still ahead, else tomorrow."""
    now = now or datetime.now()
    at = now.replace(hour=int(hh_mm[:2]), minute=int(hh_mm[3:]), second=0, microsecond=0)
    return (at if at > now else at + timedelta(days=1)).isoformat(timespec="seconds")

def _in_window(now, start, end):
    """True when local time `now` is inside the night window start–end ('HH:MM'); the window may pass midnight."""
    minute = now.hour * 60 + now.minute
    s, e = int(start[:2]) * 60 + int(start[3:]), int(end[:2]) * 60 + int(end[3:])
    return s <= minute < e if s < e else minute >= s or minute < e

def _night_split(ids):
    """
    With Settings → Night queue on: (ids to run now, ids of videos longer than its limit, when those start).
    Off, or no ids: (ids, [], None).
    """
    night = llm.night_settings(llm.load_settings())
    if not night["on"] or not ids:
        return ids, [], None
    length = {v["video_id"]: v.get("duration_seconds") or 0 for v in storage.get_all_videos(include_removed=True)}
    late = [i for i in ids if length.get(i, 0) > night["minutes"] * 60]
    return [i for i in ids if i not in late], late, _next_time(night["start"])

def _queue_split(kind, action, ids, run):
    """
    Queues run(ids) (a task function) now. With Settings → Night queue on, the longer videos go in a second task
    that waits for the night. Returns (task now, night task, long ids, their start time); a task is None when not queued.
    """
    now_ids, late, at = _night_split(ids)
    night = JOB.start(kind, _label(f"{action} at night", late), run(late), key=["night"] + late, not_before=at,
                      resume=_resume_args(run, late)) if late else None
    started = JOB.start(kind, _label(action, now_ids), run(now_ids), key=now_ids) if now_ids or not night else None
    return started, night, late, at

# --- followed channels ---------------------------------------------------------------------------------------------

CHANNEL_LATEST = 15            # newest uploads read per channel and check
CHANNEL_HOURS = (1, 3, 6, 12, 24)
CHANNEL_FIRST_CHECK_MINUTES = 2   # after the dashboard starts

def _channel_hours():
    hours = llm.load_settings().get("channel_hours")
    return hours if hours in CHANNEL_HOURS else 6

def _schedule_channel_check(minutes=None):
    """
    Queues the next check of the followed channels, in channel_hours (or minutes) from now, unless one is already
    waiting or nothing is followed. Every check queues the next when it ends, so they keep going while the dashboard runs.
    """
    if not storage.get_channels():
        return None
    if any(t["kind"] == "channels" and t["not_before"] for t in JOB.snapshot()["queue"]):
        return None
    at = (datetime.now() + (timedelta(minutes=minutes) if minutes is not None else timedelta(hours=_channel_hours())))
    at = at.isoformat(timespec="seconds")
    return JOB.start("channels", "Check followed channels", _check_channels, key=at, not_before=at)

def _follow_channel(value, library, auto):
    """Follows the channel of a link, @handle or video. Its current newest uploads are not added; later ones are."""
    from extractor import read_latest_uploads, resolve_channel
    try:
        ch = resolve_channel(value)
        latest = read_latest_uploads(ch["id"], CHANNEL_LATEST)
    except ValueError as e:
        print(f"Error: could not read the channel: {e}")
        return False
    storage.follow_channel(ch["id"], ch["title"], [v["video_id"] for v in latest], library, auto)
    print(f"Following {ch['title']}. Its {len(latest)} newest videos are not added; new uploads are, at the next check "
          f"(every {_channel_hours()} h while the dashboard runs).")
    _schedule_channel_check()
    return True

def _check_channels():
    """Reads each followed channel's newest uploads, adds the new ones, then fetches details and queues AI per channel."""
    from classifier import classify_playlist_videos
    from enrich import run_enrich
    from extractor import read_latest_uploads
    try:
        channels = storage.get_channels()
        print(f"Checking {len(channels)} followed channel{'' if len(channels) == 1 else 's'} for new videos.")
        todo = {"details": [], "rate": [], "summarize": []}
        for ch in channels:
            if JOB.stop_requested():
                print("Stopped. The rest are checked next time.")
                break
            try:
                latest = read_latest_uploads(ch["id"], CHANNEL_LATEST)
            except ValueError as e:
                print(f"   Warning: {ch['title']}: {e}")
                storage.set_channel(ch["id"], last_error=str(e)[:300])
                continue
            seen = set(ch["seen"])
            new = [v for v in latest if v["video_id"] not in seen]
            if new:
                for v in new:
                    if v["channel"] == "Unknown Channel":
                        v["channel"] = ch["title"]
                    v["channel_id"] = v.get("channel_id") or ch["id"]
                classify_playlist_videos(new, load_taxonomy(library=ch["library_id"]))
                storage.save_playlist({"id": storage.channel_source(ch["id"]), "title": ch["title"], "url": ""},
                                      new, partial=True, library_id=ch["library_id"])
                ids = [v["video_id"] for v in new]
                steps = {"details": ["details"], "rate": ["details", "rate"],
                         "summarize": ["details", "rate", "summarize"]}.get(ch["auto"], [])
                for step in steps:
                    todo[step] += ids
            latest_ids = [v["video_id"] for v in latest]
            storage.set_channel(ch["id"], seen=latest_ids + [s for s in ch["seen"] if s not in latest_ids],
                                last_checked=True, last_error=None)
            print(f"   {ch['title']}: " + (", ".join(v["title"][:50] for v in new) if new else "nothing new"))
        if todo["details"]:
            print()
            run_enrich(video_ids=todo["details"], should_stop=JOB.stop_requested)
        settings = llm.load_settings()
        for kind, action, run in (("rate", "Rate", _rate_task), ("summarize", "Summarise", _summarize_task)):
            ids = todo[kind]
            if not ids:
                continue
            if not llm.is_configured(settings, kind):
                print(f"   {action}: no AI is set up for it in Settings → AI, so the new videos wait for you.")
                continue
            for i in range(0, len(ids), 50):   # summaries take at most 50 videos per task
                _queue_split(kind, f"{action} new from channels", ids[i:i + 50], run(_utc_now()))
            print(f"   {action}: {len(ids)} new video{'' if len(ids) == 1 else 's'} queued.")
        return True
    finally:
        _schedule_channel_check()

CHANNEL_BIG = 500              # a whole-channel import this big summarises at night, whatever the video lengths
CHANNEL_PAGES_RETRY_MINUTES = 30
_UPLOADS = {}                  # channel id -> (read at, all uploads): the estimate's read, reused by the import

def _build_channel_pages(channel_id, library):
    """Build channel knowledge pages once its queued summaries have finished."""
    import knowledge
    title = next((c["title"] for c in storage.get_channels() if c["id"] == channel_id), channel_id)
    snapshot = JOB.snapshot()
    summarizing = (any(lane["running"] and lane["kind"] == "summarize" for lane in snapshot["lanes"]) or
                   any(task["kind"] == "summarize" for task in snapshot["queue"]))
    if summarizing:
        at = (datetime.now() + timedelta(minutes=CHANNEL_PAGES_RETRY_MINUTES)).isoformat(timespec="seconds")
        JOB.start("knowledge", f"Knowledge pages: {title}", lambda: _build_channel_pages(channel_id, library),
                  key=["channel-pages", channel_id, at], not_before=at)
        print(f"Knowledge pages wait for {title}'s summaries; trying again at {at}.")
        return True
    built = 0
    for row in knowledge.status(library, channel_id):
        if JOB.stop_requested():
            break
        if row["summarised"] >= 3 and row["page"] != "ready":
            built += bool(knowledge.run_build(library, row["category"], channel_id))
    print(f"Built {built} knowledge page{'' if built == 1 else 's'} for {title}.")
    return True

def _channel_uploads(channel_id):
    """All of a channel's uploads, newest first; read again after an hour."""
    import time
    from extractor import read_latest_uploads
    hit = _UPLOADS.get(channel_id)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    videos = read_latest_uploads(channel_id, None)
    _UPLOADS[channel_id] = (time.time(), videos)
    return videos

def _channel_estimate(channel_id):
    """What importing a whole channel means: its videos, how many are new, and what summarising them costs."""
    import summarizer
    uploads = _channel_uploads(channel_id)
    removed = storage.removed_video_ids()
    uploads = [v for v in uploads if v["video_id"] not in removed]
    have, done = {v["video_id"] for v in storage.get_all_videos(include_removed=True)}, storage.summary_times()
    todo = [v for v in uploads if v["video_id"] not in done]
    settings = llm.load_settings()
    return {"videos": len(uploads), "new": sum(v["video_id"] not in have for v in uploads), "to_summarize": len(todo),
            "hours": round(sum(v.get("duration_seconds") or 0 for v in uploads) / 3600, 1),
            "summarize": summarizer.estimate_by_length([v.get("duration_seconds") or 0 for v in todo], settings),
            "night": len(todo) >= CHANNEL_BIG, "night_at": _next_time(llm.night_settings(settings)["start"])}

def _import_channel(channel_id):
    """Adds all of a followed channel's uploads to its source, fetches their details, then queues their summaries."""
    from classifier import classify_playlist_videos
    from enrich import run_enrich
    ch = next((c for c in storage.get_channels() if c["id"] == channel_id), None)
    if not ch:
        print("Error: this channel is not followed.")
        return False
    try:
        uploads = _channel_uploads(channel_id)
    except ValueError as e:
        print(f"Error: could not read the channel: {e}")
        return False
    print(f"Importing {ch['title']}: {len(uploads)} videos.")
    known = {v["video_id"]: v["category"] for v in storage.get_all_videos(include_removed=True)}
    for v in uploads:
        if v["channel"] == "Unknown Channel":
            v["channel"] = ch["title"]
    classify_playlist_videos([v for v in uploads if v["video_id"] not in known], load_taxonomy(library=ch["library_id"]))
    for v in uploads:   # videos already in the library keep their category
        v["category"] = known.get(v["video_id"], v["category"])
    # Not partial: the list is the whole channel, and videos the user removed from YourTube stay out
    counts = storage.save_playlist({"id": storage.channel_source(channel_id), "title": ch["title"], "url": ""},
                                   uploads, library_id=ch["library_id"])
    ids = [v["video_id"] for v in uploads]
    storage.set_channel(channel_id, seen=ids[:storage.CHANNEL_SEEN_KEEP])
    print(f"   {counts['added']} added, {len(ids) - counts['added']} already there.\n")
    run_enrich(video_ids=ids, limit=len(ids), should_stop=JOB.stop_requested)
    if JOB.stop_requested():
        return True
    done, settings = storage.summary_times(), llm.load_settings()
    todo = [v["video_id"] for v in storage.get_all_videos(playlist_id=storage.channel_source(channel_id)) if v["video_id"] not in done]
    if not todo:
        print("Every video already has a summary. Build its knowledge pages on the Knowledge page.")
        return True
    if not llm.is_configured(settings, "summarize"):
        print("No AI is set up for summaries in Settings → AI, so the videos wait for you.")
        return True
    at = _next_time(llm.night_settings(settings)["start"]) if len(todo) >= CHANNEL_BIG else None
    for i in range(0, len(todo), 50):   # summaries take at most 50 videos per task
        chunk, run = todo[i:i + 50], _summarize_task(_utc_now())
        if at:
            JOB.start("summarize", _label(f"Summarise {ch['title']} at night", chunk), run(chunk), key=["night"] + chunk,
                      not_before=at, resume=_resume_args(run, chunk))
        else:
            _queue_split("summarize", f"Summarise {ch['title']}", chunk, run)
    retry_at = (datetime.now() + timedelta(minutes=CHANNEL_PAGES_RETRY_MINUTES)).isoformat(timespec="seconds")
    JOB.start("knowledge", f"Knowledge pages: {ch['title']}",
              lambda: _build_channel_pages(channel_id, ch["library_id"]), key=["channel-pages", channel_id],
              not_before=at or retry_at)
    print(f"Summarise: {len(todo)} videos queued" + (f", starting {at} (night queue)" if at else "") +
          ". The channel's knowledge pages build by themselves after the summaries finish.")
    return True

# Task functions for _queue_split: run(since)(ids) -> the task. since: videos done after it are skipped (Retry, overlaps)
# Task builders: builder(ids) -> task function. Each carries .resume, the arguments _RESUME needs to make the same
# builder again after a restart (night tasks are saved in storage.queued_tasks).
def _rate_task(since):
    import rater
    build = lambda ids: lambda: rater.run_rate(ids, should_stop=JOB.stop_requested, done_since=since)
    build.resume = {"since": since}
    return build

def _summarize_task(since):
    import summarizer
    build = lambda ids: lambda: summarizer.run_summarize(ids, should_stop=JOB.stop_requested, done_since=since)
    build.resume = {"since": since}
    return build

def _course_task(per_week, daily_minutes=None):
    import summarizer
    build = lambda ids: lambda: summarizer.run_course(ids, per_week, should_stop=JOB.stop_requested, daily_minutes=daily_minutes)
    build.resume = {"per_week": per_week, "daily_minutes": daily_minutes}
    return build

_RESUME = {
    "rate": lambda a: _rate_task(a["since"]),
    "summarize": lambda a: _summarize_task(a["since"]),
    "course": lambda a: _course_task(a["per_week"], a.get("daily_minutes")),
}

def _resume_args(build, ids):
    """What to save for a night task made by `build` (one of the builders above); None: it can't be rebuilt."""
    args = getattr(build, "resume", None)
    return {**args, "ids": list(ids)} if args is not None else None

def restore_queued_tasks(now=None):
    """
    At start: queues again the night tasks saved before the dashboard stopped. A start time missed while it was
    off becomes now when the night window is still open, else the next night. Returns how many were queued.
    """
    now = now or datetime.now()
    window = llm.night_settings(llm.load_settings())
    restored = 0
    for row in storage.list_queued_tasks():
        args, build = row["args"], _RESUME.get(row["kind"])
        ids = args.get("ids")
        try:
            if build is None or not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
                raise ValueError("unknown task")
            run = build(args)(ids)
        except (KeyError, TypeError, ValueError):   # saved by another version: drop it rather than guess
            storage.delete_queued_task(row["id"])
            continue
        at = row["not_before"]
        if at <= now.isoformat(timespec="seconds"):
            at = (now.isoformat(timespec="seconds") if _in_window(now, window["start"], window["end"])
                  else _next_time(window["start"], now))
            storage.set_queued_task_time(row["id"], at)
        if JOB.start(row["kind"], row["label"], run, key=["night"] + ids, not_before=at, resume=args, saved=row["id"]):
            restored += 1
        else:   # the same task is already queued
            storage.delete_queued_task(row["id"])
    return restored

def _utc_now():
    """Now in SQLite's CURRENT_TIMESTAMP form, to compare with created_at columns."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

def _label(action, ids):
    """Task label: 'Rate: 3 videos', 'Rate: <title>' for one video, or the action alone for 'everything that needs it'."""
    if ids is None:
        return action
    if len(ids) == 1:
        title = next((v["title"] for v in storage.get_all_videos(include_removed=True) if v["video_id"] == ids[0]), ids[0])
        return f"{action}: {title[:60]}"
    return f"{action}: {len(ids)} videos"

def _pull_then_index(model):
    """Downloads a model; when it is the embedding model, builds the meaning index right away."""
    import embedder
    import local_setup
    ok = local_setup.pull_model(model, should_stop=JOB.stop_requested)
    if ok and model == embedder.model_name(llm.load_settings()) and not JOB.stop_requested():
        print()
        embedder.run_embed(should_stop=JOB.stop_requested)
    return ok

AUTO_EMBED_KINDS = {"sync", "details", "asr", "visual", "rate", "summarize"}
JOB = Job()

def _all_category_names():
    """Category names across every library, plus any still on a video."""
    names = {v["category"] for v in storage.get_all_videos(include_removed=True)}
    for lib in storage.get_libraries():
        names |= set(load_taxonomy(library=lib["id"]))
    return names

def _library(value):
    """A library id from a request: an existing library's id, else 1. 0 or 'all' means every library (None)."""
    if value in (0, "0", "all"):
        return None
    try:
        lib = int(value)
    except (TypeError, ValueError):
        return 1
    return lib if any(l["id"] == lib for l in storage.get_libraries()) else 1

def readiness(settings):
    """What the media features need on this computer, for the "What can I do now?" card. The AI tasks
    (ratings, summaries, Ask, sorting) come from public_settings' ready_for, which the page already has."""
    import embedder
    import local_asr
    import local_visual
    import voice

    def provider(task):
        return llm.media_provider(settings, task)

    embed = provider("embed")
    transcribe = provider("transcribe")
    slides = provider("slides")
    vision = local_visual.vision_model(settings) if slides == "local" else ""
    ffmpeg = shutil.which("ffmpeg") is not None
    slides_ready = True if slides != "local" else bool(
        ffmpeg and local_visual.available() and vision
        and local_visual.model_sees_images(settings["providers"]["ollama"].get("base_url") or "", vision))
    return {
        "ffmpeg": ffmpeg,
        "embed": {"provider": embed, "model": embedder.model_name(settings), "ready": embedder.available(settings)},
        "transcribe": {"provider": transcribe, "ready": True if transcribe != "local" else local_asr.available()},
        "slides": {"provider": slides, "model": vision, "ready": slides_ready},
        "voice": {"ready": voice.available()},
    }

GOAL_MAX_CATEGORIES = 50
GOAL_MAX_VIDEOS = 500

def _goal_fields(body, goal_lib, existing=None):
    """Checks a goal's fields from a request (create: existing None; update: only the keys sent).
    Returns (fields, error). goal_lib is the goal's library, or None when it isn't known yet (library 0)."""
    fields = {}
    if existing is None or "title" in body:
        title = body.get("title")
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 120:
            return None, "title must be a non-empty string of at most 120 characters"
        fields["title"] = title.strip()
    if "due" in body:
        due = body["due"]
        if due is not None:
            try:
                ok = isinstance(due, str) and len(due) == 10 and 2000 <= datetime.strptime(due, "%Y-%m-%d").year <= 2100
            except ValueError:
                ok = False
            if not ok:
                return None, "due must be a date as YYYY-MM-DD, or null"
        fields["due"] = due
    libs = None
    if "video_ids" in body:
        ids = body["video_ids"]
        if (not isinstance(ids, list) or len(ids) > GOAL_MAX_VIDEOS or not all(isinstance(i, str) for i in ids)
                or len(set(ids)) != len(ids)):
            return None, f"video_ids must be a list of up to {GOAL_MAX_VIDEOS} different video ids"
        known = {v["video_id"] for v in storage.get_library()}
        if any(i not in known for i in ids):
            return None, "Unknown video id"
        libs = storage.video_libraries()
        if ids and goal_lib is None:
            goal_lib = libs.get(ids[0], 1)   # library 0: the first video's library
        if any(libs.get(i, 1) != goal_lib for i in ids):
            return None, "Pick videos from one library"
        fields["video_ids"] = ids
    if "categories" in body:
        cats = body["categories"]
        if (not isinstance(cats, list) or len(cats) > GOAL_MAX_CATEGORIES or not all(isinstance(c, str) for c in cats)
                or len(set(cats)) != len(cats)):
            return None, f"categories must be a list of up to {GOAL_MAX_CATEGORIES} different names"
        if cats:
            if goal_lib is None:
                return None, "Choose a library first: categories belong to one library"
            libs = libs or storage.video_libraries()
            names = set(load_taxonomy(library=goal_lib)) | {FALLBACK_CATEGORY} | {
                v["category"] for v in storage.get_library() if libs.get(v["video_id"], 1) == goal_lib}
            if any(c not in names for c in cats):
                return None, "Unknown category"
        fields["categories"] = cats
    if existing is not None and "reached" in body:
        if not isinstance(body["reached"], bool):
            return None, "reached must be true or false"
        fields["reached"] = body["reached"]
    merged = {**(existing or {}), **fields}
    if not merged.get("categories") and not merged.get("video_ids"):
        return None, "Pick categories or videos for this goal"
    fields["library_id"] = goal_lib if goal_lib is not None else 1
    return fields, None

def _library_videos(library):
    """IDs of the videos in a library."""
    return [vid for vid, lib in storage.video_libraries().items() if lib == library]

def _check_history(browser, cookies):
    """Reads the newest part of the YouTube watch history and keeps the library videos in it as suggestions."""
    from extractor import read_history, HISTORY_COUNT
    print(f"Reading your YouTube watch history (newest {HISTORY_COUNT} videos). Nothing changes on YouTube.")
    try:
        ids = read_history(browser, cookies)
    except ValueError as e:
        print(f"Error: {e}")
        return False
    res = storage.save_history_matches(ids)
    print(f"Read {res['read']} videos; {res['in_library']} of them are in your library and not marked watched"
          f" ({res['new']} new). Confirm them on Home.")
    return True

def _forget_library(lib_id):
    """After a library is deleted: its taxonomy file and its settings entry (presets, notes, proposal, interests)."""
    from classifier import taxonomy_path
    path = taxonomy_path(lib_id)
    if os.path.exists(path):
        os.remove(path)
    settings = llm.load_settings()
    if str(lib_id) in (settings.get("libraries") or {}):
        settings["libraries"].pop(str(lib_id))
        llm.save_settings(settings)

def _reclassify(library=None, ids=None, unlock=False):
    """Keyword re-sorting with each video's own library's categories. Returns how many changed."""
    libs = storage.video_libraries()
    targets = list(ids) if ids is not None else [v for v, l in libs.items() if library is None or l == library]
    by_lib = {}
    for vid in targets:
        by_lib.setdefault(libs.get(vid, 1), []).append(vid)
    return sum(storage.reclassify_videos(_classifier(lib), vids, unlock=unlock) for lib, vids in by_lib.items())

def _transcript_categories(settings):
    from enrich import transcripts_wanted
    return {n: transcripts_wanted(n, settings) for n in sorted(_all_category_names())}

def _visual_categories(settings):
    names = _all_category_names()
    on = settings.get("visuals") or {}
    return {n: bool(on.get(n)) for n in sorted(names)}

def build_state(library=1):
    """Everything the dashboard shows. Categories, presets, notes, the proposal and interests are those of `library`
    (None = all libraries: categories are the union, and the rest are library 1's)."""
    settings = llm.load_settings()
    if library is None:
        taxonomy = {}
        for lib in storage.get_libraries():
            for name, kws in load_taxonomy(library=lib["id"]).items():
                taxonomy.setdefault(name, kws)
    else:
        taxonomy = load_taxonomy(library=library)
    global _VOICE_AVAILABLE
    if not _VOICE_AVAILABLE:   # only "yes" is kept: installing faster-whisper later must not need a restart
        _VOICE_AVAILABLE = voice.available()
    try:
        import embedder
        indexed = storage.indexed_videos(embedder.model_name(settings))
    except Exception:
        indexed = []
    return {
        "library": library or 0,
        "libraries": storage.get_libraries(),
        "playlists": storage.get_playlists(),
        "videos": storage.get_library(),
        "taxonomy": taxonomy,
        "tax_key": storage.taxonomy_key(taxonomy),   # matches videos.ai_no_match while the categories stay the same
        "fallback_category": FALLBACK_CATEGORY,
        "job": JOB.snapshot(),
        "ai": llm.public_settings(settings, library or 1),
        "transcripts": _transcript_categories(settings),
        "visual_categories": _visual_categories(settings),
        "details_after_sync": bool(settings.get("details_after_sync")),
        "use_descriptions": settings.get("use_descriptions", True) is not False,
        "platform": sys.platform,
        "voice": _VOICE_AVAILABLE,
        "summarised": list(storage.summary_times()),   # video ids with a summary (Knowledge: Summarise 5)
        "other_language": storage.other_language(settings.get("language") or "English"),
        "courses": storage.list_courses(),
        "paths": storage.list_paths(library or None),   # library 0 = all libraries
        "goals": storage.list_goals(library or None),
        "review": storage.review_today(library or None),   # today's quiz questions (Home: Daily review)
        "watched_elsewhere": storage.history_suggestions(),
        "taste": storage.event_counts(),   # decisions recorded for a future taste model   # found in the YouTube history, not marked watched yet
        "indexed": indexed,
    }

class Handler(BaseHTTPRequestHandler):
    server_version = "YourTube/0.3"

    def log_message(self, fmt, *args):
        pass  # keep the console quiet; errors are returned to the UI

    # --- helpers -------------------------------------------------------------
    def _token_help(self):
        port = self.server.server_address[1]
        return TOKEN_HELP.replace("{port}", "" if port == 8765 else f" --port {port}")   # the link must name this server's port

    def _token_ok(self):
        if TOKEN is None:
            return True
        jar = SimpleCookie(self.headers.get("Cookie") or "")
        morsel = jar.get(self._cookie_name()) or jar.get(TOKEN_COOKIE)
        return morsel is not None and _same(morsel.value, TOKEN)

    def _cookie_name(self):
        return f"{TOKEN_COOKIE}_{self.server.server_port}"

    def _can_open_folder(self):
        # A phone over Tailscale would open the folder on this computer, not on the phone; Docker has no desktop.
        # tailscale serve connects from 127.0.0.1 too, so the address alone can't tell: the Host name must be local.
        return self._local() and self.client_address[0] in ("127.0.0.1", "::1") and not os.path.exists("/.dockerenv")

    def _remote_state(self):
        host, local = remote_host(), self._local()
        return {"host": host, "detected": tailscale_name() if local else None, "local": local,
                # The access link with its token: only shown on this computer, to be opened once on the phone
                "link": f"https://{host}/?t={TOKEN}" if local and host and TOKEN else None}

    def _host(self):
        return (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]").lower()

    def _local(self):
        """Opened on this computer (not from the phone through Tailscale)."""
        return self._host() in ALLOWED_HOSTS

    def _host_ok(self):
        host = self._host()
        return host in ALLOWED_HOSTS or (bool(host) and host == remote_host())

    def _send(self, code, body, content_type="application/json; charset=utf-8", extra_headers=None):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        cache = (extra_headers or {}).get("Cache-Control", "no-store")
        self.send_header("Cache-Control", cache)
        for k, v in (extra_headers or {}).items():
            if k == "Cache-Control":
                continue
            self.send_header(k, v)
        self.end_headers()
        self._headers_sent = True
        self.wfile.write(data)

    def _json(self, obj, code=200):
        self._send(code, json.dumps(obj, default=str))

    def _error(self, msg, code=400):
        if code in (401, 403):
            applog.get("http").warning("Request denied: %s %s (%s)", self.command,
                                        urlparse(self.path).path, msg)
        self._json({"error": msg}, code)

    def _queued(self, started, **extra):
        """Reply for a task handed to JOB: where it is in the queue, or 409 when it is already there."""
        if started is None:
            return self._error("That task is already running or waiting in the queue", 409)
        snap, lane = JOB.snapshot(), started.get("lane")
        ahead = [l["label"] for l in snap["lanes"] if l["running"] and l["lane"] == lane and l["id"] != started["id"]] + \
                [t["label"] for t in snap["queue"] if t["lane"] == lane and t["id"] < started["id"] and not t["not_before"]]
        return self._json({"ok": True, "id": started["id"], "position": started["position"], "after": ahead, **extra})

    def _queued_split(self, kind, action, ids, run, **extra):
        """_queue_split, as a reply: with a night task it has night: {videos, at, only (nothing runs now)}."""
        started, night, late, at = _queue_split(kind, action, ids, run)
        reply = {"night": {"videos": len(late), "at": at, "only": started is None}} if night else {}
        return self._queued(started or night, **reply, **extra)

    def _body(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise json.JSONDecodeError("bad Content-Length", "", 0) from None
        if length < 0:
            raise json.JSONDecodeError("bad Content-Length", "", 0)
        if length > MAX_BODY:
            raise BodyTooLarge()
        raw = self.rfile.read(length) if length else b"{}"
        data = json.loads(raw or b"{}")
        if not isinstance(data, dict):
            raise json.JSONDecodeError("expected a JSON object", "", 0)
        return data

    # --- GET -------------------------------------------------------------------
    def do_GET(self):
        self._handle_request(self._do_get, "GET")

    def do_POST(self):
        self._handle_request(self._do_post, "POST")

    def _handle_request(self, handler, method):
        try:
            handler()
        except (BrokenPipeError, ConnectionResetError):
            pass  # the browser went away mid-reply (reload, closed tab); nothing to report
        except Exception:
            applog.get("http").exception("Request failed: %s %s", method, urlparse(self.path).path)
            if not getattr(self, "_headers_sent", False):
                self._headers_buffer = []
                try:
                    self._json({"error": "Something went wrong. Details are in logs/yourtube.log"}, 500)
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass

    def _do_get(self):
        if not self._host_ok():
            return self._error("Forbidden host", 403)
        url = urlparse(self.path)
        if url.path.startswith("/static/") and url.path[len("/static/"):] in PUBLIC_STATIC:
            path, ctype = STATIC[url.path[len("/static/"):]]
            if not os.path.isfile(path):
                return self._error("Not found", 404)
            with open(path, "rb") as f:
                return self._send(200, f.read(), ctype, extra_headers={"Cache-Control": "public, max-age=604800"})
        qs = parse_qs(url.query)
        playlist = (qs.get("playlist") or ["all"])[0]

        if url.path == "/favicon.ico":
            return self._send(302, b"", "text/plain", extra_headers={"Location": "/static/icon.svg"})

        if TOKEN is not None and url.path in ("/", "/index.html") and "t" in qs:
            if not _same(qs["t"][0], TOKEN):
                return self._send(200, self._token_help(), "text/html; charset=utf-8")
            # Swap the link's token for a cookie, then drop it from the address bar
            cookie = f"{self._cookie_name()}={TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000"
            if not self._local():   # the phone's address is HTTPS (tailscale serve): never send the token over plain HTTP
                cookie += "; Secure"
            return self._send(303, b"", "text/plain", extra_headers={"Location": "/", "Set-Cookie": cookie})
        if not self._token_ok():
            if url.path in ("/", "/index.html"):
                return self._send(200, self._token_help(), "text/html; charset=utf-8")
            return self._error("Open the dashboard link with its access token", 401)

        if url.path in ("/", "/index.html"):
            with open(os.path.join(WEB_DIR, "index.html"), "rb") as f:
                return self._send(200, f.read(), "text/html; charset=utf-8")
        if url.path.startswith("/static/"):
            name = url.path[len("/static/"):]
            if name not in STATIC:
                return self._error("Not found", 404)
            path, ctype = STATIC[name]
            if not os.path.isfile(path):
                return self._error("Not found", 404)
            with open(path, "rb") as f:
                data = f.read()
            cache = "no-cache" if name in NO_CACHE_STATIC else "public, max-age=604800"
            return self._send(200, data, ctype, extra_headers={"Cache-Control": cache})
        m = _FRAME_PATH.match(url.path)
        if m:
            path = os.path.join(FRAMES_DIR, m.group(1), m.group(2) + ".jpg")
            if not os.path.isfile(path):
                return self._error("Not found", 404)
            with open(path, "rb") as f:
                return self._send(200, f.read(), "image/jpeg", extra_headers={"Cache-Control": "max-age=86400"})
        if url.path == "/docs/api":
            with open(os.path.join(STATIC_DIR, "api.html"), "rb") as f:
                return self._send(200, f.read(), "text/html; charset=utf-8")
        if url.path.startswith("/download/") or url.path == "/docs/setup":
            name = "SETUP.md" if url.path == "/docs/setup" else url.path[len("/download/"):]
            if name not in DOWNLOADS:
                return self._error("Not found", 404)
            path, ctype = DOWNLOADS[name]
            if name == "yourtube.log":
                path = applog.LOG_FILE
            if name == "yourtube.log" and not os.path.isfile(path):
                return self._error("Log file not found", 404)
            with open(path, "rb") as f:
                data = f.read()
            headers = {"Content-Disposition": f'attachment; filename="{name}"'} if url.path.startswith("/download/") else None
            return self._send(200, data, ctype, extra_headers=headers)
        if url.path == "/api/files":
            import embedder
            return self._json({**files.usage(), "backups": files.list_backups(), "exports": files.list_exports(),
                               "database": files.db_breakdown(), "playlists": files.playlist_sizes(),
                               "other_vectors": files.vectors_other_models(embedder.model_name(llm.load_settings()))})
        if url.path == "/api/files/developer":
            settings = llm.load_settings()
            if not settings.get("developer"):
                return self._error("Not found", 404)
            keys = sum(1 for k, p in llm.PROVIDERS.items()
                       if (settings["providers"].get(k) or {}).get("api_key") or (p.get("env") and os.environ.get(p["env"])))
            return self._json({"tables": files.tables(), "can_open": self._can_open_folder(),
                               "protection": {"token": TOKEN is not None, "host": self.server.server_address[0],
                                              "post_header": True, "keys": keys,
                                              "local_only": bool(settings.get("local_only"))}})
        if url.path == "/api/remote":
            return self._json(self._remote_state())
        if url.path in ("/api/digest", "/api/export/digest"):
            import digest
            def num(key, default, cast=int):
                try:
                    return cast((qs.get(key) or [default])[0])
                except (TypeError, ValueError):
                    return cast(default)
            lib = _library((qs.get("library") or ["0"])[0])
            d = digest.build(lib or None, minutes_a_day=num("mins", 60), days_a_week=num("days", 5),
                             speed=num("speed", 1.0, float))
            if url.path == "/api/digest":
                return self._json(d)
            name = f"Week to {d['until']}.md"
            lib_name = next((l["name"] for l in storage.get_libraries() if l["id"] == lib), "") if lib else ""
            data = digest.markdown(d, lib_name).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path == "/api/channels":
            next_check = next((t["not_before"] for t in JOB.snapshot()["queue"] if t["kind"] == "channels" and t["not_before"]), None)
            channels = storage.get_channels()
            hidden = [n for n in llm.load_settings().get("channel_suggestions_hidden") or [] if isinstance(n, str)]
            return self._json({"channels": [{k: v for k, v in c.items() if k != "seen"} for c in channels],
                               "hours": _channel_hours(), "hour_choices": list(CHANNEL_HOURS), "next_check": next_check,
                               "suggestions": storage.channel_suggestions([c["title"] for c in channels] + list(hidden),
                                                                              exclude_ids=[c["id"] for c in channels])})
        if url.path == "/api/ai/usage":
            midnight = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)   # this computer's day
            utc = lambda t: t.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
            return self._json({"today": storage.usage_summary(utc(midnight)),
                               "days30": storage.usage_summary(utc(midnight - timedelta(days=29))),
                               "limits": llm.pace_status()})
        if url.path == "/api/openapi.json":
            spec_path = os.path.join(ROOT_DIR, "docs", "openapi.json")
            if not os.path.isfile(spec_path):
                return self._error("Not found", 404)
            with open(spec_path, "rb") as f:
                return self._send(200, f.read(), "application/json; charset=utf-8")
        if url.path.startswith("/files/exports/"):
            name = url.path[len("/files/exports/"):]
            path = files.get_saved("exports", name)
            if path is None:
                return self._error("Not found", 404)
            with open(path, "rb") as f:
                data = f.read()
            return self._send(200, data, "application/octet-stream",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path == "/api/state":
            return self._json(build_state(_library((qs.get("library") or ["1"])[0])))
        if url.path == "/api/job":
            return self._json(JOB.snapshot())
        if url.path == "/api/logs":
            levels = {"debug": 10, "info": 20, "warning": 30, "error": 40, "critical": 50}
            level_name = (qs.get("level") or ["warning"])[0].lower()
            if level_name not in levels:
                return self._error("level must be debug, info, warning, error or critical")
            try:
                limit = max(1, min(1000, int((qs.get("lines") or ["200"])[0])))
            except ValueError:
                return self._error("lines must be a number")
            records = []
            if os.path.isfile(applog.LOG_FILE):
                with open(applog.LOG_FILE, encoding="utf-8", errors="replace") as f:
                    for line in f:
                        if re.match(r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d (DEBUG|INFO|WARNING|ERROR|CRITICAL) ", line):
                            records.append([line.rstrip("\n")])
                        elif records:
                            records[-1].append(line.rstrip("\n"))
                minimum = levels[level_name]
                records = [r for r in records if levels.get(re.match(r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d (\w+)", r[0]).group(1).lower(), 0) >= minimum]
            selected = []
            count = 0
            for record in reversed(records):
                if count + len(record) > limit:
                    continue
                selected.append(record)
                count += len(record)
            lines = [line for record in reversed(selected) for line in record]
            return self._json({"path": applog.LOG_FILE, "lines": lines})
        if url.path == "/api/export/markdown":
            vid = (qs.get("id") or [""])[0]
            v = next((x for x in storage.get_library() if x["video_id"] == vid), None)
            if v is None:
                return self._error("Unknown video", 404)
            name = safe_filename(v["title"]) + ".md"
            data = video_markdown(v, storage.get_details(vid), storage.get_summary(vid)).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path in ("/api/playlists/remove", "/api/playlists/archive"):
            plan = storage.remove_playlist_plan if url.path.endswith("remove") else storage.archive_plan
            try:
                return self._json(plan((qs.get("id") or [""])[0]))
            except ValueError as e:
                return self._error(str(e), 404)
        if url.path == "/api/retrieve":
            import retrieval
            q = (qs.get("q") or [""])[0][:500]
            if not q.strip():
                return self._error("q is required")
            split = lambda name: [x for x in (qs.get(name) or [""])[0].split(",") if x]
            filters = {"categories": split("categories"), "playlists": split("playlists"), "video_ids": split("videos"),
                       "include_done": (qs.get("done") or ["1"])[0] != "0"}
            k = max(1, min(30, int((qs.get("k") or ["8"])[0] or 8)))
            return self._json(retrieval.retrieve(q, k=k, filters=filters))
        if url.path == "/api/ask/history":
            return self._json({"items": storage.list_asks((qs.get("q") or [""])[0][:200])})
        if url.path in ("/api/ask/item", "/api/export/ask"):
            import asker
            from exporter import ask_markdown
            try:
                item = storage.get_ask(int((qs.get("id") or ["0"])[0]))
            except ValueError:
                item = None
            if item is None:
                return self._error("Unknown question", 404)
            if url.path == "/api/ask/item":
                return self._json({"thread": [asker.from_history(x) for x in storage.get_thread(item["id"])]})
            name = safe_filename("Q " + item["question"]) + ".md"
            data = ask_markdown(storage.get_thread(item["id"])).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path in ("/api/embed/status", "/api/embed/estimate"):
            import embedder
            settings = llm.load_settings()
            wanted = (qs.get("provider") or [""])[0]
            if wanted in llm.MEDIA_TASKS["embed"]["providers"]:   # estimate a choice before it is saved
                settings = {**settings, "tasks": {**settings.get("tasks", {}), "embed": wanted}}
            model = embedder.model_name(settings)
            status = storage.embedding_status(model)
            if url.path == "/api/embed/status":
                return self._json({"model": model, "available": embedder.available(settings), **status})
            engine = llm.media_provider(settings, "embed")
            missing = storage.docs_missing_embeddings(model)
            if engine == "local":
                cost, sends = 0.0, "Nothing is sent; indexed text is processed locally."
            else:
                price = llm.MEDIA_PRICES.get((engine, model.split(":", 1)[1]), 0.0)
                tokens = sum(max(1, len(row.get("text", "")) // 4) for row in missing)
                cost = round(tokens / 1_000_000 * price, 5)
                sends = f"About {tokens:,} tokens of indexed text are sent to {llm.PROVIDERS[engine]['label']}."
            return self._json({"model": model, "available": embedder.available(settings), "pieces": len(missing),
                               "cost": cost, "sends": sends, **status})
        if url.path == "/api/visuals/plan":
            import local_visual
            settings = llm.load_settings()
            cands = storage.videos_needing_visuals(None, local_visual.visual_categories(settings))
            secs = sum(v.get("duration_seconds") or 0 for v in cands)
            model = local_visual.vision_model(settings)
            base = settings["providers"]["ollama"].get("base_url")
            engine = llm.media_provider(settings, "slides")
            frames = max(1, round(secs / 60 * local_visual.FRAMES_PER_MINUTE)) if cands else 0
            helper = llm.helper_for(settings, "slides")
            cloud = engine if engine != "local" else (helper if helper and helper != "local" else None)
            if cloud is None:
                cost, sends = 0.0, "Nothing is sent; video downloads and frame analysis run locally."
            else:   # with a cloud helper: the most it can cost (as if the cloud read every video)
                cfg = settings["providers"][cloud]
                price = llm.PRICES.get(cfg.get("model"), (None, None))[0]
                tokens = frames * llm.IMAGE_TOKENS.get(llm.PROVIDERS[cloud]["kind"], 258)
                cost = round(tokens / 1_000_000 * price, 5) if price is not None else None
                sends = f"About {frames} slide frames are sent to {llm.PROVIDERS[cloud]['label']}" + (
                    " (at most: the helper shares the work)." if cloud != engine else ".")
            return self._json({"available": local_visual.available(), "model": model, "engine": engine,
                               "model_ok": bool(model) and local_visual.model_sees_images(base, model),
                               "videos": len(cands), "seconds": secs,
                               "minutes": round(local_visual.estimate_minutes(secs) + len(cands) * 15 / 60, 1),
                               "frames": frames, "cost": cost, "sends": sends})
        if url.path in ("/api/asr/plan", "/api/asr/estimate"):
            import local_asr
            ids = (qs.get("ids") or [""])[0].split(",") if "ids" in qs else None
            ids = [i.strip() for i in ids if i.strip()] if ids else None
            estimate = local_asr.estimate(ids)
            return self._json(estimate)
        if url.path == "/api/search":
            q = (qs.get("q") or [""])[0][:200]
            kinds = [k for k in (qs.get("kinds") or [""])[0].split(",") if k in storage.SEARCH_KINDS] or None
            if kinds is None and llm.load_settings().get("use_descriptions", True) is False:
                kinds = [k for k in storage.SEARCH_KINDS if k != "description"]
            if (qs.get("meaning") or ["0"])[0] == "1":
                import retrieval
                return self._json(retrieval.search_by_meaning(q, kinds))
            return self._json(storage.search(q, kinds))
        if url.path == "/api/readiness":
            return self._json(readiness(llm.load_settings()))
        if url.path == "/api/local/status":
            import local_setup
            return self._json(local_setup.status())
        if url.path in ("/api/knowledge", "/api/knowledge/page", "/api/export/knowledge"):
            import knowledge
            lib = _library((qs.get("library") or ["1"])[0]) or 1
            channel = (qs.get("channel") or [""])[0] or None
            if url.path == "/api/knowledge":
                return self._json({"library": lib, "channel": channel, "categories": knowledge.status(lib, channel)})
            category = (qs.get("category") or [""])[0]
            found = storage.get_page(lib, knowledge.page_key(category, channel))
            if url.path == "/api/knowledge/page":
                return self._json(found or {"page": None})
            if not found:
                return self._error("No page for this category yet", 404)
            name = safe_filename(category) + ".md"
            data = knowledge.page_markdown(category, found["page"], found["sources"]).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path == "/api/accuracy":
            return self._json(storage.list_accuracy((qs.get("id") or [None])[0] or None))
        if url.path == "/api/summary":
            import summarizer
            vid = (qs.get("id") or [""])[0]
            summary = storage.get_summary(vid)   # None: not summarised yet (not an error)
            # moments=0: the summary at once; "Also in" moments can take a while (first meaning-index load), so the page asks for them after
            want = (qs.get("moments") or ["1"])[0] != "0"
            return self._json({"summary": summary, "moments": summarizer.related_moments(vid, summary) if summary and want else {}})
        if url.path == "/api/course":
            return self._json({"course": storage.get_course((qs.get("id") or [""])[0])})
        if url.path == "/api/path":
            try:
                path_id = int((qs.get("id") or [""])[0])
            except (TypeError, ValueError):
                path_id = None
            path = storage.get_path(path_id) if path_id is not None else None
            if path is None:
                return self._error("Unknown learning path", 404)
            return self._json({"path": {**path,
                                        "courses": {vid: storage.get_course(vid) or None for vid in path["video_ids"]}}})
        if url.path == "/api/course/markdown":
            vid = (qs.get("id") or [""])[0]
            v = next((x for x in storage.get_library() if x["video_id"] == vid), None)
            course = storage.get_course(vid)
            if v is None or not course:
                return self._error("No course for this video", 404)
            try:
                speed = float((qs.get("speed") or ["1"])[0])
            except ValueError:
                speed = 1.0
            if not 0.5 <= speed <= 4:   # anything outside the range falls back to normal speed
                speed = 1.0
            name = safe_filename("Course " + v["title"]) + ".md"
            data = course_markdown(v, course, speed).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path == "/api/path/markdown":
            try:
                path_id = int((qs.get("id") or [""])[0])
            except (TypeError, ValueError):
                path_id = None
            path = storage.get_path(path_id) if path_id is not None else None
            if path is None:
                return self._error("Unknown learning path", 404)
            try:
                speed = float((qs.get("speed") or ["1"])[0])
            except ValueError:
                speed = 1.0
            if not 0.5 <= speed <= 4:
                speed = 1.0
            videos_by_id = {v["video_id"]: v for v in storage.get_library()}
            courses_by_id = {vid: storage.get_course(vid) for vid in path["video_ids"]}
            name = safe_filename("Path " + path["title"]) + ".md"
            data = path_markdown(path, videos_by_id, courses_by_id, speed).encode("utf-8")
            files.save_export(name, data)
            return self._send(200, data, "text/markdown; charset=utf-8",
                              extra_headers={"Content-Disposition": _attachment(name)})
        if url.path == "/api/video/activity":
            return self._json({"activity": storage.get_activity((qs.get("id") or [""])[0])})
        if url.path == "/api/video":
            vid = (qs.get("id") or [""])[0]
            details = storage.get_details(vid)
            return self._json({"details": details}) if details is not None else self._error("No details yet", 404)
        if url.path == "/api/export":
            fmt = (qs.get("format") or ["csv"])[0]
            videos = storage.get_all_videos(None if playlist == "all" else playlist, include_removed=True)
            stamp = datetime.now().strftime("%Y%m%d")
            if fmt == "json":
                data = json.dumps(videos, indent=2, default=str, ensure_ascii=False).encode("utf-8")
                name = f"yourtube_{stamp}.json"
                files.save_export(name, data)
                return self._send(200, data,
                                  extra_headers={"Content-Disposition": f'attachment; filename="yourtube_{stamp}.json"'})
            data = ("﻿" + videos_to_csv(videos)).encode("utf-8")
            files.save_export(f"yourtube_{stamp}.csv", data)
            return self._send(200, data, "text/csv; charset=utf-8",
                              extra_headers={"Content-Disposition": f'attachment; filename="yourtube_{stamp}.csv"'})
        return self._error("Not found", 404)

    # --- POST ------------------------------------------------------------------
    def _do_post(self):
        # Custom header + JSON content type force a CORS preflight, which we never answer,
        # so other websites open in the browser cannot drive this API.
        if not self._host_ok() or self.headers.get("X-YTKB") != "1":
            return self._error("Forbidden", 403)
        if not self._token_ok():
            return self._error("Open the dashboard link with its access token", 401)
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            return self._error("Expected JSON", 415)
        try:
            body = self._body()
        except BodyTooLarge:
            return self._error("Request too large", 413)
        except json.JSONDecodeError:
            return self._error("Invalid JSON")

        path = urlparse(self.path).path
        if path == "/api/voice/transcribe":
            if not voice.available():
                return self._error("Voice input needs local transcription. Run: bash setup/setup.sh --local-ai", 503)
            audio = body.get("audio")
            mime = body.get("mime")
            if not isinstance(audio, str):
                return self._error("Could not read the recording")
            try:
                data = base64.b64decode(audio, validate=True)
            except (binascii.Error, ValueError):
                return self._error("Could not read the recording")
            try:
                return self._json(voice.transcribe_clip(data, mime))
            except ValueError as e:
                applog.get("http").warning("Voice transcription failed: reason=%s bytes=%d", str(e), len(data))
                return self._error(str(e))
            except Exception:
                applog.get("http").exception("Voice transcription failed unexpectedly (%d bytes)", len(data))
                return self._error("Could not transcribe the recording", 500)
        try:
            if path == "/api/videos/update":
                ids = body.get("ids") or []
                if body.get("reset_category"):
                    changed = _reclassify(ids=ids, unlock=True)
                    return self._json({"ok": True, "changed": changed})
                n = storage.update_videos(ids, status=body.get("status"),
                                          category=_clean(body.get("category")), notes=body.get("notes"))
                return self._json({"ok": True, "updated": n})
            if path == "/api/videos/opened":
                vid = body.get("id")
                if not isinstance(vid, str) or not vid or len(vid) > 64:
                    return self._error("id is required")
                return self._json({"ok": True, "recorded": storage.record_opened(vid)})

            lib = _library(body.get("library"))
            if path in ("/api/ingest", "/api/channels/follow") and lib is not None and lib == storage.sample_library_id():
                lib = 1   # real playlists and channels never go into the sample library

            if path == "/api/sample":
                import sample_library
                action = body.get("action")
                if action == "load":
                    return self._json({"ok": True, "library": sample_library.load(), "libraries": storage.get_libraries()})
                if action == "remove":
                    with JOB.lock:   # a waiting or running task may be working on a sample video
                        if any(l.state["running"] or l.pending for l in JOB.lanes.values()):
                            return self._error("Wait for the running tasks to finish, or stop them, then remove the sample.", 409)
                        removed = sample_library.remove()
                    return self._json({"ok": True, **removed, "libraries": storage.get_libraries()})
                return self._error('action must be "load" or "remove"')
            if path in ("/api/taxonomy", "/api/categories/rename", "/api/categories/delete", "/api/reclassify",
                        "/api/presets", "/api/ai/discover", "/api/ai/proposal/apply", "/api/ai/proposal/dismiss",
                        "/api/categories/separate") and lib is None:
                return self._error("Choose a library first: categories belong to one library")

            if path == "/api/libraries":
                action = body.get("action")
                if action == "create":
                    return self._json({"ok": True, "id": storage.create_library(body.get("name")), "libraries": storage.get_libraries()})
                lib_id = body.get("id")
                if not isinstance(lib_id, int) or isinstance(lib_id, bool):
                    return self._error("id must be a number")
                if action == "rename":
                    storage.rename_library(lib_id, body.get("name"))
                elif action == "delete":
                    storage.delete_library(lib_id)
                    _forget_library(lib_id)
                else:
                    return self._error("Unknown action")
                return self._json({"ok": True, "libraries": storage.get_libraries()})

            if path == "/api/channels/follow":
                value, auto = _clean(body.get("value")), body.get("auto", "summarize")
                if not isinstance(value, str) or not value or len(value) > 300:
                    return self._error("Give a channel link, @handle or video link")
                if auto not in storage.CHANNEL_AUTO:
                    return self._error(f"auto must be one of {', '.join(storage.CHANNEL_AUTO)}")
                library = lib or 1
                from extractor import video_id_from_url
                vid = video_id_from_url(value) or (value if re.fullmatch(r"[\w-]{11}", value) else None)
                label = _label("Follow the channel of", [vid]) if vid else f"Follow channel: {value[:60]}"
                return self._queued(JOB.start("channels", label, lambda: _follow_channel(value, library, auto), key=["follow", value]))

            if path == "/api/channels/update":
                if "hours" in body:
                    if body["hours"] not in CHANNEL_HOURS:
                        return self._error(f"hours must be one of {', '.join(map(str, CHANNEL_HOURS))}")
                    settings = llm.load_settings()
                    settings["channel_hours"] = body["hours"]
                    llm.save_settings(settings)
                    for t in JOB.snapshot()["queue"]:   # the waiting check moves to the new interval
                        if t["kind"] == "channels" and t["not_before"]:
                            JOB.request_stop(t["id"])
                    _schedule_channel_check()
                    return self._json({"ok": True, "hours": body["hours"]})
                if body.get("auto") not in storage.CHANNEL_AUTO:
                    return self._error(f"auto must be one of {', '.join(storage.CHANNEL_AUTO)}")
                if not storage.set_channel(_clean(body.get("id")) or "", auto=body["auto"]):
                    return self._error("Not a followed channel", 404)
                return self._json({"ok": True})

            if path == "/api/channels/unfollow":
                if not storage.unfollow_channel(_clean(body.get("id")) or ""):
                    return self._error("Not a followed channel", 404)
                if not storage.get_channels():   # the last one: no need for the waiting check
                    for t in JOB.snapshot()["queue"]:
                        if t["kind"] == "channels" and t["not_before"]:
                            JOB.request_stop(t["id"])
                return self._json({"ok": True})

            if path == "/api/channels/hide-suggestion":
                name = body.get("name")
                if not isinstance(name, str) or not name.strip() or len(name) > 200:
                    return self._error("Give the channel name (up to 200 characters)")
                settings = llm.load_settings()
                hidden = [n for n in settings.get("channel_suggestions_hidden") or []
                          if isinstance(n, str) and n.lower() != name.strip().lower()]
                settings["channel_suggestions_hidden"] = (hidden + [name.strip()])[-200:]   # newest 200
                llm.save_settings(settings)
                return self._json({"ok": True})

            if path in ("/api/channels/estimate", "/api/channels/import"):
                cid = _clean(body.get("id")) or ""
                if not any(c["id"] == cid for c in storage.get_channels()):
                    return self._error("Not a followed channel", 404)
                if path == "/api/channels/import":
                    title = next(c["title"] for c in storage.get_channels() if c["id"] == cid)
                    return self._queued(JOB.start("channels", f"Import all of {title}", lambda: _import_channel(cid), key=["import", cid]))
                try:
                    return self._json(_channel_estimate(cid))
                except ValueError as e:
                    return self._error(f"Could not read the channel: {e}", 502)

            if path == "/api/channels/check":
                if not storage.get_channels():
                    return self._error("No channel is followed yet")
                return self._queued(JOB.start("channels", "Check followed channels now", _check_channels, key="now"))

            if path == "/api/videos/remove":
                ids = body.get("ids")
                if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
                    return self._error("ids must be a non-empty list of video IDs")
                return self._queued(JOB.start("remove", _label("Remove", ids), lambda: _remove_videos(ids), key=ids))

            if path == "/api/playlists/remove":
                pid = _clean(body.get("id")) or ""
                found = storage.get_playlist(pid)
                if found is None:
                    return self._error("Unknown playlist", 404)
                return self._queued(JOB.start("remove", f"Remove playlist: {found['title']}",
                                              lambda: _remove_playlist(pid, found["title"]), key=pid))

            if path == "/api/playlists/archive":
                pid = _clean(body.get("id")) or ""
                found = storage.get_playlist(pid)
                if found is None:
                    return self._error("Unknown playlist", 404)
                if not storage.archive_plan(pid)["ready"]:
                    return self._error("Not every video in this playlist is watched or skipped yet")
                return self._queued(JOB.start("archive", f"Archive playlist: {found['title']}",
                                              lambda: _archive_playlist(pid, found["title"]), key=pid))

            if path == "/api/playlists/library":
                target = body.get("library")
                if not isinstance(target, int) or isinstance(target, bool):
                    return self._error("library must be a number")
                pid = _clean(body.get("id")) or ""
                sample = storage.sample_library_id()
                if sample and (target == sample or (storage.get_playlist(pid) or {}).get("library_id") == sample):
                    return self._error("The sample library keeps only its own made-up videos")
                storage.set_playlist_library(pid, target)
                # Its videos now sort with the new library's categories (ones set by hand or accepted keep theirs)
                moved = [v["video_id"] for v in storage.get_library() if v["library"] == target and any(x["id"] == pid for x in v["sources"])]
                changed = _reclassify(ids=moved)
                return self._json({"ok": True, "playlists": storage.get_playlists(), "changed": changed})

            if path == "/api/taxonomy":
                tax = body.get("taxonomy")
                if not isinstance(tax, dict):
                    return self._error("taxonomy must be an object")
                cleaned = {}
                for name, kws in tax.items():
                    name = _clean(name)
                    if not name or name == FALLBACK_CATEGORY:
                        continue
                    cleaned[name] = sorted({str(k).strip().lower() for k in (kws or []) if str(k).strip()})
                save_taxonomy(cleaned, library=lib)
                return self._json({"ok": True, "taxonomy": cleaned})

            if path == "/api/categories/rename":
                old, new = _clean(body.get("old")), _clean(body.get("new"))
                if not old or not new:
                    return self._error("Both old and new names are required")
                tax = load_taxonomy(library=lib)
                if new in tax and new != old:
                    return self._error(f'Category "{new}" already exists')
                if old in tax:
                    tax = {(new if k == old else k): v for k, v in tax.items()}
                    save_taxonomy(tax, library=lib)
                n = storage.rename_category(old, new, video_ids=_library_videos(lib))
                storage.rename_goal_category(lib, old, new)
                settings = llm.load_settings()
                own = llm.library_settings(settings, lib)
                notes = dict(own["category_notes"])
                if old in notes:
                    notes[new] = notes.pop(old)
                llm.set_library_settings(settings, lib, presets=[new if p == old else p for p in own["presets"]], category_notes=notes)
                for key in ("transcripts", "visuals"):
                    if old in settings.get(key, {}):
                        settings[key][new] = settings[key].pop(old)
                llm.save_settings(settings)
                return self._json({"ok": True, "updated": n})

            if path == "/api/categories/delete":
                name = _clean(body.get("name"))
                tax = load_taxonomy(library=lib)
                tax.pop(name, None)
                save_taxonomy(tax, library=lib)
                n = storage.release_category(name, video_ids=_library_videos(lib))
                storage.drop_goal_category(lib, name)
                settings = llm.load_settings()
                own = llm.library_settings(settings, lib)
                llm.set_library_settings(settings, lib, presets=[p for p in own["presets"] if p != name],
                                         category_notes={k: v for k, v in own["category_notes"].items() if k != name})
                if name not in _all_category_names():   # per-category switches are shared by name across libraries
                    settings.get("transcripts", {}).pop(name, None)
                    settings.get("visuals", {}).pop(name, None)
                llm.save_settings(settings)
                return self._json({"ok": True, "moved": n})

            if path == "/api/categories/separate":
                # Combined categories ("Health, Fitness & Wellness") become one category per topic, without duplicates;
                # their videos get AI suggestions for their best topic. preview: true only lists the topics.
                from ai_classifier import is_combined, separate_topics, run_suggest
                tax = load_taxonomy(library=lib)
                names = body.get("names")
                if not isinstance(names, list) or not names or not all(isinstance(n, str) and n in tax and is_combined(n) for n in names):
                    return self._error("Choose combined categories of this library")
                topics = separate_topics(names, tax)
                if body.get("preview"):
                    return self._json({"topics": topics})
                settings = llm.load_settings()
                own = llm.library_settings(settings, lib)
                presets = [p for p in own.get("presets") or [] if p not in names]
                notes = {k: v for k, v in (own.get("category_notes") or {}).items() if k not in names}
                for t in topics:
                    tax[t["name"]] = sorted(set(tax.get(t["name"], [])) | set(t["keywords"]))
                    if t["name"] not in presets:
                        presets.append(t["name"])
                for name in names:
                    tax.pop(name, None)   # its videos keep the old name until their suggestions are accepted
                save_taxonomy(tax, library=lib)
                # older suggestions for these videos, or into the removed categories, would be skipped or point nowhere
                stale = [v["video_id"] for v in storage.get_library()
                         if v["category"] in names or (v.get("suggestion") or {}).get("category") in names]
                if stale:
                    storage.dismiss_suggestions(stale)
                llm.set_library_settings(settings, lib, presets=presets, category_notes=notes)
                llm.save_settings(settings)
                queued = 0
                if llm.is_configured(llm.for_library(settings, lib), "categorize"):
                    for name in names:
                        scope = f"category:{name}"
                        queued += JOB.start("suggest", f"Suggest categories: {name}",
                                            lambda scope=scope: run_suggest(scope, library=lib, should_stop=JOB.stop_requested),
                                            key=[scope, lib]) is not None
                return self._json({"ok": True, "topics": topics, "queued": queued})

            if path == "/api/reclassify":
                changed = _reclassify(lib)
                return self._json({"ok": True, "changed": changed})

            if path == "/api/ingest":
                playlist_id = _clean(body.get("playlist_id"))
                if playlist_id == "_sample":
                    return self._error("The sample videos are made up: there is nothing to sync")
                stored = None
                if playlist_id:
                    stored = storage.get_playlist(playlist_id)
                    if stored is None:
                        return self._error("Unknown playlist", 404)
                url = _clean(body.get("url")) if not stored else stored.get("original_url")
                if not url:
                    return self._error("Playlist URL or ID is required")
                from extractor import video_id_from_url
                vid = video_id_from_url(url)
                if vid:   # a link to one video: added on its own, read without the sign-in
                    return self._queued(JOB.start("sync", f"Add video {vid}", lambda: _add_video(vid, lib or 1), key=vid))
                access = body.get("access") or (stored.get("access") if stored else None) or "public"
                browser = cookies = None
                if not isinstance(access, str):
                    return self._error("Unsupported access method")
                if access == "browser" or access.startswith("browser:"):
                    browser = (body.get("browser") or "").lower()
                    if access.startswith("browser:") and "access" not in body:
                        browser = access.split(":", 1)[1]
                    if browser not in ALLOWED_BROWSERS:
                        return self._error("Unsupported browser")
                elif access == "cookies":
                    cookies = _clean(body.get("cookies_file") or (stored or {}).get("cookies_file"))
                    if not cookies or not os.path.isfile(cookies):
                        return self._error("cookies.txt file not found: choose access again")
                return self._queued(JOB.start("sync", f"Sync {url}", lambda: _sync(url, browser, cookies, lib or 1)))

            if path.startswith("/api/ai/") or path == "/api/presets":
                return self._ai(path, body, lib)

            if path == "/api/files/backup":
                return self._queued(JOB.start("backup", "Back up library", files.backup, lane="local"))
            if path == "/api/files/restore":
                name = body.get("name")
                if not isinstance(name, str):
                    return self._error("name is required")
                with JOB.lock:   # nothing can start while the library is swapped
                    if any(l.state["running"] or l.pending for l in JOB.lanes.values()):
                        return self._error("Wait for the running tasks to finish, or stop them, then restore.", 409)
                    try:
                        safety = files.restore(name)
                    except FileNotFoundError:
                        return self._error("Backup not found", 404)
                    except (ValueError, sqlite3.Error) as e:
                        return self._error(f"Restore failed: {e}", 500)
                return self._json({"ok": True, "safety": safety})
            if path == "/api/files/clear":
                key = body.get("key")
                if not isinstance(key, str):
                    return self._error("key is required")
                try:
                    removed = files.clear(key)
                except ValueError as e:
                    return self._error(str(e))
                return self._json({"ok": True, "removed": removed})
            if path == "/api/files/prune-vectors":
                return self._queued(JOB.start("prune", "Drop vectors of other embedding models", _prune_vectors, lane="local"))
            if path == "/api/files/open-folder":
                if not llm.load_settings().get("developer"):
                    return self._error("Not found", 404)
                if not self._can_open_folder():
                    return self._error("The data folder can only be opened from a browser on this computer, outside Docker.", 403)
                opener = {"darwin": "open", "win32": "explorer"}.get(sys.platform, "xdg-open")
                if not shutil.which(opener):
                    return self._error(f"No file manager found ({opener} is missing).", 400)
                subprocess.Popen([opener, files.DATA_DIR], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
                return self._json({"ok": True})
            if path == "/api/files/delete":
                area, name = body.get("area"), body.get("name")
                try:
                    files.delete(area, name)
                except ValueError as e:
                    return self._error(str(e))
                except FileNotFoundError:
                    return self._error("File not found", 404)
                return self._json({"ok": True})

            if path == "/api/export/markdown":
                ids = body.get("ids")
                if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
                    return self._error("ids must be a non-empty list of video IDs")
                wanted = set(ids)
                videos = [v for v in storage.get_library() if v["video_id"] in wanted]
                data = markdown_zip(videos, {v["video_id"]: storage.get_details(v["video_id"]) for v in videos},
                                    {v["video_id"]: summary for v in videos
                                     if (summary := storage.get_summary(v["video_id"])) is not None})
                stamp = datetime.now().strftime("%Y%m%d")
                files.save_export(f"yourtube_notes_{stamp}.zip", data)
                return self._send(200, data, "application/zip",
                                  extra_headers={"Content-Disposition": f'attachment; filename="yourtube_notes_{stamp}.zip"'})

            if path == "/api/job/cancel":
                task_id = body.get("id")
                if task_id is not None and (not isinstance(task_id, int) or isinstance(task_id, bool)):
                    return self._error("id must be a number")
                ok = JOB.request_stop(task_id)
                return self._json({"ok": ok, "stopping": ok})

            if path == "/api/job/run-now":
                task_id = body.get("id")
                if not isinstance(task_id, int) or isinstance(task_id, bool):
                    return self._error("id must be a number")
                if not JOB.run_now(task_id):
                    return self._error("No task with that id is waiting for a start time", 404)
                return self._json({"ok": True})

            if path in ("/api/job/retry", "/api/job/dismiss"):
                task_id = body.get("id")
                if not isinstance(task_id, int) or isinstance(task_id, bool):
                    return self._error("id must be a number")
                if path == "/api/job/retry":
                    started = JOB.retry(task_id)
                    return self._error("That task can no longer be retried", 404) if started is None else self._queued(started)
                return self._json({"ok": JOB.dismiss(task_id)})

            if path == "/api/details/fetch":
                from enrich import run_enrich
                ids = body.get("ids")
                if ids is not None and (not isinstance(ids, list) or not all(isinstance(i, str) for i in ids)):
                    return self._error("ids must be a list of video IDs")
                return self._queued(JOB.start("details", _label("Fetch details", ids),
                                              lambda: run_enrich(video_ids=ids, should_stop=JOB.stop_requested), key=ids))

            if path == "/api/local/pull":
                import local_setup
                model = _clean(body.get("model"))
                if not isinstance(model, str) or not re.fullmatch(r"[\w.\-/]+(:[\w.\-]+)?", model):
                    return self._error("Not a valid model name")
                return self._queued(JOB.start("pull", f"Download {model}", lambda: _pull_then_index(model)))

            if path == "/api/local/use":
                import local_setup
                model = _clean(body.get("model"))
                tasks = [t for t in body.get("tasks") or [] if t in llm.TASKS]
                if not isinstance(model, str) or not model:
                    return self._error("Model is required")
                local_setup.use_model(model, tasks)
                return self._json({"ok": True, "ai": llm.public_settings(llm.load_settings())})

            if path in ("/api/asr/plan", "/api/asr/estimate"):
                import local_asr
                ids = body.get("ids")
                if ids is not None and (not isinstance(ids, list) or not all(isinstance(i, str) for i in ids)):
                    return self._error("ids must be a list of video IDs")
                estimate = local_asr.estimate(ids)
                return self._json(estimate)

            if path == "/api/asr":
                import local_asr
                ids = body.get("ids")
                if ids is not None and (not isinstance(ids, list) or not all(isinstance(i, str) for i in ids)):
                    return self._error("ids must be a list of video IDs")
                settings = llm.load_settings()
                engine = llm.media_provider(settings, "transcribe")
                if engine == "local":
                    if not local_asr.available():
                        return self._error("Local transcription needs faster-whisper and ffmpeg: run bash setup/setup.sh --local-ai")
                else:
                    if shutil.which("ffmpeg") is None:
                        return self._error("Transcription needs ffmpeg: run bash setup/setup.sh")
                label = _label("Transcribe locally" if engine == "local" else f"Transcribe with {llm.PROVIDERS[engine]['label']}", ids)
                return self._queued(JOB.start("asr", label,
                                              lambda: local_asr.run_asr_isolated(ids, should_stop=JOB.stop_requested), key=ids))

            if path == "/api/ask":
                import asker
                question = body.get("question")
                if not isinstance(question, str) or not question.strip():
                    return self._error("Type a question")
                f = body.get("filters") or {}
                lists = lambda k: [x for x in f.get(k) or [] if isinstance(x, str)][:200] if isinstance(f.get(k), list) else []
                filters = {"categories": lists("categories"), "playlists": lists("playlists"), "video_ids": lists("video_ids"),
                           "include_done": f.get("include_done", True) is not False}
                follow = body.get("follow_up_of")
                if follow is not None and (not isinstance(follow, int) or isinstance(follow, bool)):
                    return self._error("follow_up_of must be a number")
                if JOB.busy("asr", "local"):   # Ollama would reload into the GPU whisper is using
                    return self._error("Transcribing on the GPU right now. Ask again when it finishes.", 409)
                settings = llm.load_settings()
                if not llm.is_configured(settings, "ask"):
                    return self._error("Choose an AI for questions and answers in Settings → AI first")
                if not JOB.busy("embed", lane_for("embed", settings)):   # a running index update covers them already
                    import embedder
                    try:
                        embedder.catch_up(settings)
                    except Exception:   # an answer from the slightly older index beats no answer
                        applog.get("ask").exception("Could not update the meaning index before Ask")
                return self._json(asker.ask(question.strip()[:1000], filters=filters, follow_up_of=follow))

            if path == "/api/ask/delete":
                ask_id = body.get("id")
                if not isinstance(ask_id, int) or isinstance(ask_id, bool):
                    return self._error("id must be a number")
                return self._json({"ok": True, "deleted": storage.delete_ask(ask_id)})

            if path == "/api/embed":
                import embedder
                rebuild = body.get("rebuild") is True

                def run():
                    if rebuild:
                        model = embedder.model_name(llm.load_settings())
                        print(f"Rebuilding the meaning index: cleared {storage.clear_embeddings(model)} vectors of {model}.")
                    return embedder.run_embed(should_stop=JOB.stop_requested)
                return self._queued(JOB.start("embed", "Rebuild meaning index" if rebuild else "Update meaning index", run))

            if path == "/api/embed/switch":
                provider = body.get("provider")
                if provider not in llm.MEDIA_TASKS["embed"]["providers"]:
                    return self._error("Unknown embedding provider")
                settings = llm.load_settings()
                settings.setdefault("tasks", {})["embed"] = provider
                llm.save_settings(settings)

                def rebuild():
                    import embedder
                    model = embedder.model_name(llm.load_settings())
                    print(f"Rebuilding the meaning index for {model}.")
                    return embedder.run_embed(should_stop=JOB.stop_requested)

                started = JOB.start("embed", f"Rebuild meaning index with {provider}", rebuild)
                return self._json({"ok": True, "job": started, "ai": llm.public_settings(settings)})

            if path == "/api/visuals":
                import local_visual
                ids = body.get("ids")
                if ids is not None and (not isinstance(ids, list) or not all(isinstance(i, str) for i in ids)):
                    return self._error("ids must be a list of video IDs")
                return self._queued(JOB.start("visual", _label("Read slides", ids),
                                              lambda: local_visual.run_visual(ids, should_stop=JOB.stop_requested), key=ids))

            if path == "/api/videos/visuals":
                ids = body.get("ids")
                if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
                    return self._error("ids must be a list of video IDs")
                value = body.get("value")
                if value not in (True, False, None):
                    return self._error("value must be true, false or null")
                return self._json({"ok": True, "updated": storage.set_has_visuals(ids, value)})

            if path == "/api/visuals/settings":
                settings = llm.load_settings()
                name = _clean(body.get("category"))
                if not name:
                    return self._error("Category name is required")
                settings.setdefault("visuals", {})[name] = bool(body.get("on"))
                llm.save_settings(settings)
                return self._json({"ok": True, "visual_categories": _visual_categories(settings)})

            if path == "/api/transcript/source":
                storage.set_transcript_source(_clean(body.get("id")) or "", _clean(body.get("source")) or "")
                return self._json({"ok": True})

            if path in ("/api/rate", "/api/rate/estimate"):
                import rater
                ids = body.get("ids")
                if ids is not None and (not isinstance(ids, list) or not all(isinstance(i, str) for i in ids)):
                    return self._error("ids must be a list of video IDs")
                if path == "/api/rate/estimate":
                    return self._json(rater.estimate(ids))
                if not llm.is_configured(llm.load_settings(), "rate"):
                    return self._error("Choose an AI for ratings in Settings → AI first")
                if ids is None and llm.night_settings(llm.load_settings())["on"]:   # name them, so long ones can wait
                    ids = [v["video_id"] for v in storage.videos_for_rating()]
                return self._queued_split("rate", "Rate", ids, _rate_task(_utc_now()))

            if path == "/api/knowledge/build":
                import knowledge
                category = _clean(body.get("category"))
                if not isinstance(category, str) or not category:
                    return self._error("category is required")
                target, channel = lib or 1, (_clean(body.get("channel")) if isinstance(body.get("channel"), str) else None) or None
                if not llm.is_configured(llm.load_settings(), "summarize"):
                    return self._error("Choose an AI for summaries in Settings → AI first")
                return self._queued(JOB.start("knowledge", f"Knowledge page: {category}",
                                              lambda: knowledge.run_build(target, category, channel),
                                              key=[target, category, channel]))

            if path == "/api/knowledge/build-all":
                import knowledge
                target, channel = lib or 1, (_clean(body.get("channel")) if isinstance(body.get("channel"), str) else None) or None
                if not llm.is_configured(llm.load_settings(), "summarize"):
                    return self._error("Choose an AI for summaries in Settings → AI first")
                channel_title = next((c["title"] for c in storage.get_channels() if c["id"] == channel), channel)
                label = "Knowledge pages: build all" + (f" for {channel_title}" if channel else "")
                return self._queued(JOB.start("knowledge", label,
                                              lambda: knowledge.run_build_all(target, channel),
                                              key=[target, "all", channel]))

            if path in ("/api/summarize", "/api/summarize/estimate"):
                import summarizer
                ids = body.get("ids")
                if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
                    return self._error("ids must be a non-empty list of video IDs")
                if len(ids) > 50:
                    return self._error("Summarise at most 50 videos at a time")
                if path == "/api/summarize/estimate":
                    return self._json(summarizer.estimate(ids))
                if not llm.is_configured(llm.load_settings(), "summarize"):
                    return self._error("Choose an AI for summaries in Settings → AI first")
                return self._queued_split("summarize", "Summarise", ids, _summarize_task(_utc_now()))

            if path in ("/api/accuracy", "/api/accuracy/estimate"):
                import accuracy
                ids, n = body.get("ids"), body.get("random")
                if ids is None and isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 10:
                    ids = accuracy.random_ids(n)
                    if not ids:
                        return self._error("No short videos with a summary or rating to check yet")
                if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids) or len(ids) > 10:
                    return self._error("ids must be a list of 1 to 10 video IDs, or random a number from 1 to 10")
                if path == "/api/accuracy/estimate":
                    return self._json({**accuracy.estimate(ids), "ids": ids})
                settings = llm.load_settings()
                if settings.get("local_only"):
                    return self._error("The accuracy check sends videos to Gemini, and only local AI is allowed (Settings → General)")
                if not accuracy.gemini_key(settings):
                    return self._error("The accuracy check needs a Gemini key: add one in Settings → Cloud AI")
                label = "Accuracy check" + (f": {len(ids)} videos" if len(ids) > 1 else "")
                return self._queued(JOB.start("accuracy", label, lambda: accuracy.run_check(ids, should_stop=JOB.stop_requested),
                                              key=sorted(ids)))

            if path == "/api/path":
                title = body.get("title")
                if not isinstance(title, str) or not 1 <= len(title.strip()) <= 120:
                    return self._error("title must be a non-empty string of at most 120 characters")
                title = title.strip()
                ids = body.get("ids")
                if (not isinstance(ids, list) or not 2 <= len(ids) <= 50
                        or not all(isinstance(i, str) for i in ids) or len(set(ids)) != len(ids)):
                    return self._error("Pick 2 to 50 videos")
                known = {v["video_id"] for v in storage.get_library()}
                if any(i not in known for i in ids):
                    return self._error("Unknown video id")
                libs = storage.video_libraries()
                path_lib = libs.get(ids[0], 1) if lib is None else lib   # library 0: the first video's library
                if any(libs.get(i, 1) != path_lib for i in ids):
                    return self._error("Pick videos from one library")
                per_week = body.get("per_week", 2)
                if type(per_week) is not int or not 1 <= per_week <= 7:
                    return self._error("per_week must be 1 to 7")
                daily = body.get("daily_minutes")
                if daily is not None and (type(daily) is not int or not 15 <= daily <= 240):
                    return self._error("daily_minutes must be 15 to 240, or null")
                need = []
                for vid in ids:
                    course = storage.get_course(vid)
                    if course is None or any(p.get("pending") for p in course["parts"]):
                        need.append(vid)
                if need and not llm.is_configured(llm.load_settings(), "summarize"):
                    return self._error("Choose an AI for summaries in Settings → AI first")
                path_id = storage.create_path(title, ids, per_week, daily, path_lib)
                if not need:
                    return self._json({"ok": True, "path_id": path_id})
                return self._queued_split("course", "Course", need, _course_task(per_week), path_id=path_id)

            if path == "/api/path/update":
                pid = body.get("id")
                if type(pid) is not int:
                    return self._error("Unknown learning path", 404)
                fields = {}
                if "title" in body:
                    title = body["title"]
                    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 120:
                        return self._error("title must be a non-empty string of at most 120 characters")
                    fields["title"] = title.strip()
                if "per_week" in body:
                    pace = body["per_week"]
                    if type(pace) is not int or not 1 <= pace <= 7:
                        return self._error("per_week must be 1 to 7")
                    fields["per_week"] = pace
                if "daily_minutes" in body:
                    daily = body["daily_minutes"]
                    if daily is not None and (type(daily) is not int or not 15 <= daily <= 240):
                        return self._error("daily_minutes must be 15 to 240, or null")
                    fields["daily_minutes"] = daily
                if "video_ids" in body:
                    vids = body["video_ids"]
                    existing = storage.get_path(pid)
                    if existing is None:
                        return self._error("Unknown learning path", 404)
                    if (not isinstance(vids, list) or len(vids) != len(existing["video_ids"])
                            or not all(isinstance(x, str) for x in vids) or set(vids) != set(existing["video_ids"])):
                        return self._error("video_ids must reorder the path's existing videos")
                    fields["video_ids"] = vids
                if not storage.update_path(pid, **fields):
                    return self._error("Unknown learning path", 404)
                return self._json({"ok": True, "path": storage.get_path(pid)})

            if path == "/api/path/delete":
                pid = body.get("id")
                if type(pid) is not int or not storage.delete_path(pid):
                    return self._error("Unknown learning path", 404)
                return self._json({"ok": True})

            if path == "/api/remote":
                if not self._local():
                    return self._error("Change phone access on the computer running YourTube", 403)
                host = body.get("host")
                host = host.strip().lower().rstrip(".") if isinstance(host, str) else None
                if host is None or (host and (len(host) > 253 or not REMOTE_HOST_RE.match(host))):
                    return self._error("Give this computer's Tailscale name, like my-pc.tail1234.ts.net (or empty to turn it off)")
                settings = llm.load_settings()
                settings["remote_host"] = host
                llm.save_settings(settings)
                return self._json({"ok": True, **self._remote_state()})

            if path == "/api/history/check":
                access = body.get("access") or "auto"
                browser = cookies = None
                if not isinstance(access, str):
                    return self._error("Unsupported access method")
                if access == "cookies":
                    cookies = _clean(body.get("cookies_file"))
                    if not cookies or not os.path.isfile(cookies):
                        return self._error("cookies.txt file not found: choose access again")
                elif access in ALLOWED_BROWSERS:
                    browser = access
                else:
                    return self._error("Reading your YouTube history needs a sign-in: choose a browser login or a cookies.txt file")
                return self._queued(JOB.start("history", "Check YouTube history", lambda: _check_history(browser, cookies)))
            if path == "/api/history/dismiss":
                ids = body.get("ids")
                if not isinstance(ids, list) or not ids or len(ids) > 500 or not all(isinstance(i, str) for i in ids):
                    return self._error("ids must be a list of up to 500 video ids")
                return self._json({"ok": True, "dismissed": storage.dismiss_history(ids)})

            if path == "/api/review/answer":
                vid, key, knew = body.get("video_id"), body.get("key"), body.get("knew")
                if not isinstance(vid, str) or not isinstance(key, str) or not isinstance(knew, bool):
                    return self._error("Give video_id, key and knew (true or false)")
                try:
                    card = storage.review_answer(vid, key, knew)
                except ValueError as e:
                    return self._error(str(e), 404)
                return self._json({"ok": True, **card, "review": storage.review_today(lib or None)})

            if path == "/api/goal":
                fields, error = _goal_fields(body, lib)
                if error:
                    return self._error(error)
                goal_id = storage.create_goal(fields["title"], fields.get("due"), fields.get("categories", []),
                                              fields.get("video_ids", []), fields["library_id"])
                return self._json({"ok": True, "goal": storage.get_goal(goal_id)})

            if path in ("/api/goal/update", "/api/goal/delete"):
                gid = body.get("id")
                existing = storage.get_goal(gid) if type(gid) is int else None
                if existing is None:
                    return self._error("Unknown goal", 404)
                if path == "/api/goal/delete":
                    storage.delete_goal(gid)
                    return self._json({"ok": True})
                fields, error = _goal_fields(body, existing["library_id"], existing)
                if error:
                    return self._error(error)
                fields.pop("library_id")
                storage.update_goal(gid, **fields)
                return self._json({"ok": True, "goal": storage.get_goal(gid)})

            if path == "/api/course":
                vid, per_week = body.get("id"), body.get("per_week")
                if not isinstance(vid, str) or not vid:
                    return self._error("id is required")
                if per_week is not None and (type(per_week) is not int or not 1 <= per_week <= 7):
                    return self._error("per_week must be 1 to 7, or null to end the course")
                daily = body.get("daily_minutes")
                if "daily_minutes" in body and daily is not None and (type(daily) is not int or not 15 <= daily <= 240):
                    return self._error("daily_minutes must be 15 to 240, or null")
                course = storage.get_course(vid)
                if body.get("remake"):
                    if not course:
                        return self._error("No course for this video", 404)
                    if per_week is None:
                        return self._error("per_week must be 1 to 7 to remake a course")
                    if not llm.is_configured(llm.load_settings(), "summarize"):
                        return self._error("Choose an AI for summaries in Settings → AI first")
                    if any(JOB.busy("course", lane) for lane in LANES):
                        return self._error("A course is being written; try again when it finishes", 409)
                    storage.course_for_remake(vid)
                    course = storage.get_course(vid)
                if course:
                    pending = any(p.get("pending") for p in course["parts"])
                    if per_week is not None and pending:
                        if not llm.is_configured(llm.load_settings(), "summarize"):
                            return self._error("Choose an AI for summaries in Settings → AI first")
                        storage.set_course_pace(vid, per_week)
                        if "daily_minutes" in body:
                            storage.set_course_daily(vid, daily)
                    else:
                        storage.set_course_pace(vid, per_week)
                        if "daily_minutes" in body:
                            storage.set_course_daily(vid, daily)
                        return self._json({"ok": True, "course": storage.get_course(vid)})
                if per_week is None:
                    return self._error("per_week must be 1 to 7 for a new course")
                if not llm.is_configured(llm.load_settings(), "summarize"):
                    return self._error("Choose an AI for summaries in Settings → AI first")
                return self._queued_split("course", "Course", [vid], _course_task(per_week, daily))

            if path == "/api/course/progress":
                vid, key = body.get("id"), body.get("key")
                if not isinstance(key, str) or not re.fullmatch(r"p\d+|a\d+\.\d+|q\d+\.\d+", key):
                    return self._error("key must be p<part>, a<part>.<action>, or q<part>.<question>")
                progress = storage.set_course_progress(vid if isinstance(vid, str) else "", key, bool(body.get("done")))
                return self._json({"ok": True, "progress": progress}) if progress is not None else self._error("No course for this video", 404)

            if path == "/api/course/notes":
                vid, part, text = body.get("id"), body.get("part"), body.get("text")
                if not isinstance(vid, str) or type(part) is not int or not isinstance(text, str):
                    return self._error("id, part (a number) and text are required")
                if len(text) > storage.COURSE_NOTE_MAX:
                    return self._error(f"A note can be at most {storage.COURSE_NOTE_MAX} characters")
                notes = storage.set_course_note(vid, part, text)
                return self._json({"ok": True, "notes": notes}) if notes is not None else self._error("No course or part", 404)

            if path == "/api/details/settings":
                settings = llm.load_settings()
                if "after_sync" in body:
                    settings["details_after_sync"] = bool(body["after_sync"])
                if "use_descriptions" in body:
                    settings["use_descriptions"] = bool(body["use_descriptions"])
                name = _clean(body.get("category"))
                if name:
                    settings.setdefault("transcripts", {})[name] = bool(body.get("on"))
                llm.save_settings(settings)
                return self._json({"ok": True, "transcripts": _transcript_categories(settings),
                                   "details_after_sync": bool(settings.get("details_after_sync")),
                                   "use_descriptions": settings.get("use_descriptions", True) is not False})

            if path == "/api/interests/draft":
                settings = llm.load_settings()
                if not llm.is_configured(settings, "interests"):
                    return self._error("Choose an AI for About you in Settings → AI by task")
                text = body.get("text")
                current = body.get("current") or ""
                lib = _library(body.get("library")) or 1
                lib_settings = llm.for_library(settings, lib)
                context = {
                    "library": _library_name(lib),
                    "categories": list(load_taxonomy(library=lib)),
                    "language": lib_settings.get("language") or settings.get("language", "English"),
                }
                try:
                    complete = llm.make_completer(settings, "interests")
                    draft = interests_ai.draft_interests(text, current, context, complete)
                    return self._json({"interests": draft})
                except ValueError as e:
                    return self._error(str(e))
                except (llm.LLMError, OSError) as e:
                    return self._error(str(e) or "Could not draft interests with AI", 502)
                except Exception as e:
                    applog.get("http").exception("AI draft interests failed unexpectedly")
                    return self._error(str(e) or "Could not draft interests with AI", 502)
        except ValueError as e:
            return self._error(str(e))
        except llm.LLMError as e:
            return self._error(str(e), 502)
        return self._error("Not found", 404)

    # --- AI ------------------------------------------------------------------------
    def _ai(self, path, body, lib=1):
        from ai_classifier import run_discover, run_suggest

        if path == "/api/ai/settings":
            settings = llm.load_settings()
            # Default provider ("none" turns AI off)
            if "provider" in body:
                if body["provider"] != "none" and body["provider"] not in llm.PROVIDERS:
                    return self._error("Unknown provider")
                settings["provider"] = body["provider"]
            # One provider's own configuration
            edit, cfg = body.get("edit"), body.get("config")
            if edit is not None:
                if edit not in llm.PROVIDERS or not isinstance(cfg, dict):
                    return self._error("Unknown provider")
                target = settings["providers"][edit]
                for k in ("model", "base_url"):
                    if isinstance(cfg.get(k), str):
                        target[k] = cfg[k].strip()
                if edit == "ollama":
                    target["base_url"] = llm.ollama_base(target.get("base_url"))
                    if "num_ctx" in cfg:
                        try:
                            target["num_ctx"] = max(2048, min(131072, int(cfg["num_ctx"])))
                        except (TypeError, ValueError):
                            return self._error("Context size must be a number")
                key = cfg.get("api_key")
                if key == "__clear__":
                    target["api_key"] = ""
                elif isinstance(key, str) and key.strip():
                    target["api_key"] = key.strip()
            # Which provider does which job (None = the default)
            if isinstance(body.get("tasks"), dict):
                for task, provider in body["tasks"].items():
                    if task in llm.MEDIA_TASKS:
                        if provider is not None and provider not in llm.MEDIA_TASKS[task]["providers"]:
                            return self._error("Unknown provider")
                        settings.setdefault("tasks", {})[task] = provider
                    elif task in llm.TASKS:
                        if provider is not None and provider not in llm.PROVIDERS:
                            return self._error("Unknown provider")
                        settings.setdefault("tasks", {})[task] = provider
            # Helper AI configuration
            if "helpers" in body:
                if not isinstance(body["helpers"], dict):
                    return self._error("Helpers must be an object")
                for task, provider in body["helpers"].items():
                    if task not in llm.HELPER_TASKS:
                        return self._error("Unknown task")
                    if provider is not None and provider != "none":
                        allowed = llm.MEDIA_TASKS[task]["providers"] if task in llm.MEDIA_TASKS else llm.PROVIDERS
                        if provider not in allowed:
                            return self._error("Unknown provider")
                    settings.setdefault("helpers", {})[task] = None if provider in (None, "none") else provider
            if "auto_after_sync" in body:
                settings["auto_after_sync"] = bool(body["auto_after_sync"])
            if "show_descriptions" in body:
                settings["show_descriptions"] = bool(body["show_descriptions"])
            if "local_only" in body:
                settings["local_only"] = bool(body["local_only"])
            if "developer" in body:
                settings["developer"] = bool(body["developer"])
            if "auto_index" in body:
                settings["auto_index"] = bool(body["auto_index"])
            if "night" in body:
                night = body["night"] if isinstance(body["night"], dict) else {}
                minutes, start = night.get("minutes"), night.get("start")
                end = night.get("end", llm.night_settings(settings)["end"])   # older pages send no end: keep the saved one
                hh_mm = lambda x: isinstance(x, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", x)
                if (not isinstance(minutes, int) or isinstance(minutes, bool) or not 10 <= minutes <= 1440
                        or not hh_mm(start) or not hh_mm(end)):
                    return self._error("night needs on, minutes (10 to 1440), start and end (HH:MM)")
                if start == end:
                    return self._error("The night window needs different start and end times")
                settings["night"] = {"on": bool(night.get("on")), "minutes": minutes, "start": start, "end": end}
            if "daily_cap" in body:
                cap = body["daily_cap"]
                if cap is not None and (not isinstance(cap, (int, float)) or isinstance(cap, bool) or not 0 <= cap <= 1000):
                    return self._error("daily_cap must be empty or a number from 0 to 1000")
                settings["daily_cap"] = None if cap in (None, 0) else cap
            if body.get("asr_model") in ("auto", "large-v3-turbo", "small", "medium", "distil-large-v3"):
                settings["asr_model"] = body["asr_model"]
            if isinstance(body.get("vision_model"), str) and re.fullmatch(r"[\w.\-/:]*", body["vision_model"]):
                settings["vision_model"] = body["vision_model"]
            if isinstance(body.get("embed_model"), str) and re.fullmatch(r"[\w.\-/]+(:[\w.\-]+)?", body["embed_model"]):
                settings["embed_model"] = body["embed_model"]
            if isinstance(body.get("rating_formula"), dict):
                import rater
                custom = body["rating_formula"]
                settings["rating_formula"] = {k: v for k, v in rater.formula_of({"rating_formula": custom}).items()
                                              if k in custom} if custom else {}
            if body.get("visual_height") in (480, 720):
                settings["visual_height"] = body["visual_height"]
            if "interests" in body:
                interests = body["interests"]
                if not isinstance(interests, str):
                    return self._error("Interests must be text")
                if len(interests) > 2000:
                    return self._error("Interests must be 2,000 characters or fewer")
                llm.set_library_settings(settings, lib or 1, interests=interests.strip())
            if "language" in body:
                lang = body["language"]
                # an older free-text language may be re-sent unchanged
                if not isinstance(lang, str) or (lang not in llm.LANGUAGES and lang != settings["language"]):
                    return self._error("Choose a supported language")
                settings["language"] = lang
            llm.save_settings(settings)
            return self._json({"ok": True, "ai": llm.public_settings(settings, lib or 1)})

        if path == "/api/ai/test":
            settings = llm.load_settings()
            provider = body.get("provider") or settings["provider"]
            if provider not in llm.PROVIDERS:
                return self._error("Unknown provider")
            reply = llm.make_completer({**settings, "provider": provider, "tasks": {}})(
                "Reply with JSON only.", 'Reply with {"ok": true} and nothing else.')
            llm.parse_json(reply)
            return self._json({"ok": True})

        if path == "/api/ai/models":
            return self._json({"models": llm.list_models(body.get("provider", ""), llm.load_settings())})

        if path == "/api/presets":
            name = _clean(body.get("name"))
            if not name:
                return self._error("Category name is required")
            settings = llm.load_settings()
            presets = [p for p in llm.library_settings(settings, lib)["presets"] if p != name]
            if body.get("preset"):
                presets.append(name)
            llm.set_library_settings(settings, lib, presets=presets)
            llm.save_settings(settings)
            return self._json({"ok": True, "presets": presets})

        if path in ("/api/ai/discover", "/api/ai/suggest"):
            if not llm.is_configured(llm.load_settings(), "categorize"):
                return self._error("Set up an AI provider in Settings → AI first")
            if path == "/api/ai/discover":
                if load_taxonomy(library=lib):
                    return self._error("This library already has categories. Sort unsorted videos instead.")
                started = JOB.start("discover", f"Propose categories: {_library_name(lib)}", lambda: run_discover(library=lib, should_stop=JOB.stop_requested), key=lib)
            else:
                scope = body.get("scope") or "unsorted"
                if scope not in ("unsorted", "unlocked"):
                    return self._error("Invalid scope")
                started = JOB.start("suggest", "Suggest categories" + (f": {_library_name(lib)}" if lib else ""),
                                    lambda: run_suggest(scope, library=lib, should_stop=JOB.stop_requested), key=[scope, lib])
            return self._queued(started)

        if path == "/api/ai/proposal/apply":
            cats = body.get("categories")
            if not isinstance(cats, list):
                return self._error("categories must be a list")
            remove = {_clean(n) for n in body.get("remove") or []}
            old = load_taxonomy(library=lib)
            settings = llm.load_settings()
            own = llm.library_settings(settings, lib)
            tax, notes = {}, dict(own["category_notes"])
            for c in cats:
                name = _clean((c or {}).get("name"))
                if not name or name == FALLBACK_CATEGORY or name in tax:
                    continue
                tax[name] = sorted({str(k).strip().lower() for k in c.get("keywords") or [] if str(k).strip()})
                if c.get("description"):
                    notes[name] = str(c["description"]).strip()
            for name, kws in old.items():
                if name not in tax and name not in remove:
                    tax[name] = kws
            save_taxonomy(tax, library=lib)
            ids = _library_videos(lib)
            moved = sum(storage.release_category(n, video_ids=ids) for n in remove if n not in tax)
            llm.set_library_settings(settings, lib, category_notes={k: v for k, v in notes.items() if k in tax},
                                     presets=[p for p in own["presets"] if p in tax], proposal=None)
            llm.save_settings(settings)
            changed = _reclassify(lib)
            return self._json({"ok": True, "categories": len(tax), "moved": moved, "changed": changed})

        if path == "/api/ai/proposal/dismiss":
            settings = llm.load_settings()
            llm.set_library_settings(settings, lib, proposal=None)
            llm.save_settings(settings)
            return self._json({"ok": True})

        if path == "/api/ai/suggestions/accept":
            n = storage.accept_suggestions(body.get("ids"), body.get("min_confidence"))
            return self._json({"ok": True, "accepted": n})

        if path == "/api/ai/suggestions/dismiss":
            n = storage.dismiss_suggestions(body.get("ids"))
            return self._json({"ok": True, "dismissed": n})

        return self._error("Not found", 404)

def _attachment(name):
    """Content-Disposition for a possibly non-ASCII file name (RFC 6266 / 5987)."""
    from urllib.parse import quote
    ascii_name = name.encode("ascii", "replace").decode().replace("?", "_").replace('"', "'")
    return f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(name)}'

def _clean(value):
    return value.strip() if isinstance(value, str) else value

def _classifier(library=None):
    taxonomy = load_taxonomy(library=library)
    return lambda title, channel: classify_video(title, channel, taxonomy)


def _ytdlp_version():
    try:
        from importlib.metadata import version
        return version("yt-dlp")
    except Exception:
        return "unavailable"

def _probe_job(port, timeout=2.0):
    import urllib.request
    import urllib.error
    url = f"http://127.0.0.1:{port}/api/job"
    req = urllib.request.Request(url, headers={"User-Agent": "YourTube"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.getcode() in (200, 401)
    except urllib.error.HTTPError as err:
        return err.code in (200, 401)
    except Exception:
        return False


def clean_media_cache():
    """Deletes files left in media_cache/ by tasks a restart cut off (nothing runs at startup). Folders and links stay."""
    root = os.path.join(os.environ.get("YTKB_DATA_DIR") or ROOT_DIR, "media_cache")
    freed = 0
    for folder in (root, *(os.path.join(root, d) for d in ("asr", "visual", "voice"))):
        if os.path.islink(root) or os.path.islink(folder) or not os.path.isdir(folder):
            continue
        for entry in os.scandir(folder):
            if entry.is_file(follow_symlinks=False):
                freed += entry.stat(follow_symlinks=False).st_size
                os.remove(entry.path)
    if freed:
        applog.get("dashboard").info("Removed %.1f MB of leftover media", freed / 1e6)


def main(argv=None):
    parser = argparse.ArgumentParser(description="YourTube local dashboard")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1", help="Address to listen on (only Docker needs 0.0.0.0)")
    parser.add_argument("--no-open", action="store_true", help="Do not open the dashboard in a browser")
    parser.add_argument("--print-url", action="store_true", help="Print the dashboard link (with its access token) and exit")
    args = parser.parse_args(argv)

    applog.setup()
    global TOKEN
    TOKEN = load_token()
    applog.set_secret(TOKEN)
    for config in llm.load_settings().get("providers", {}).values():
        if isinstance(config, dict):
            applog.set_secret(config.get("api_key"))
    for name in {p["env"] for p in llm.PROVIDERS.values() if p.get("env")}:
        applog.set_secret(os.environ.get(name))
    url = f"http://127.0.0.1:{args.port}/?t={TOKEN}"
    if args.print_url:
        print(url)
        return

    import errno
    try:
        if args.host not in ("127.0.0.1", "localhost", "::1"):
            warning = f"Warning: listening on {args.host}; keep the port published to 127.0.0.1 only."
            print(warning)
            applog.get("dashboard").warning(warning)
        server = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as err:
        if err.errno == errno.EADDRINUSE:
            msg = (f"YourTube is already running on port {args.port} (or another program uses it). "
                   f"Open it with: .venv/bin/python dashboard.py --print-url")
            print(msg)
            applog.get("dashboard").warning(msg)
            sys.exit(0 if _probe_job(args.port) else 1)
        raise

    clean_media_cache()
    storage.init_db()
    try:
        restored = restore_queued_tasks()
        if restored:
            print(f"{restored} task{'' if restored == 1 else 's'} waiting for the night queued again.")
    except Exception:   # a bad row must not stop the dashboard from starting
        applog.get("dashboard").exception("Could not restore the night queue")
    _schedule_channel_check(minutes=CHANNEL_FIRST_CHECK_MINUTES)   # followed channels: first check soon after a start
    import platform
    applog.get("dashboard").info("Dashboard started: port=%s, python=%s, yt-dlp=%s, platform=%s, db=%s",
                                  args.port, platform.python_version(), _ytdlp_version(), sys.platform,
                                  storage.DB_PATH)
    if sys.stdout.isatty():
        print(f"YourTube dashboard running. Open: {url}  (Ctrl+C to stop)")
    else:
        print(f"YourTube dashboard running on http://127.0.0.1:{args.port}. Get the link with: .venv/bin/python dashboard.py --print-url")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")

if __name__ == "__main__":
    main()
