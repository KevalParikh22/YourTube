"""
Accuracy check: Gemini watches a YouTube video and judges statements YourTube wrote about it (summary TL;DR, minute
topics with their times, claims, takeaways, quiz answers, the rating's reason and "you'd miss"). Only Gemini can be
given a video by its YouTube link, so this is the one task that always runs on Gemini. Results go in
storage.accuracy_checks; they never change a summary or rating.
"""
import json
import random
from typing import Any, Callable, Dict, List, Optional

import llm
from llm import LLMError, QuotaError

VERDICTS = ("correct", "partly", "wrong", "not_in_video")
TIME_SLACK = 20         # seconds: a stated time this close to where the judge hears it counts as right
DEFAULT_JUDGE = "gemini-pro-latest"
PER_VIDEO = 5           # statements checked per video
MAX_MINUTES = 20        # longer videos cost more and take minutes to judge; the random pick stays under this
TOKENS_PER_SECOND = 100  # low media resolution: ~66 per frame at 1 fps plus ~32 of audio, for estimates

SYSTEM = ("You are a careful fact-checker. You watch a YouTube video and check statements another AI wrote about it. "
          "Judge only by what is said or shown in this video. Be strict about specifics (numbers, names, steps, "
          "negations) and fair about paraphrase. Reply with JSON only.")

PROMPT = """Watch this video: "{title}" by {channel} ({length}).

Below are statements another AI wrote about it. For each one decide:
- verdict: "correct" (the video says or shows this), "partly" (roughly, but a detail is wrong, missing or overstated),
  "wrong" (the video says something different), or "not_in_video" (the video does not cover it).
- time_ok: when a time is given, true if that point is made within {slack} seconds of it, false if not; null when no time is given.
- actual_time: where in the video the point is made, like "1:05", or null.
- evidence: at most 40 words: what the video actually says or shows there.

Also list up to 3 important points of the video that none of these statements cover ("missed"), and give "overall":
0-10 for how faithfully these statements represent the video.

Statements:
{statements}

Reply with JSON in this shape:
{{"statements": [{{"n": 1, "verdict": "correct", "time_ok": true, "actual_time": "0:40", "evidence": "..."}}], "missed": ["..."], "overall": 8, "comment": "one sentence"}}"""


def clock(sec: Optional[float]) -> str:
    if sec is None:
        return ""
    sec = int(sec)
    return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"


def statements_of(video: Dict[str, Any], summary: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every checkable statement stored for a video: {kind, text, t (seconds or None), source (model)}."""
    out: List[Dict[str, Any]] = []

    def add(kind: str, text: Any, t: Any = None, src: str = "") -> None:
        text = " ".join(str(text or "").split())
        if text:
            out.append({"kind": kind, "text": text, "t": t, "source": src})
    if summary:
        src = summary.get("model") or "summary"
        add("tldr", summary.get("tldr"), None, src)
        for m in summary.get("minutes") or []:
            add("minute", f"{m.get('topic')}: {' '.join(m.get('notes') or [])}", m.get("t"), src)
        for c in summary.get("claims") or []:
            add("claim", c.get("text"), c.get("t"), src)
        for x in summary.get("takeaways") or []:
            add("takeaway", x, None, src)
        for q in summary.get("quiz") or []:
            add("quiz", f"Q: {q.get('q')} A: {q.get('a')}", q.get("t"), src)
    r = video.get("rating")
    if r:
        src = r.get("model") or "rating"
        add("rating reason", r.get("reason"), None, src)
        add("you'd miss", r.get("miss"), None, src)
        if not summary:
            add("tldr", r.get("tldr"), None, src)
            for m in r.get("minutes") or []:
                add("minute", f"{m.get('topic')}: {' '.join(m.get('notes') or [])}", m.get("t"), src)
    return out


def pick(statements: List[Dict[str, Any]], n: int, rng: random.Random) -> List[Dict[str, Any]]:
    """The TL;DR first, then one statement of each other kind in turn (random within a kind, timed ones first), so a
    short check still covers several kinds and checks times too."""
    by_kind: Dict[str, List[Dict[str, Any]]] = {}
    for s in statements:
        by_kind.setdefault(s["kind"], []).append(s)
    for items in by_kind.values():
        rng.shuffle(items)
        items.sort(key=lambda s: s["t"] is None)   # stable: timed first, still shuffled among themselves
    picked = by_kind.pop("tldr", [])[:1]
    kinds = list(by_kind)
    rng.shuffle(kinds)
    while len(picked) < n and any(by_kind.values()):
        for k in kinds:
            if by_kind[k] and len(picked) < n:
                picked.append(by_kind[k].pop(0))
    return picked


def score(statements: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Accuracy in percent (correct = 1, partly = ½) and counts, from judged statements (each with 'verdict', 'time_ok')."""
    count = {k: sum(1 for s in statements if s.get("verdict") == k) for k in VERDICTS}
    timed = [s for s in statements if s.get("t") is not None and s.get("time_ok") is not None]
    judged = sum(count.values())
    return {"score": round((count["correct"] + 0.5 * count["partly"]) / judged * 100) if judged else None, **count,
            "timed": len(timed), "times_ok": sum(1 for s in timed if s.get("time_ok"))}


def judge(video: Dict[str, Any], picked: List[Dict[str, Any]], model: str, key: str) -> Dict[str, Any]:
    """Sends the video's YouTube link and the statements to Gemini; returns the statements with verdicts, plus missed,
    overall, comment and usage."""
    lines = "\n".join(f"{i}. [{s['kind']}{' at ' + clock(s['t']) if s['t'] is not None else ''}] {s['text']}"
                      for i, s in enumerate(picked, 1))
    prompt = PROMPT.format(title=video["title"], channel=video.get("channel") or "unknown channel",
                           length=clock(video.get("duration_seconds")), slack=TIME_SLACK, statements=lines)
    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"role": "user", "parts": [
            {"file_data": {"file_uri": f"https://www.youtube.com/watch?v={video['video_id']}", "mime_type": "video/*"}},
            {"text": prompt}]}],
        # Low resolution: about a quarter of the tokens per frame; speech carries most statements
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "mediaResolution": "MEDIA_RESOLUTION_LOW"},
    }
    data = llm._post_json(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", body,
                          {"x-goog-api-key": key}, timeout=300)
    u = data.get("usageMetadata") or {}
    llm.record_usage("accuracy", "gemini", model, u.get("promptTokenCount") or 0,
                     (u.get("candidatesTokenCount") or 0) + (u.get("thoughtsTokenCount") or 0), video_id=video["video_id"])
    try:
        text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
    except (KeyError, IndexError):
        raise LLMError("Gemini returned no answer: " + json.dumps(data.get("promptFeedback") or {})[:200]) from None
    raw = llm.parse_json(text)
    if not isinstance(raw, dict) or not isinstance(raw.get("statements"), list):
        raise LLMError("Gemini's reply had no statements list")
    by_n = {x.get("n"): x for x in raw["statements"] if isinstance(x, dict)}
    judged = []
    for i, s in enumerate(picked, 1):
        v = by_n.get(i, {})
        judged.append({**s, "verdict": v.get("verdict") if v.get("verdict") in VERDICTS else None,
                       "time_ok": v.get("time_ok") if isinstance(v.get("time_ok"), bool) and s["t"] is not None else None,
                       "actual_time": str(v.get("actual_time") or "")[:12] or None,
                       "evidence": " ".join(str(v.get("evidence") or "").split())[:400]})
    overall = raw.get("overall")
    return {"statements": judged, "missed": [" ".join(str(x).split())[:300] for x in raw.get("missed") or [] if str(x).strip()][:3],
            "overall": overall if isinstance(overall, (int, float)) else None,
            "comment": " ".join(str(raw.get("comment") or "").split())[:300],
            "tokens": (u.get("promptTokenCount") or 0) + (u.get("candidatesTokenCount") or 0)}


def gemini_key(settings: Dict[str, Any]) -> str:
    return llm._api_key("gemini", dict((settings.get("providers") or {}).get("gemini") or {})) or ""


def judges(settings: Dict[str, Any]) -> List[str]:
    """Models to try in turn: the accuracy model (a strong one by default), then the Gemini model set up for other tasks,
    because a free key often has little or no daily quota for the strongest model."""
    first = settings.get("accuracy_model") or DEFAULT_JUDGE
    other = ((settings.get("providers") or {}).get("gemini") or {}).get("model")
    return [first] + ([other] if other and other != first else [])


def candidates(max_minutes: float = MAX_MINUTES) -> List[Dict[str, Any]]:
    """Own (non-sample) videos up to max_minutes with a summary or a rating; only summarised ones when there are any."""
    import sample_library
    import storage
    out = []
    for v in storage.get_library():
        if sample_library.is_sample(v["video_id"]):
            continue
        if 0 < (v.get("duration_seconds") or 0) <= max_minutes * 60 and (storage.get_summary(v["video_id"]) or v.get("rating")):
            out.append(v)
    summarised = [v for v in out if storage.get_summary(v["video_id"])]
    return summarised if summarised else out


def random_ids(n: int, seed: Optional[int] = None, max_minutes: float = MAX_MINUTES) -> List[str]:
    pool = candidates(max_minutes)
    random.Random(seed).shuffle(pool)
    return [v["video_id"] for v in pool[:n]]


def check_video(video: Dict[str, Any], settings: Dict[str, Any], rng: random.Random, n: int = PER_VIDEO) -> Optional[Dict[str, Any]]:
    """Judges one video and saves the result; None when it has nothing to check. Tries the next judge model when one's
    daily quota is used up."""
    import storage
    summary = storage.get_summary(video["video_id"])
    picked = pick(statements_of(video, summary), n, rng)
    if not picked:
        return None
    key = gemini_key(settings)
    models = judges(settings)
    for i, model in enumerate(models):
        try:
            result = judge(video, picked, model, key)
            break
        except QuotaError:
            if i == len(models) - 1:
                raise
            print(f"Warning: {model} has no quota left today; using {models[i + 1]}.")
    result.update(score(result["statements"]), judge=model)
    judged_model = (summary or {}).get("model") or (video.get("rating") or {}).get("model") or ""
    storage.save_accuracy(video["video_id"], judged_model, model, result["score"], result)
    return result


def run_check(video_ids: List[str], should_stop: Callable[[], bool] = lambda: False, seed: Optional[int] = None) -> bool:
    """Job entry point (kind 'accuracy'): checks each video in turn, printing one line per video."""
    import storage
    settings = llm.load_settings()
    if not gemini_key(settings):
        print("Error: the accuracy check needs a Gemini key (Settings → Cloud AI).")
        return False
    by_id = {v["video_id"]: v for v in storage.get_library()}
    rng = random.Random(seed)
    done = 0
    for vid in video_ids:
        if should_stop():
            print("Stopped.")
            break
        v = by_id.get(vid)
        if not v:
            continue
        print(f"Checking {v['title'][:70]}… (Gemini watches the video, about 1–3 minutes)")
        try:
            r = check_video(v, settings, rng)
        except QuotaError as e:
            print(f"Error: {e}")
            break
        except Exception as e:   # one private or removed video must not stop the rest
            print(f"Warning: could not check {v['title'][:60]}: {str(e)[:200]}")
            continue
        if r is None:
            print("  Nothing to check: no summary or rating.")
            continue
        done += 1
        print(f"  {r['score']}% right ({r['correct']} correct, {r['partly']} partly, {r['wrong']} wrong, "
              f"{r['not_in_video']} not in the video) · times {r['times_ok']}/{r['timed']} · judged by {r['judge']}")
    print(f"Checked {done} of {len(video_ids)} videos.")
    return done > 0


def estimate(video_ids: List[str]) -> Dict[str, Any]:
    """Approximate tokens and price for checking these videos (the video itself is most of the input)."""
    import storage
    settings = llm.load_settings()
    secs = {v["video_id"]: v.get("duration_seconds") or 0 for v in storage.get_library()}
    tokens_in = sum(secs.get(i, 0) * TOKENS_PER_SECOND + 1500 for i in video_ids)
    tokens_out = 1500 * len(video_ids)   # verdicts plus the model's thinking
    model = judges(settings)[0]
    return {"videos": len(video_ids), "tokens_in": tokens_in, "tokens_out": tokens_out, "judge": model,
            "cost": llm.price_of("gemini", model, tokens_in, tokens_out), "ready": bool(gemini_key(settings))}
