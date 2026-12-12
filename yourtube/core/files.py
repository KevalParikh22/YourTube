"""Local data files: usage, backups, clearable caches, and saved exports."""
import os
import re
import shutil
import sqlite3
from contextlib import closing
from datetime import date, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = os.environ.get("YTKB_DATA_DIR") or ROOT
NAME_RE = re.compile(r"^[\w.-]{1,120}$")
FRAMES_DIR = os.path.join(DATA_DIR, "frames")   # same folder as dashboard.FRAMES_DIR; importing dashboard here would load it twice


def _areas():
    import storage
    import applog
    return [
        ("db", "Library database", storage.DB_PATH, False),
        ("frames", "Slide pictures", FRAMES_DIR, True),
        ("media", "Media cache", os.path.join(DATA_DIR, "media_cache"), True),
        ("logs", "Logs", applog.LOG_DIR, True),
        ("backups", "Backups", os.path.join(DATA_DIR, "backups"), False),
        ("exports", "Exports", os.path.join(DATA_DIR, "exports"), False),
    ]


def _walk(path):
    """Return bytes and regular-file count without traversing symlinks."""
    total = count = 0
    try:
        entries = list(os.scandir(path))
    except (FileNotFoundError, NotADirectoryError):
        return total, count
    for entry in entries:
        try:
            if entry.is_symlink():
                continue
            if entry.is_dir(follow_symlinks=False):
                size, files = _walk(entry.path)
                total += size
                count += files
            elif entry.is_file(follow_symlinks=False):
                total += entry.stat(follow_symlinks=False).st_size
                count += 1
        except OSError:
            continue
    return total, count


def usage():
    import storage
    areas = []
    for key, label, path, clearable in _areas():
        paths = [path]
        if key == "db":
            paths += [path + "-wal", path + "-shm"]
        size = count = 0
        for item in paths:
            if os.path.isfile(item) and not os.path.islink(item):
                size += os.path.getsize(item)
                count += 1
            elif os.path.isdir(item) and not os.path.islink(item):
                n, f = _walk(item)
                size += n
                count += f
        areas.append({"key": key, "label": label, "path": path, "bytes": size, "files": count, "clearable": clearable})
    with storage.get_connection() as conn:
        counts = {
            "videos": conn.execute("SELECT COUNT(*) FROM videos").fetchone()[0],
            "transcripts": conn.execute("SELECT COUNT(*) FROM transcript_segments").fetchone()[0],
            "summaries": conn.execute("SELECT COUNT(*) FROM video_summaries").fetchone()[0],
            "slides": conn.execute("SELECT COUNT(*) FROM visual_segments").fetchone()[0],
        }
    return {"data_dir": DATA_DIR, "areas": areas, "counts": counts}


# (key, label, tables); rows are counted on the first table. Tables not listed fall into "library".
GROUPS = [
    ("transcripts", "Transcripts", ("transcript_segments",)),
    ("search", "Search index", ("search_docs", "search_index")),
    ("vectors", "Meaning-search vectors", ("embedding_cache",)),
    ("slides", "Slide text", ("visual_segments",)),
    ("ai", "AI results", ("video_ratings", "video_summaries", "topic_pages", "courses", "course_paths",
                          "ask_history", "ai_usage", "category_suggestions")),
    ("library", "Library and details", ("videos",)),
]


def _group_of(table):
    if table.startswith("search_index_"):  # FTS5 shadow tables
        return "search"
    return next((key for key, _, tables in GROUPS if table in tables), "library")


def _table_sizes(conn):
    """Bytes per table, its indexes included; None when this SQLite has no dbstat."""
    owner = dict(conn.execute("SELECT name, tbl_name FROM sqlite_master"))
    sizes = {}
    try:
        for name, size in conn.execute("SELECT name, SUM(pgsize) FROM dbstat GROUP BY name"):
            table = owner.get(name, name)
            sizes[table] = sizes.get(table, 0) + size
    except sqlite3.OperationalError:
        return None
    return sizes


def db_breakdown(db_path=None):
    """Database size by kind of data, biggest first, plus free pages last. bytes is None when SQLite lacks dbstat."""
    import storage
    with storage.get_connection(db_path or storage.DB_PATH) as conn:
        by_table = _table_sizes(conn)
        sizes = None
        if by_table is not None:
            sizes = {key: 0 for key, _, _ in GROUPS}
            for table, size in by_table.items():
                sizes[_group_of(table)] += size
        existing = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        result = []
        for key, label, tables in GROUPS:
            rows = conn.execute(f'SELECT COUNT(*) FROM "{tables[0]}"').fetchone()[0] if tables[0] in existing else 0
            result.append({"key": key, "label": label, "bytes": sizes[key] if sizes else None, "rows": rows})
        if sizes:
            result.sort(key=lambda g: -g["bytes"])
        free = conn.execute("PRAGMA freelist_count").fetchone()[0] * conn.execute("PRAGMA page_size").fetchone()[0]
        result.append({"key": "free", "label": "Free space", "bytes": free if sizes else None, "rows": 0})
    return result


def tables(db_path=None):
    """Every table with its rows and bytes, biggest first (developer view). Virtual tables have rows None."""
    import storage
    with storage.get_connection(db_path or storage.DB_PATH) as conn:
        sizes = _table_sizes(conn)
        result = []
        for name, sql in conn.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name"):
            virtual = (sql or "").upper().startswith("CREATE VIRTUAL")
            rows = None if virtual else conn.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0]
            result.append({"name": name, "rows": rows, "bytes": None if sizes is None else sizes.get(name, 0)})
    return sorted(result, key=lambda t: -(t["bytes"] or 0))


def vectors_other_models(model, db_path=None):
    """Bytes of stored vectors made by an embedding model other than the one in use."""
    import storage
    with storage.get_connection(db_path or storage.DB_PATH) as conn:
        return conn.execute("SELECT COALESCE(SUM(LENGTH(vector)), 0) FROM embedding_cache WHERE model != ?",
                            (model,)).fetchone()[0]


def playlist_sizes(db_path=None):
    """Estimated heavy data per playlist (same estimate as storage.archive_plan); shared videos count in each."""
    import storage
    with storage.get_connection(db_path or storage.DB_PATH) as conn:
        rows = conn.execute("""
            WITH t AS (SELECT video_id, SUM(LENGTH(text)) * 2 AS b FROM transcript_segments GROUP BY video_id),
                 s AS (SELECT video_id, SUM(LENGTH(text)) * 3 AS b FROM search_docs
                       WHERE kind IN ('transcript', 'slide') GROUP BY video_id),
                 v AS (SELECT d.video_id, SUM(LENGTH(e.vector)) AS b FROM embedding_cache e
                       JOIN search_docs d ON d.hash = e.hash WHERE d.kind IN ('transcript', 'slide') GROUP BY d.video_id)
            SELECT p.id, p.title, COUNT(i.video_id),
                   COALESCE(SUM(COALESCE(t.b, 0) + COALESCE(s.b, 0) + COALESCE(v.b, 0)), 0), p.archived_at IS NOT NULL
            FROM playlists p
            LEFT JOIN playlist_items i ON i.playlist_id = p.id AND i.removed = 0
            LEFT JOIN t ON t.video_id = i.video_id
            LEFT JOIN s ON s.video_id = i.video_id
            LEFT JOIN v ON v.video_id = i.video_id
            GROUP BY p.id ORDER BY 4 DESC, p.title""").fetchall()
    return [{"id": r[0], "title": r[1], "videos": r[2], "bytes": int(r[3]), "archived": bool(r[4])} for r in rows]


def _backup_dir():
    path = os.path.join(DATA_DIR, "backups")
    os.makedirs(path, exist_ok=True)
    return path


def _prune_backups(protect=None):
    folder = _backup_dir()
    backups = sorted((os.path.join(folder, n) for n in os.listdir(folder)
                      if re.fullmatch(r"yourtube-\d{8}-\d{6}(?:-\d+)?\.db", n) and os.path.isfile(os.path.join(folder, n))),
                     key=os.path.getmtime)
    keep = set(backups[-10:]) | ({protect} if protect else set())
    for path in backups:
        if path not in keep:
            os.remove(path)
            sibling = os.path.splitext(path)[0]
            if os.path.isdir(sibling) and not os.path.islink(sibling):
                shutil.rmtree(sibling)


def _taxonomy_files():
    """The category files: library 1's taxonomy.json plus taxonomy-N.json for the others (classifier.taxonomy_path)."""
    import classifier
    folder = os.path.dirname(classifier.TAXONOMY_PATH) or "."
    stem, ext = os.path.splitext(os.path.basename(classifier.TAXONOMY_PATH))
    library_file = re.compile(re.escape(stem) + r"(-\d+)?" + re.escape(ext))
    names = [n for n in (os.listdir(folder) if os.path.isdir(folder) else [])
             if library_file.fullmatch(n) and os.path.isfile(os.path.join(folder, n)) and not os.path.islink(os.path.join(folder, n))]
    return folder, names


def backup(note="", protect=None):
    import storage
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    folder = _backup_dir()
    name = f"yourtube-{stamp}.db"
    target = os.path.join(folder, name)
    # Avoid replacing a same-second backup.
    suffix = 1
    while os.path.exists(target):
        name = f"yourtube-{stamp}-{suffix}.db"
        target = os.path.join(folder, name)
        suffix += 1
    os.makedirs(os.path.dirname(storage.DB_PATH), exist_ok=True)
    src = sqlite3.connect(storage.DB_PATH)
    dst = sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        src.close()
        dst.close()
    taxonomy_dir = os.path.splitext(target)[0]
    os.makedirs(taxonomy_dir, exist_ok=True)
    taxonomy_folder, names = _taxonomy_files()
    for item in names:
        shutil.copy2(os.path.join(taxonomy_folder, item), os.path.join(taxonomy_dir, item))
    _prune_backups(protect)
    print(f"Backed up the library to backups/{name}.")
    return name


def restore(name):
    """
    Replaces the live library with a backup. A safety backup of the current library is made first.
    The caller makes sure no task is running. Returns the safety backup's name.
    """
    import storage
    path = get_saved("backups", name)
    if path is None or not re.fullmatch(r"yourtube-\d{8}-\d{6}(?:-\d+)?\.db", name):
        raise FileNotFoundError(name)
    with closing(sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True)) as src:
        if src.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("This backup is damaged; the library was not changed")
    safety = backup(protect=path)   # newest, so pruning keeps it; the chosen one is protected too
    with storage.get_connection(storage.DB_PATH) as live:
        before = live.execute("SELECT value FROM meta WHERE key = 'index'").fetchone()
    # The backup API in reverse: copies every page under one write lock, safe with the app's open connections
    with closing(sqlite3.connect("file:" + os.path.abspath(path) + "?mode=ro", uri=True)) as src, \
            closing(sqlite3.connect(storage.DB_PATH, timeout=30)) as live:
        src.backup(live)
    folder = os.path.splitext(path)[0]
    if os.path.isdir(folder) and not os.path.islink(folder):
        taxonomy_folder, live_names = _taxonomy_files()
        saved = {n for n in os.listdir(folder) if n.endswith(".json") and os.path.isfile(os.path.join(folder, n))
                 and not os.path.islink(os.path.join(folder, n))}
        for item in saved:
            shutil.copy2(os.path.join(folder, item), os.path.join(taxonomy_folder, item))
        for item in set(live_names) - saved:   # a library made after the backup must not leave its categories behind
            os.remove(os.path.join(taxonomy_folder, item))
    storage.init_db(storage.DB_PATH)   # migrates a backup made by an older version
    with storage.get_connection(storage.DB_PATH) as live:
        # Past both versions, so in-memory search caches always notice the swap
        live.execute("INSERT INTO meta (key, value) VALUES ('index', ?) ON CONFLICT(key) DO UPDATE SET value = MAX(value, excluded.value - 1) + 1",
                     ((before[0] if before else 0) + 1,))
        live.commit()
    print(f"Restored {name}. The library before it is saved as {safety}.")
    return safety


def list_backups():
    folder = os.path.join(DATA_DIR, "backups")
    if not os.path.isdir(folder):
        return []
    result = []
    for name in os.listdir(folder):
        if not re.fullmatch(r"yourtube-\d{8}-\d{6}(?:-\d+)?\.db", name):
            continue
        path = os.path.join(folder, name)
        if not os.path.isfile(path) or os.path.islink(path):
            continue
        videos = 0
        try:
            uri = "file:" + os.path.abspath(path) + "?mode=ro"
            with closing(sqlite3.connect(uri, uri=True)) as conn:
                videos = conn.execute("SELECT COUNT(*) FROM videos").fetchone()[0]
        except sqlite3.Error:
            pass
        result.append({"name": name, "bytes": os.path.getsize(path),
                       "created": datetime.fromtimestamp(os.path.getmtime(path)).isoformat(timespec="seconds"),
                       "videos": videos})
    return sorted(result, key=lambda x: x["created"], reverse=True)


def _inside(path, root):
    real_path, real_root = os.path.realpath(path), os.path.realpath(root)
    return real_path == real_root or real_path.startswith(real_root + os.sep)


def clear(key):
    areas = {k: (p, c) for k, _, p, c in _areas()}
    if key not in areas or not areas[key][1]:
        raise ValueError("Unknown or non-clearable area")
    path, _ = areas[key]
    root = os.path.realpath(path)
    if os.path.islink(path) or os.path.abspath(path) != root:
        raise ValueError("Path is outside the clearable area")
    if not os.path.isdir(path) or os.path.islink(path):
        return 0
    removed = 0
    for entry in os.scandir(path):
        if key == "logs" and entry.name == "yourtube.log" and datetime.fromtimestamp(entry.stat(follow_symlinks=False).st_mtime).date() == date.today():
            continue
        if entry.is_symlink():
            os.unlink(entry.path)
        elif entry.is_dir(follow_symlinks=False):
            if not _inside(entry.path, root):
                raise ValueError("Path is outside the clearable area")
            shutil.rmtree(entry.path)
        elif entry.is_file(follow_symlinks=False):
            os.remove(entry.path)
        removed += 1
    return removed


def save_export(name, data):
    folder = os.path.join(DATA_DIR, "exports")
    os.makedirs(folder, exist_ok=True)
    safe = re.sub(r"[^\w.-]", "_", os.path.basename(name))[:120]
    if not safe or safe in (".", ".."):
        safe = "export.bin"
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target_name = f"{stamp}-{safe}"
    target = os.path.join(folder, target_name)
    n = 1
    while os.path.exists(target):
        target_name = f"{stamp}-{n}-{safe}"
        target = os.path.join(folder, target_name)
        n += 1
    with open(target, "wb") as f:
        f.write(data if isinstance(data, bytes) else data.encode("utf-8"))
    return target_name


def list_exports():
    folder = os.path.join(DATA_DIR, "exports")
    if not os.path.isdir(folder):
        return []
    items = []
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        if NAME_RE.fullmatch(name) and os.path.isfile(path) and not os.path.islink(path):
            items.append({"name": name, "bytes": os.path.getsize(path),
                          "created": datetime.fromtimestamp(os.path.getmtime(path)).isoformat(timespec="seconds")})
    return sorted(items, key=lambda x: x["created"], reverse=True)


def get_saved(area, name):
    if not NAME_RE.fullmatch(name or ""):
        return None
    root = os.path.join(DATA_DIR, "exports" if area == "exports" else "backups")
    path = os.path.join(root, name)
    if not _inside(path, root) or not os.path.isfile(path) or os.path.islink(path):
        return None
    return path


def delete(area, name):
    if area not in ("exports", "backups") or not NAME_RE.fullmatch(name or ""):
        raise ValueError("Invalid area or file name")
    path = get_saved(area, name)
    if path is None:
        raise FileNotFoundError(name)
    os.remove(path)
    if area == "backups":
        sibling = os.path.splitext(path)[0]
        if os.path.isdir(sibling) and not os.path.islink(sibling):
            shutil.rmtree(sibling)
