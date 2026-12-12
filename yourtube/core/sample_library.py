"""
The sample library: made-up videos with transcripts, ratings, summaries and answers written by hand
(sample_library.json), loaded into a library of its own so people can see what YourTube does before they add a
playlist or choose an AI. It is kept apart from the real library: its own library row (libraries.sample = 1),
its own playlist, video ids starting with 'sample-' (never 11 characters, so never a YouTube id), and remove()
takes all of it out again.
"""
import json
import os
from typing import Any, Dict, List, Optional

import storage

DATA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sample_library.json")
ID_PREFIX = "sample-"
MODEL = "Sample (written by hand)"   # shown wherever a rating, summary or answer names its model
ASK_MODE = "sample"                  # ask_history.mode of the sample answers, so remove() finds them


def is_sample(video_id: str) -> bool:
    return isinstance(video_id, str) and video_id.startswith(ID_PREFIX)


def data() -> Dict[str, Any]:
    with open(DATA_PATH, encoding="utf-8") as f:
        return json.load(f)


def _library_name(wanted: str, db_path: str) -> str:
    taken = {lib["name"].lower() for lib in storage.get_libraries(db_path=db_path)}
    name, n = wanted, 2
    while name.lower() in taken:
        name, n = f"{wanted} {n}", n + 1
    return name


def _segment_text(segments: List[List[Any]], t: int) -> str:
    """The transcript line at t (the last one starting at or before it)."""
    text = segments[0][1]
    for start, line in segments:
        if start <= t:
            text = line
    return text


def load(db_path: str = storage.DB_PATH, taxonomy_path: Optional[str] = None) -> int:
    """Adds the sample library (once) and returns its id; loading it again returns the same library unchanged."""
    import classifier
    import rater
    import summarizer

    d = data()
    existing = storage.sample_library_id(db_path=db_path)
    if existing and storage.get_playlist(d["playlist"]["id"], db_path=db_path):
        return existing
    if existing:   # its playlist was removed by hand: start again from a clean sample
        remove(db_path=db_path, taxonomy_path=taxonomy_path)
    lib = storage.create_library(_library_name(d["library_name"], db_path), db_path=db_path)
    with storage.get_connection(db_path) as conn:
        conn.execute("UPDATE libraries SET sample = 1 WHERE id = ?", (lib,))
        conn.commit()
    tax_kwargs = {"path": taxonomy_path} if taxonomy_path else {}
    classifier.save_taxonomy(d["taxonomy"], library=lib, **tax_kwargs)

    videos = d["videos"]
    ids = [v["video_id"] for v in videos]
    assert all(is_sample(i) for i in ids), "sample video ids must start with 'sample-'"
    rows = [{"video_id": v["video_id"], "title": v["title"], "channel": v["channel"], "duration_seconds": v["duration"],
             "url": "", "position": i, "category": v["category"], "status": "unwatched"} for i, v in enumerate(videos)]
    storage.save_playlist({"id": d["playlist"]["id"], "title": d["playlist"]["title"], "url": ""}, rows,
                          db_path=db_path, library_id=lib)
    for v in videos:
        vid = v["video_id"]
        storage.update_videos([vid], status=v.get("status") or "unwatched", category=v["category"], db_path=db_path)
        storage.save_details(vid, {"status": "done", "description": v.get("description", ""), "language": "en",
                                   "caption_lang": "en", "caption_kind": "manual",
                                   "segments": [{"start": t, "dur": None, "text": text} for t, text in v["transcript"]]},
                             db_path=db_path)
        if v.get("rating"):
            rating = rater.validate(v["rating"], v["duration"])
            storage.save_rating(vid, {**rating, "basis": "transcript", "language": "English"}, model=MODEL, db_path=db_path)
        if v.get("summary"):
            summary = summarizer.validate(v["summary"], v["duration"], ids)
            storage.save_summary(vid, {**summary, "language": "English"}, model=MODEL, db_path=db_path)

    by_id = {v["video_id"]: v for v in videos}
    for a in d.get("asks", []):
        sources = [{"n": n, "video_id": s["video_id"], "title": by_id[s["video_id"]]["title"], "kind": "transcript",
                    "t": s["t"], "text": _segment_text(by_id[s["video_id"]]["transcript"], s["t"]), "cited": n in a["cited"]}
                   for n, s in enumerate(a["sources"], 1)]
        storage.save_ask({"question": a["question"], "answer": a["answer"], "citations": a["cited"], "sources": sources,
                          "filters": {}, "mode": ASK_MODE, "model": MODEL, "seconds": 0}, db_path=db_path)
    return lib


def remove(db_path: str = storage.DB_PATH, taxonomy_path: Optional[str] = None) -> Dict[str, int]:
    """Takes the whole sample library out: its videos and everything made for them (notes too), its playlist, the
    sample answers (with any follow-ups asked on them), its goals and learning paths, the library and its taxonomy
    file. Returns counts; nothing happens when it isn't loaded."""
    import classifier
    import llm

    lib = storage.sample_library_id(db_path=db_path)
    if not lib:
        return {"videos": 0, "answers": 0}
    with storage.get_connection(db_path) as conn:
        cur = conn.cursor()
        playlists = [r[0] for r in cur.execute("SELECT id FROM playlists WHERE library_id = ?", (lib,))]
        ids = [r[0] for r in cur.execute(
            "SELECT DISTINCT video_id FROM playlist_items WHERE playlist_id IN (SELECT value FROM json_each(?))",
            (json.dumps(playlists),)) if is_sample(r[0])]
        ids_json = json.dumps(ids)
        for table in storage.VIDEO_DATA_TABLES + ("playlist_items", "videos"):
            cur.execute(f"DELETE FROM {table} WHERE video_id IN (SELECT value FROM json_each(?))", (ids_json,))
        cur.execute("DELETE FROM playlist_items WHERE playlist_id IN (SELECT value FROM json_each(?))", (json.dumps(playlists),))
        cur.execute("DELETE FROM playlists WHERE library_id = ?", (lib,))
        answers = cur.execute("DELETE FROM ask_history WHERE thread_id IN (SELECT thread_id FROM ask_history WHERE mode = ?)",
                              (ASK_MODE,)).rowcount
        cur.execute("DELETE FROM goals WHERE library_id = ?", (lib,))
        cur.execute("DELETE FROM course_paths WHERE library_id = ?", (lib,))
        cur.execute("DELETE FROM topic_pages WHERE library_id = ?", (lib,))
        cur.execute("DELETE FROM libraries WHERE id = ?", (lib,))
        storage._reindex(cur, ids)
        cur.execute("DELETE FROM embedding_cache WHERE hash NOT IN (SELECT hash FROM search_docs WHERE hash IS NOT NULL)")
        conn.commit()
    path = classifier.taxonomy_path(lib, taxonomy_path) if taxonomy_path else classifier.taxonomy_path(lib)
    if os.path.exists(path):
        os.remove(path)
    settings = llm.load_settings()
    if str(lib) in (settings.get("libraries") or {}):
        settings["libraries"].pop(str(lib))
        llm.save_settings(settings)
    return {"videos": len(ids), "answers": answers}
