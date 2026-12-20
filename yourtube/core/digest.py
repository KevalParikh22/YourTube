"""Weekly digest: the last 7 days at a glance (new videos, what was finished, top picks, time left, finish date)."""
import datetime
import math
from typing import Any, Dict, List, Optional

import storage
from exporter import _clock, _md_text

DONE = ("completed", "skipped")
LIST_MAX = 10   # titles listed per section; the counts cover everything


def _utc(stamp: Optional[str]) -> Optional[datetime.datetime]:
    """SQLite CURRENT_TIMESTAMP text ('YYYY-MM-DD HH:MM:SS', UTC) as a datetime, or None."""
    try:
        return datetime.datetime.strptime((stamp or "")[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def _hm(seconds: float) -> str:
    sec = int(round(seconds))
    return f"{sec // 3600}h {sec % 3600 // 60}m" if sec >= 3600 else f"{max(0, sec) // 60}m"


def _videos(n: int) -> str:
    return f"{n} video" if n == 1 else f"{n} videos"


def _row(v: Dict[str, Any]) -> Dict[str, Any]:
    r = v.get("rating") or {}
    return {"video_id": v["video_id"], "title": v.get("title") or "", "channel": v.get("channel") or "",
            "duration_seconds": v.get("duration_seconds") or 0, "category": v.get("category") or "",
            "score": r.get("score"), "verdict": r.get("verdict")}


def build(library: Optional[int] = None, now: Optional[datetime.datetime] = None, minutes_a_day: int = 60,
          days_a_week: int = 5, speed: float = 1.0, days: int = 7, db_path: str = storage.DB_PATH) -> Dict[str, Any]:
    """
    The digest for one library (None: every library but the sample). now is UTC (tests pass one). The finish date
    uses Home's plan: minutes a day, days a week and speed, as the Home page works it out.
    """
    now = now or datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    since = now - datetime.timedelta(days=days)
    sample = storage.sample_library_id(db_path=db_path)
    videos = [v for v in storage.get_library(db_path)
              if (v.get("library") == int(library) if library else v.get("library") != sample)]
    added = [v for v in videos if (_utc(v.get("added_at")) or since) > since]
    changed = [v for v in videos if (_utc(v.get("status_updated_at")) or since) > since]
    finished = [v for v in changed if v.get("status") == "completed"]
    skipped = [v for v in changed if v.get("status") == "skipped"]
    open_ = [v for v in videos if v.get("status") not in DONE]
    picks = sorted((v for v in open_ if (v.get("rating") or {}).get("verdict") == "watch"),
                   key=lambda v: -((v.get("rating") or {}).get("score") or 0))[:5]
    speed = min(2.0, max(0.5, float(speed or 1)))
    per_day = max(5, int(minutes_a_day or 60)) * 60
    days_a_week = min(7, max(1, int(days_a_week or 5)))
    left = sum(v.get("duration_seconds") or 0 for v in open_) / speed
    study_days = math.ceil(left / per_day) if left else 0
    today = now.date()
    finish = (today + datetime.timedelta(days=math.ceil(study_days / days_a_week * 7))).isoformat() if study_days else None
    review = storage.review_today(int(library) if library else None, db_path=db_path)
    return {
        "since": since.date().isoformat(), "until": now.date().isoformat(), "days": days,
        "added": {"count": len(added), "seconds": sum(v.get("duration_seconds") or 0 for v in added),
                  "videos": [_row(v) for v in added[-LIST_MAX:][::-1]]},
        "finished": {"count": len(finished), "seconds": sum(v.get("duration_seconds") or 0 for v in finished),
                     "videos": [_row(v) for v in finished[:LIST_MAX]]},
        "skipped": len(skipped),
        "picks": [_row(v) for v in picks],
        "left": {"videos": len(open_), "seconds": round(left), "finish": finish, "speed": speed,
                 "minutes_a_day": per_day // 60, "days_a_week": days_a_week},
        "review": {"due": len(review["items"]), "question": (review["items"][0] if review["items"] else None)},
    }


def markdown(d: Dict[str, Any], library_name: str = "") -> str:
    """The digest as a Markdown note. Titles are escaped (exporter._md_text); links go to YouTube."""
    link = lambda v: (f"[{_md_text(v['title'])}](https://www.youtube.com/watch?v={v['video_id']})"
                      if not v["video_id"].startswith("sample-") else _md_text(v["title"]))
    lines: List[str] = [f"# Week of {d['since']} to {d['until']}" + (f": {_md_text(library_name)}" if library_name else ""), ""]
    left = d["left"]
    lines += [f"- **New:** {_videos(d['added']['count'])} ({_hm(d['added']['seconds'])})",
              f"- **Finished:** {_videos(d['finished']['count'])} ({_hm(d['finished']['seconds'])})"
              + (f", {d['skipped']} skipped" if d["skipped"] else ""),
              f"- **Left:** {_videos(left['videos'])}, {_hm(left['seconds'])} at {left['speed']:g}x"
              + (f"; done by {left['finish']} at {left['minutes_a_day']} min a day, {left['days_a_week']} days a week"
                 if left["finish"] else ""), ""]
    if d["finished"]["videos"]:
        lines += ["## Finished", ""] + [f"- {link(v)}" for v in d["finished"]["videos"]] + [""]
    if d["picks"]:
        lines += ["## Top picks to watch next", ""] + [
            f"- {link(v)} ({_hm(v['duration_seconds'])}, score {v['score']:g})" if v.get("score") is not None
            else f"- {link(v)}" for v in d["picks"]] + [""]
    if d["added"]["videos"]:
        lines += ["## New this week", ""] + [f"- {link(v)}" for v in d["added"]["videos"]] + [""]
    q = d["review"]["question"]
    if q:
        at = f" (answered at {_clock(q['t'])})" if q.get("t") is not None else ""
        lines += ["## One question to review", "", f"**{_md_text(q['q'])}**", "", f"From {_md_text(q['title'])}{at}", ""]
    return "\n".join(lines).rstrip() + "\n"
