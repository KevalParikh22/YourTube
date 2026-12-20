"""
Video summaries (Phase 3): made when the user clicks Summarise, separate from the personal rating.
One model call per video returns a TL;DR, meeting-style minutes, key claims and quotes, check-yourself
questions, takeaways, and "learn more" (related videos from the library, YouTube searches for gaps).
Related moments ("also explained in X at 4:20") are found in code with the meaning index, not by the model.
"""
from typing import Any, Callable, Dict, List, Optional, Tuple

from exporter import _clock
import llm
from llm import LLMError, parse_json
from rater import CHAR_BUDGET_REMOTE, fit_transcript, parse_time, transcript_blocks

OUTPUT_TOKENS = 1600          # rough output per summary, for cost estimates
CANDIDATES = 8                # related videos offered to the model for "learn more"
MOMENT_MIN_SIM = 0.6          # cosine (0.55 let loosely related news clips through) for "also explained in" (statement vs passage, qwen3-embedding)
MOMENTS_PER_TOPIC = 2
CLAIM_KINDS = ("claim", "quote", "number", "step")
RELATIONS = ("prerequisite", "deeper", "other_view", "same_topic")
PART_MIN, PART_TARGET, PART_MAX = 20 * 60, 30 * 60, 40 * 60   # seconds: course parts, and chunks of transcripts too long for one call
LIMITS = {"minutes": 10, "claims": 10, "quiz": 5, "takeaways": 5, "related": 4, "searches": 3}
CHECK_OUTPUT_TOKENS = 500     # the self-check reply: a verdict per item and a few missed points
MISSED_MAX = 3                # main points the check may add as takeaways

SYSTEM = ("You write study notes for a busy learner from a YouTube video's transcript, so they can learn from it "
          "without watching, or decide which parts to watch. Be concrete and faithful to what is said. Reply with JSON only.")


def _text(x: Any, limit: int) -> str:
    return " ".join(str(x or "").split())[:limit]


def candidates(video_id: str, video: Dict[str, Any], segments: List[Dict[str, Any]],
               retrieve_fn: Optional[Callable[..., Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """The most related other videos in the same library: [{'video_id', 'title', 'channel', 'about'}]."""
    import retrieval
    import storage
    libs = storage.video_libraries()
    lib = libs.get(video_id, 1)
    query = f"{video.get('title', '')}. " + " ".join(s["text"] for s in segments)[:2000]
    try:
        pieces = (retrieve_fn or retrieval.retrieve)(query, k=40, filters={})["pieces"]
    except Exception:
        return []
    seen: List[str] = []
    for p in pieces:
        vid = p["video_id"]
        if vid != video_id and vid not in seen and libs.get(vid, 1) == lib:
            seen.append(vid)
    by_id = {v["video_id"]: v for v in storage.get_library() if v["video_id"] in seen[:CANDIDATES]}
    out = []
    for vid in seen[:CANDIDATES]:
        v = by_id.get(vid)
        if not v:
            continue
        s = storage.get_summary(vid)
        about = (s or {}).get("tldr") or (v.get("rating") or {}).get("tldr") or ""
        out.append({"video_id": vid, "title": v["title"], "channel": v.get("channel") or "", "about": _text(about, 240)})
    return out


def split_parts(duration: int, segments: List[Dict[str, Any]], chapters: List[Dict[str, Any]]) -> List[List[int]]:
    """
    [[start, end]] seconds of 20–40 min parts covering the video. Cuts at the chapter start nearest each 30 min mark when
    the video has chapters, else at the longest pause between caption lines (a likely topic change). A video of
    at most 40 min is one part.
    """
    duration = max(duration or 0, int(segments[-1]["start"]) + 1 if segments else 0)
    if len(chapters or []) > 1:
        cuts = {int(c["start"]): 0 for c in chapters if c.get("start")}
    else:   # value: the pause before that line
        cuts = {int(b["start"]): b["start"] - a["start"] for a, b in zip(segments, segments[1:])}
    out, start = [], 0
    while duration - start > PART_MAX:
        lo, hi = start + PART_MIN, min(start + PART_MAX, duration - PART_MIN)
        near = [t for t in cuts if lo <= t <= hi]
        target = start + PART_TARGET
        cut = max(near, key=lambda t: (cuts[t], -abs(t - target))) if near else target
        out.append([start, cut])
        start = cut
    return out + [[start, duration]]


PART_PROMPT = """This part will be one lesson of a course the learner follows over a few weeks. Write, in {language}:
- title: what this part is about, at most 8 words.
- summary: at most 3 sentences on what is said or shown and its conclusion.
- points: 3 to 6 key points in time order, each with the time it is said and at most 25 words.
- recap: one sentence (at most 25 words) the learner should remember from this part.
- actions: 1 to 3 concrete tasks to do after watching, each with: kind (one of "try", "build", "decide", "read"), text (what to do, at most 25 words), minutes (a realistic estimate, 1 to 240), done_when (how the learner knows it is done, at most 15 words). Only tasks that follow from this part.
- refs: up to 8 tools, links and terms named in this part that the learner may want to look up, each with name, kind (one of "tool", "link", "term"), the time it is mentioned, and note (what it is, at most 15 words). Links only when the transcript says the address. Empty list when there are none.
- quiz: 2 to 3 multiple-choice questions that check this part's key ideas, each with 3 or 4 short options (at most 12 words each), the 0-based index of the right option, and the time the answer is explained (copied from the transcript).
{language_rule}
Times: copy them exactly as written in the transcript, like "4:05" or "1:02:30".

Reply with JSON in this shape (replace every <...>):
{{"title": "<...>", "summary": "<...>", "recap": "<...>", "points": [{{"t": "<time>", "text": "<...>"}}], "actions": [{{"kind": "<try|build|decide|read>", "text": "<...>", "minutes": <number>, "done_when": "<...>"}}], "refs": [{{"name": "<...>", "kind": "<tool|link|term>", "t": "<time>", "note": "<...>"}}], "quiz": [{{"q": "<...>", "options": ["<...>"], "answer": <index>, "t": "<time>"}}]}}

Now the video:
Video: {title} ({channel}), part {n} of {total}, {start}–{end}.

Transcript of this part:
{text}"""


def _part_prompt(video: Dict[str, Any], segments: List[Dict[str, Any]], spans: List[List[int]], n: int,
                 settings: Dict[str, Any], budget: int) -> str:
    start, end = spans[n - 1]
    part = [x for x in segments if start <= x["start"] < end]
    text, _ = fit_transcript(transcript_blocks(part), budget)
    head, tail = PART_PROMPT.split("\n\nNow the video:\n", 1)
    lang = settings.get("language") or "English"
    rule = llm.language_rule(lang)
    return llm.CachedPrompt(
        head.format(language=lang, language_rule=rule),
        "Now the video:\n" + tail.format(
            title=video.get("title"), channel=video.get("channel"), n=n, total=len(spans),
            start=_clock(start), end=_clock(end), text=text or "(no words in this part)",
        ),
    )


ACTION_KINDS = ("try", "build", "decide", "read")
REF_KINDS = ("tool", "link", "term")


def validate_action(raw: Any) -> Optional[Dict[str, Any]]:
    """{kind, text, minutes, done_when}; a plain string (courses made before 2026-12-20) becomes {text} alone."""
    if isinstance(raw, str):
        return {"text": _text(raw, 200)} if raw.strip() else None
    if not isinstance(raw, dict) or not _text(raw.get("text"), 200):
        return None
    out = {"text": _text(raw.get("text"), 200)}
    if raw.get("kind") in ACTION_KINDS:
        out["kind"] = raw["kind"]
    minutes = raw.get("minutes")
    if isinstance(minutes, (int, float)) and not isinstance(minutes, bool) and 1 <= minutes <= 240:
        out["minutes"] = int(minutes)
    if _text(raw.get("done_when"), 150):
        out["done_when"] = _text(raw.get("done_when"), 150)
    return out


def validate_refs(raw: Any, start: int, end: int, transcript: str = "") -> List[Dict[str, Any]]:
    """Tools, links and terms named in a part. A link is kept only when its address is in the transcript
    (models invent plausible URLs); a time outside the part is dropped, the item kept."""
    out, seen = [], set()
    for r in raw if isinstance(raw, list) else []:
        if not isinstance(r, dict) or r.get("kind") not in REF_KINDS:
            continue
        name = _text(r.get("name"), 80)
        if not name or name.lower() in seen:
            continue
        if r["kind"] == "link" and name.lower().removeprefix("https://").removeprefix("http://").removeprefix("www.").rstrip("/") not in transcript.lower():
            continue
        t = parse_time(r.get("t"))
        seen.add(name.lower())
        out.append({"name": name, "kind": r["kind"], "t": t if t is not None and start - 60 <= t <= end + 60 else None,
                    "note": _text(r.get("note"), 150)})
        if len(out) == 8:
            break
    return out


def validate_part(raw: Any, start: int, end: int, transcript: str = "") -> Dict[str, Any]:
    """Normalises one part's reply; raises LLMError when it has neither a summary nor points."""
    if not isinstance(raw, dict):
        raise LLMError("The part summary was not a JSON object")
    points = []
    for p in raw.get("points") or []:
        t = parse_time(p.get("t")) if isinstance(p, dict) else None
        if t is not None and start - 60 <= t <= end + 60 and _text(p.get("text"), 300):
            points.append({"t": t, "text": _text(p.get("text"), 300)})
    summary = _text(raw.get("summary"), 600)
    if not summary and not points:
        raise LLMError("The part summary had no summary or points")
    quiz = []
    raw_quiz = raw.get("quiz")
    for item in raw_quiz if isinstance(raw_quiz, list) else []:
        if not isinstance(item, dict):
            continue
        q = _text(item.get("q"), 200)
        if not q:
            continue
        raw_options = item.get("options")
        if not isinstance(raw_options, list):
            continue
        options = [_text(o, 120) for o in raw_options if isinstance(o, str) and _text(o, 120)]
        if len(options) < 2 or len(options) > 4:
            continue
        answer = item.get("answer")
        if isinstance(answer, bool) or not isinstance(answer, int) or not (0 <= answer < len(options)):
            continue
        t_raw = item.get("t")
        t = parse_time(t_raw)
        if t is not None and not (start - 60 <= t <= end + 60):
            t = None
        quiz.append({"q": q, "options": options, "answer": answer, "t": t})
        if len(quiz) == 3:
            break
    return {"start": start, "end": end, "title": _text(raw.get("title"), 80), "summary": summary,
            "points": sorted(points, key=lambda p: p["t"])[:6],
            "actions": [a for a in map(validate_action, raw.get("actions") or []) if a][:3],
            "recap": _text(raw.get("recap"), 200), "refs": validate_refs(raw.get("refs"), start, end, transcript),
            "quiz": quiz}


def summarize_parts(video: Dict[str, Any], segments: List[Dict[str, Any]], settings: Dict[str, Any],
                    complete: Callable[[str, str], str], budget: int,
                    should_stop: Callable[[], bool] = lambda: False, parts: Optional[List[Dict[str, Any]]] = None,
                    on_part: Optional[Callable[[int, Dict[str, Any]], None]] = None) -> List[Dict[str, Any]]:
    """One model call per pending part; completed parts are returned unchanged."""
    spans = ([[p["start"], p["end"]] for p in parts] if parts is not None else
             split_parts(video.get("duration_seconds") or 0, segments, video.get("chapters") or []))
    out = list(parts) if parts is not None else []
    for i, (start, end) in enumerate(spans):
        n = i + 1
        if parts is not None and not parts[i].get("pending"):
            continue
        if should_stop():
            raise LLMError("Stopped")
        prompt = _part_prompt(video, segments, spans, n, settings, budget)
        words = " ".join(x.get("text") or "" for x in segments if start <= x["start"] < end)
        part = validate_part(parse_json(complete(SYSTEM, prompt)), start, end, words)
        if parts is None: out.append(part)
        else: out[i] = part
        if on_part: on_part(i, part)
        print(f"      part {n}/{len(spans)} ({_clock(start)}–{_clock(end)}): {part['title']}")
    return out


def _parts_text(parts: List[Dict[str, Any]]) -> str:
    """Part summaries as transcript-like '[m:ss] ...' lines, for the whole-video summary of a long transcript."""
    lines = []
    for n, p in enumerate(parts, 1):
        lines.append(f"[{_clock(p['start'])}] Part {n}: {p['title']}. {p['summary']}")
        lines += [f"[{_clock(x['t'])}] {x['text']}" for x in p["points"]]
    return "\n".join(lines)


def build_prompt(video: Dict[str, Any], segments: List[Dict[str, Any]], settings: Dict[str, Any],
                 cands: List[Dict[str, Any]], budget: int = CHAR_BUDGET_REMOTE,
                 parts: Optional[List[Dict[str, Any]]] = None) -> str:
    language = settings.get("language") or "English"
    chapters = "\n".join(f"[{_clock(c.get('start'))}] {c.get('title')}" for c in video.get("chapters") or [])
    slides = video.get("slides") or []
    slide_text = ""
    if slides:
        blocks = [{"start": x["t"], "text": " · ".join(y for y in (_text(x.get("text"), 600), x.get("visual") or "") if y)} for x in slides]
        slide_text, _ = fit_transcript(blocks, budget // 5)
        budget -= len(slide_text)
    text, sampled = (_parts_text(parts), False) if parts else fit_transcript(transcript_blocks(segments), budget)
    cand_text = "\n".join(f"- id {c['video_id']}: {c['title']} ({c['channel']}){': ' + c['about'] if c['about'] else ''}" for c in cands) or "(none)"
    prefix = f"""Write, in {language}:
- tldr: at most 3 sentences: what the video covers and its main conclusion.
- minutes: 3 to 10 topics in time order, like minutes of a meeting. Each has the time it starts, a topic (at most 8 words)
  and 1 to 3 notes (at most 20 words each) saying what is actually said, claimed or shown, never "the video discusses X".
- claims: 3 to 10 of the most important statements, each with its time and a kind: "claim" (an assertion), "quote"
  (copy the speaker's exact words), "number" (a figure or measurement) or "step" (an instruction). At most 30 words.
- quiz: 3 to 5 questions that check understanding, each with a short answer (at most 25 words) and the time it is answered.
- takeaways: 3 to 5 concrete conclusions or actions.
Cover the whole video: the minutes run from start to end, and each section's main advice appears in a note, claim or takeaway.
Keep negations and limits exactly as said ("not", "never", "only", "avoid", "don't just"): flipping one reverses the advice.
- learn_more.related: up to 4 of the listed library videos that help, by id, each with a relation: "prerequisite"
  (watch first), "deeper" (goes further), "other_view" (a different or opposing take) or "same_topic", and why (at most 15 words).
  Only use ids from the list; leave it empty if none fit.
- learn_more.searches: up to 3 YouTube searches (at most 8 words) for what this video assumes or leaves out and the
  library does not cover, each with why (at most 15 words).
{llm.language_rule(language)}
Times: copy them exactly as written in the transcript, like "4:05" or "1:02:30". Only use times that appear there.

Reply with JSON in this shape (replace every <...>):
{{"tldr": "<...>",
 "minutes": [{{"t": "<time>", "topic": "<...>", "notes": ["<...>"]}}],
 "claims": [{{"t": "<time>", "kind": "<claim|quote|number|step>", "text": "<...>"}}],
 "quiz": [{{"q": "<...>", "a": "<...>", "t": "<time>"}}],
 "takeaways": ["<...>"],
 "learn_more": {{"related": [{{"video_id": "<id>", "relation": "<prerequisite|deeper|other_view|same_topic>", "why": "<...>"}}],
                "searches": [{{"query": "<...>", "why": "<...>"}}]}}}}"""

    suffix = f"""Now the video:
Video
Title: {video.get('title')}
Channel: {video.get('channel')}
Length: {round((video.get('duration_seconds') or 0) / 60)} min
Chapters:
{chapters or '(none)'}

{'Notes on each part of the video (summarised from its full transcript)' if parts else 'Transcript'}{' (evenly sampled excerpts)' if sampled else ''}:
{text}
{f"{chr(10)}On-screen text (slides, code), read from video frames:{chr(10)}{slide_text}{chr(10)}" if slide_text else ""}
Other videos in the learner's library that may relate:
{cand_text}"""
    return llm.CachedPrompt(prefix, suffix)


def validate(raw: Any, duration: int, candidate_ids: List[str]) -> Dict[str, Any]:
    """Normalises a model reply; raises LLMError when it has no minutes."""
    if not isinstance(raw, dict):
        raise LLMError("The summary was not a JSON object")
    limit = duration if duration > 0 else 10 ** 6

    def sec(x: Any) -> Optional[int]:
        v = parse_time(x)
        return v if v is not None and 0 <= v <= limit else None

    minutes = []
    for m in raw.get("minutes") or []:
        if isinstance(m, dict) and sec(m.get("t")) is not None:
            notes = [_text(n, 200) for n in (m.get("notes") or []) if isinstance(n, str) and n.strip()][:3]
            topic = _text(m.get("topic"), 80)
            if topic or notes:
                minutes.append({"t": sec(m.get("t")), "topic": topic, "notes": notes})
    if not minutes:
        raise LLMError("The summary had no minutes with valid times")
    claims = [{"t": sec(c.get("t")), "kind": c.get("kind") if c.get("kind") in CLAIM_KINDS else "claim", "text": _text(c.get("text"), 300)}
              for c in raw.get("claims") or [] if isinstance(c, dict) and _text(c.get("text"), 300)]
    quiz = [{"q": _text(q.get("q"), 200), "a": _text(q.get("a"), 200), "t": sec(q.get("t"))}
            for q in raw.get("quiz") or [] if isinstance(q, dict) and _text(q.get("q"), 200) and _text(q.get("a"), 200)]
    takeaways = [_text(x, 200) for x in raw.get("takeaways") or [] if isinstance(x, str) and x.strip()]
    lm = raw.get("learn_more") if isinstance(raw.get("learn_more"), dict) else {}
    related, seen = [], set()
    for r in lm.get("related") or []:
        if isinstance(r, dict) and r.get("video_id") in candidate_ids and r["video_id"] not in seen:
            seen.add(r["video_id"])
            related.append({"video_id": r["video_id"], "relation": r.get("relation") if r.get("relation") in RELATIONS else "same_topic",
                            "why": _text(r.get("why"), 120)})
    searches = [{"query": _text(s.get("query"), 80), "why": _text(s.get("why"), 120)}
                for s in lm.get("searches") or [] if isinstance(s, dict) and _text(s.get("query"), 80)]
    by_time = lambda xs: sorted(xs, key=lambda x: (x["t"] is None, x["t"] or 0))
    return {"tldr": _text(raw.get("tldr"), 600),
            "minutes": sorted(minutes, key=lambda m: m["t"])[:LIMITS["minutes"]],
            "claims": by_time(claims)[:LIMITS["claims"]], "quiz": quiz[:LIMITS["quiz"]],
            "takeaways": takeaways[:LIMITS["takeaways"]],
            "learn_more": {"related": related[:LIMITS["related"]], "searches": searches[:LIMITS["searches"]]}}


CHECK_PROMPT = """Check these notes, written from the transcript below, against the transcript. For each numbered item answer:
- "ok": the transcript says this.
- "fix": roughly right, but a detail is wrong or overstated, or a negation or limit ("not", "never", "only", "avoid") is
  flipped. Put the corrected item in "text": same language, similar length. For a quiz item give only the corrected answer.
- "drop": the transcript says something different, or does not support it at all.
Then "missed": up to {missed} important points or pieces of advice from the transcript that none of the items cover,
each at most 25 words, in {language}. Leave it empty when nothing important is missing.

Items:
{items}

Transcript of "{title}":
{transcript}

Reply with JSON: {{"items": [{{"n": 1, "verdict": "ok"}}, {{"n": 2, "verdict": "fix", "text": "<...>"}}], "missed": ["<...>"]}}"""


def _check_items(summary: Dict[str, Any]) -> List[Tuple[str, Any, str]]:
    """Every checkable statement of a summary as (kind, where, text)."""
    items = [("note", (i, j), n) for i, m in enumerate(summary["minutes"]) for j, n in enumerate(m["notes"])]
    items += [("claim", i, c["text"]) for i, c in enumerate(summary["claims"])]
    items += [("quiz", i, f"Q: {q['q']} A: {q['a']}") for i, q in enumerate(summary["quiz"])]
    items += [("takeaway", i, x) for i, x in enumerate(summary["takeaways"])]
    return items


def apply_check(summary: Dict[str, Any], raw: Any) -> Dict[str, Any]:
    """Applies a check reply: fixes and drops items, adds missed points as takeaways, records the counts in 'checked'."""
    if not isinstance(raw, dict) or not isinstance(raw.get("items"), list):
        raise LLMError("The check reply had no items list")
    items = _check_items(summary)
    fixes, drops = {}, set()
    for r in raw["items"]:
        n = r.get("n") if isinstance(r, dict) else None
        if not isinstance(n, int) or not 1 <= n <= len(items):
            continue
        text = _text(r.get("text"), 300)
        if r.get("verdict") == "drop":
            drops.add(n - 1)
        elif r.get("verdict") == "fix" and text:
            fixes[n - 1] = text
    out = {**summary, "minutes": [dict(m, notes=list(m["notes"])) for m in summary["minutes"]],
           "claims": [dict(c) for c in summary["claims"]], "quiz": [dict(q) for q in summary["quiz"]],
           "takeaways": list(summary["takeaways"])}
    gone = {"note": set(), "claim": set(), "quiz": set(), "takeaway": set()}
    for k, (kind, where, _) in enumerate(items):
        if k in drops:
            gone[kind].add(where)
        elif k in fixes:
            if kind == "note":
                out["minutes"][where[0]]["notes"][where[1]] = fixes[k][:200]
            elif kind == "claim":
                out["claims"][where]["text"] = fixes[k]
            elif kind == "quiz":
                out["quiz"][where]["a"] = fixes[k][:200]
            else:
                out["takeaways"][where] = fixes[k][:200]
    for i, m in enumerate(out["minutes"]):
        m["notes"] = [n for j, n in enumerate(m["notes"]) if (i, j) not in gone["note"]]
    out["claims"] = [c for i, c in enumerate(out["claims"]) if i not in gone["claim"]]
    out["quiz"] = [q for i, q in enumerate(out["quiz"]) if i not in gone["quiz"]]
    out["takeaways"] = [x for i, x in enumerate(out["takeaways"]) if i not in gone["takeaway"]]
    missed = [_text(x, 200) for x in raw.get("missed") or [] if isinstance(x, str) and x.strip()][:MISSED_MAX]
    out["takeaways"] += [x for x in missed if x not in out["takeaways"]]
    out["checked"] = {"fixed": len(fixes.keys() - drops), "dropped": len(drops), "added": len(out["takeaways"]) - len(summary["takeaways"]) + len(gone["takeaway"])}
    return out


def check_summary(video: Dict[str, Any], summary: Dict[str, Any], segments: List[Dict[str, Any]], settings: Dict[str, Any],
                  complete: Callable[[str, str], str], budget: int) -> Dict[str, Any]:
    """
    A second call checks every note, claim, quiz answer and takeaway against the transcript (small models sometimes flip a
    "not") and adds main points the summary missed. Skipped when the transcript would be sampled: items from the parts not
    sent would be dropped as unsupported.
    """
    text, sampled = fit_transcript(transcript_blocks(segments), budget)
    items = _check_items(summary)
    if sampled or not items:
        return summary
    language = settings.get("language") or "English"
    prompt = CHECK_PROMPT.format(missed=MISSED_MAX, language=language, title=video.get("title"), transcript=text,
                                 items="\n".join(f"{n}. [{kind}] {t}" for n, (kind, _, t) in enumerate(items, 1)))
    return apply_check(summary, parse_json(complete(SYSTEM, prompt)))


def too_long(video: Dict[str, Any], segments: List[Dict[str, Any]], budget: int) -> bool:
    """True when the transcript would be sampled in one call and the video is long enough to summarise in parts."""
    return len(split_parts(video.get("duration_seconds") or 0, segments, [])) > 1 and fit_transcript(transcript_blocks(segments), budget)[1]


def summarize_video(video: Dict[str, Any], segments: List[Dict[str, Any]], settings: Dict[str, Any],
                    complete: Callable[[str, str], str], cands: List[Dict[str, Any]], budget: int,
                    parts: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """
    A transcript too long for one call is summarised in parts first (or uses `parts` already made, from a course);
    the summary then has 'parts' and is written from them instead of from sampled excerpts.
    """
    if not parts and too_long(video, segments, budget):
        parts = summarize_parts(video, segments, settings, complete, budget)
    prompt = build_prompt(video, segments, settings, cands, budget, parts)
    summary = validate(parse_json(complete(SYSTEM, prompt)), video.get("duration_seconds") or 0, [c["video_id"] for c in cands])
    if settings.get("summary_check", True) and not parts:
        try:
            summary = check_summary(video, summary, segments, settings, complete, budget)
        except Exception as e:   # the summary is still useful unchecked
            print(f"Warning: could not check the summary of {video.get('title')}: {e}")
    return {**summary, "language": settings.get("language") or "English", **({"parts": parts} if parts else {})}


def _summarize_one(video: Dict[str, Any], complete: Callable[[str, str], str], budget: int, model: str, settings: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Summarises a single video, saves to DB and returns summary dict, or None if no segments."""
    import storage
    segments = storage.get_segments(video["video_id"])
    if not segments:
        return None
    made = storage.get_course(video["video_id"])
    parts = made["parts"] if made and not any(p.get("pending") for p in made["parts"]) else None
    with storage.video_step(video["video_id"], "summarize", model):
        summary = summarize_video(video, segments, settings, complete, candidates(video["video_id"], video, segments), budget, parts)
        storage.save_summary(video["video_id"], summary, model=model)
        if summary.get("parts") and not made:
            storage.save_parts(video["video_id"], summary["parts"], model=model)
    return summary


def _videos(video_ids: List[str]) -> List[Dict[str, Any]]:
    import storage
    return [{**v, "slides": storage.get_visuals(v["video_id"])} for v in storage.videos_for_rating(video_ids)]


CHARS_PER_SECOND = 15         # speech is about 150 words a minute; for estimates before a transcript is fetched
PART_OUTPUT_TOKENS = 550   # rough output per part (title, summary, points, actions, quiz)


def _parts_cost(video: Dict[str, Any], segments: List[Dict[str, Any]], budget: int) -> Tuple[int, int]:
    """Approximate transcript and output tokens for the per-part summary calls."""
    chars = tokens_out = 0
    for start, end in split_parts(video.get("duration_seconds") or 0, segments, video.get("chapters") or []):
        part = [x for x in segments if start <= x["start"] < end]
        text, _ = fit_transcript(transcript_blocks(part), budget)
        chars += len(PART_PROMPT) + len(text) + len(SYSTEM)
        tokens_out += PART_OUTPUT_TOKENS
    return chars, tokens_out


def estimate_by_length(seconds: List[int], settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Like estimate, for videos not fetched yet: their transcript size guessed from their length."""
    import llm
    settings = settings or llm.load_settings()
    budget = llm.context_chars(settings, "summarize", CHAR_BUDGET_REMOTE)
    chars = tokens_out = 0
    for s in seconds:
        s = s or 0
        if s > 40 * 60 and s * CHARS_PER_SECOND > budget:
            n = max(2, round(s / 1800))
            chars += n * (min(1800 * CHARS_PER_SECOND, budget) + len(PART_PROMPT) + len(SYSTEM))
            tokens_out += n * PART_OUTPUT_TOKENS
        chars += min(s * CHARS_PER_SECOND, budget) + len(SYSTEM) + 4000   # the whole-video call (from part notes when long)
        if settings.get("summary_check", True) and s * CHARS_PER_SECOND <= budget:
            chars += s * CHARS_PER_SECOND + len(CHECK_PROMPT) + 3000
            tokens_out += CHECK_OUTPUT_TOKENS
    tokens_in, tokens_out = chars // 4, tokens_out + OUTPUT_TOKENS * len(seconds)
    return {"videos": len(seconds), "tokens_in": tokens_in, "tokens_out": tokens_out,
            "cost": llm.estimate_cost(settings, "summarize", tokens_in, tokens_out), "uses": llm.describe(settings, "summarize"),
            "ready": llm.is_configured(settings, "summarize")}


def _estimate_tokens(videos: List[Dict[str, Any]], settings: Dict[str, Any], budget: int) -> Tuple[int, int, int, int]:
    import storage
    chars = with_transcript = in_parts = tokens_out = 0
    for v in videos:
        segments = storage.get_segments(v["video_id"])
        with_transcript += bool(segments)
        chars += len(build_prompt(v, segments, settings, [], budget)) + len(SYSTEM) + 2000
        made = storage.get_course(v["video_id"])
        saved_parts = bool(made and made.get("parts") and not any(p.get("pending") for p in made["parts"]))
        if segments and too_long(v, segments, budget) and not saved_parts:
            part_chars, part_tokens = _parts_cost(v, segments, budget)
            chars += part_chars
            tokens_out += part_tokens
            in_parts += 1
        text, sampled = fit_transcript(transcript_blocks(segments), budget)
        if segments and settings.get("summary_check", True) and not sampled and not saved_parts:   # check_summary's call
            chars += len(text) + len(CHECK_PROMPT) + 3000
            tokens_out += CHECK_OUTPUT_TOKENS
    return with_transcript, in_parts, chars // 4, OUTPUT_TOKENS * len(videos) + tokens_out


def estimate(video_ids: List[str]) -> Dict[str, Any]:
    """What a summary run would send: videos, approximate tokens and price."""
    import llm
    settings = llm.load_settings()
    budget = llm.context_chars(settings, "summarize", CHAR_BUDGET_REMOTE)
    videos = _videos(video_ids)
    with_transcript, in_parts, tokens_in, tokens_out = _estimate_tokens(videos, settings, budget)
    cost = llm.estimate_cost(settings, "summarize", tokens_in, tokens_out)
    uses = llm.describe(settings, "summarize")
    helper = llm.helper_for(settings, "summarize")
    cost_note = None
    if helper:
        helper_settings = dict(settings, tasks={**settings.get("tasks", {}), "summarize": helper})
        cloud_cost = llm.estimate_cost(helper_settings, "summarize", tokens_in, tokens_out)
        uses = f"{uses} + {llm.describe(helper_settings, 'summarize')}"
        if cost == 0.0 and cloud_cost is not None:
            cost = cloud_cost
            cost_note = "less if the local model keeps up"
        elif cloud_cost == 0.0 and cost is not None:
            cost_note = "less if the local model keeps up"
    out = {"videos": len(videos), "with_transcript": with_transcript, "in_parts": in_parts, "tokens_in": tokens_in, "tokens_out": tokens_out,
           "cost": cost, "uses": uses, "ready": llm.is_configured(settings, "summarize")}
    if cost_note:
        out["cost_note"] = cost_note
    return out


def run_summarize(video_ids: List[str], should_stop: Callable[[], bool] = lambda: False,
                  done_since: Optional[str] = None) -> bool:
    """
    Summarises the given videos (those with a transcript). Prints progress for the job log.
    done_since: skips videos summarised since then (see rater.run_rate).
    """
    import threading
    import llm
    import parallel
    import storage
    settings = llm.load_settings()
    videos = _videos(video_ids)
    if done_since:
        made = storage.summary_times()
        videos = [v for v in videos if made.get(v["video_id"], "") < done_since]
    print(f"Summarising {len(videos)} videos with {llm.describe(settings, 'summarize')} (in {settings.get('language') or 'English'}).")
    try:
        complete = llm.make_completer(settings, "summarize")
    except LLMError as e:
        print(f"Error: {e}")
        return False
    budget, model = llm.context_chars(settings, "summarize", CHAR_BUDGET_REMOTE), llm.model_for(settings, "summarize")
    if llm._RUN.get() is not None and videos:
        _, _, est_in, est_out = _estimate_tokens(videos, settings, budget)
        llm.set_run_estimate(llm.estimate_cost(settings, "summarize", est_in, est_out))

    helper = llm.helper_for(settings, "summarize")
    if not helper:
        done = failed = 0
        for n, v in enumerate(videos, 1):
            if should_stop():
                print("Stopped. Summaries so far are saved.")
                break
            try:
                summary = _summarize_one(v, complete, budget, model, settings)
            except llm.QuotaError as e:
                print(f"Error: {e}\n   Stopped with {len(videos) - n + 1} of {len(videos)} videos not summarised. "
                      "The summaries so far are saved; Retry carries on with the rest.")
                return False
            except LLMError as e:
                failed += 1
                print(f"   [{n}/{len(videos)}] Warning: {v['title'][:60]}: {e}")
                continue
            if summary is None:
                print(f"   [{n}/{len(videos)}] Skipped (no transcript yet: fetch details or transcribe it first): {v['title'][:60]}")
                continue
            done += 1
            print(f"   [{n}/{len(videos)}] {len(summary['minutes'])} topics, {len(summary['claims'])} claims: {v['title'][:60]}")
        print(f"Summarised {done} videos" + (f", {failed} failed" if failed else "") + ".")
        return failed == 0 or done > 0

    # Helper AI: two workers share the batch
    helper_settings = dict(settings, tasks={**settings.get("tasks", {}), "summarize": helper})
    try:
        helper_complete = llm.make_completer(helper_settings, "summarize")
    except LLMError as e:
        print(f"Error: {e}")
        return False
    helper_budget = llm.context_chars(helper_settings, "summarize", CHAR_BUDGET_REMOTE)
    helper_model = llm.model_for(helper_settings, "summarize")

    main_label = llm.describe(settings, "summarize")
    helper_label = llm.describe(helper_settings, "summarize")
    if helper_label == main_label:
        helper_label = f"{helper_label} (helper)"
    main_tag = llm.model_for(settings, "summarize")
    helper_tag = llm.model_for(helper_settings, "summarize")

    progress_lock = threading.Lock()
    progress = 0
    done = failed = 0
    worker_done = {main_label: 0, helper_label: 0}

    def _make_worker(comp, bgt, mdl, tag, label):
        def _worker(v):
            nonlocal progress, done
            summary = _summarize_one(v, comp, bgt, mdl, settings)
            if summary is None:
                with progress_lock:
                    progress += 1
                    n = progress
                    line = f"   [{n}/{len(videos)}] Skipped (no transcript yet: fetch details or transcribe it first): {v['title'][:60]}"
                parallel.safe_print(line)
                return
            with progress_lock:
                progress += 1
                n = progress
                done += 1
                worker_done[label] += 1
                line = f"   [{n}/{len(videos)}] {len(summary['minutes'])} topics, {len(summary['claims'])} claims: {v['title'][:60]} · {tag}"
            parallel.safe_print(line)
        return _worker

    def _on_error(worker_name, item, exc):
        nonlocal progress, failed
        with progress_lock:
            progress += 1
            n = progress
            failed += 1
            line = f"   [{n}/{len(videos)}] Warning: {item['title'][:60]}: {exc}"
        parallel.safe_print(line)

    workers = {
        main_label: _make_worker(complete, budget, model, main_tag, main_label),
        helper_label: _make_worker(helper_complete, helper_budget, helper_model, helper_tag, helper_label),
    }

    parallel.share(videos, workers, should_stop=should_stop, on_error=_on_error, retry_other=True)
    if should_stop():
        print("Stopped. Summaries so far are saved.")

    by_worker = ", ".join(f"{cnt} by {name}" for name, cnt in worker_done.items())
    print(f"Summarised {done} videos: {by_worker}." + (f", {failed} failed" if failed else "") + ".")
    return failed == 0 or done > 0


def related_moments(video_id: str, summary: Dict[str, Any], settings: Optional[Dict[str, Any]] = None,
                    embed_fn: Optional[Callable[[List[str]], List[List[float]]]] = None) -> Dict[int, List[Dict[str, Any]]]:
    """
    For each minute topic (by index), the best matching moments in other videos of the same library:
    {i: [{'video_id', 'title', 't', 'score'}]}. Empty without a meaning index.
    """
    import numpy as np
    import embedder
    import llm
    import retrieval
    import storage
    settings = settings or llm.load_settings()
    emb = embedder.embedder_for(settings)
    model = emb.model
    rows, mat = retrieval._matrix(model)
    minutes = summary.get("minutes") or []
    if not len(rows) or not minutes:
        return {}
    libs = storage.video_libraries()
    lib = libs.get(video_id, 1)
    keep = [i for i, r in enumerate(rows) if r["kind"] in ("transcript", "slide") and r["video_id"] != video_id
            and libs.get(r["video_id"], 1) == lib]
    if not keep:
        return {}
    texts = [f"{m['topic']}: {' '.join(m['notes'])}" for m in minutes]
    try:
        if embed_fn is None:
            embed_fn = emb.queries
        q = np.asarray(embed_fn(texts), dtype=np.float32)
    except Exception:
        return {}
    q /= np.linalg.norm(q, axis=1, keepdims=True) + 1e-12
    sims = q @ mat[keep].T
    titles = {v["video_id"]: v["title"] for v in storage.get_library()}
    out: Dict[int, List[Dict[str, Any]]] = {}
    for i, row in enumerate(sims):
        picked, videos_seen = [], set()
        for j in np.argsort(-row):
            if row[j] < MOMENT_MIN_SIM or len(picked) >= MOMENTS_PER_TOPIC:
                break
            r = rows[keep[j]]
            if r["video_id"] in videos_seen:
                continue
            videos_seen.add(r["video_id"])
            picked.append({"video_id": r["video_id"], "title": titles.get(r["video_id"], ""), "t": r["t"], "score": round(float(row[j]), 3)})
        if picked:
            out[i] = picked
    return out


OVERVIEW_PROMPT = """A long video has been split into the course parts below. Write, in {language}, a short overview for the learner:
- outcomes: 3 to 5 things the learner will be able to do after the whole course, at most 15 words each, starting with a verb.
- audience: who this course suits, one sentence of at most 25 words.
- prerequisites: 0 to 4 things to know before starting, at most 10 words each.
- outline: one paragraph (at most 4 sentences) on how the course moves from part to part.
{language_rule}
Use only what the parts say. Reply with JSON: {{"outcomes": ["<...>"], "audience": "<...>", "prerequisites": ["<...>"], "outline": "<...>"}}

Video: {title} ({channel})

Parts:
{parts}"""


def validate_overview(raw: Any) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise LLMError("The course overview was not a JSON object")
    items = lambda key, n: [_text(x, 150) for x in raw.get(key) or [] if isinstance(x, str) and _text(x, 150)][:n]
    out = {"outcomes": items("outcomes", 5), "audience": _text(raw.get("audience"), 250),
           "prerequisites": items("prerequisites", 4), "outline": _text(raw.get("outline"), 800)}
    if not out["outcomes"] and not out["outline"]:
        raise LLMError("The course overview had no outcomes or outline")
    return out


def course_overview(video: Dict[str, Any], parts: List[Dict[str, Any]], settings: Dict[str, Any],
                    complete: Callable[[str, str], str]) -> Dict[str, Any]:
    """One call over the written parts' titles, summaries and recaps (no transcript)."""
    lang = settings.get("language") or "English"
    lines = [f"{n}. {p.get('title') or 'Untitled'}: {p.get('summary') or ''} {p.get('recap') or ''}".strip()
             for n, p in enumerate(parts, 1) if not p.get("pending")]
    prompt = OVERVIEW_PROMPT.format(language=lang, language_rule=llm.language_rule(lang), title=video.get("title"),
                                    channel=video.get("channel"), parts="\n".join(lines))
    return validate_overview(parse_json(complete(SYSTEM, prompt)))


def run_course(video_ids: List[str], per_week: int, should_stop: Callable[[], bool] = lambda: False,
               daily_minutes: Optional[int] = None) -> bool:
    """
    Makes each video a course of `per_week` parts a week, or `daily_minutes` minutes a day when set. Parts already
    made (by a long summary or an earlier course) are reused without an AI call. Prints progress for the job log.
    """
    import llm
    import storage
    settings = llm.load_settings()
    complete = None
    ok = True
    for v in _videos(video_ids):
        if should_stop():
            print("Stopped. Courses so far are saved.")
            return False
        course = storage.get_course(v["video_id"])
        if not course or any(p.get("pending") for p in course["parts"]):
            segments = storage.get_segments(v["video_id"])
            if not segments:
                print(f"   Skipped (no transcript yet: fetch details or transcribe it first): {v['title'][:60]}")
                ok = False
                continue
            if not course:
                spans = split_parts(v.get("duration_seconds") or 0, segments, v.get("chapters") or [])
                course = {"parts": [{"start": start, "end": end, "pending": True} for start, end in spans]}
                storage.save_parts(v["video_id"], course["parts"], model=llm.model_for(settings, "summarize"))
                course = storage.get_course(v["video_id"])
            storage.set_course_pace(v["video_id"], per_week)
            print(f"   Splitting into parts: {v['title'][:60]}")

            def on_part(i, part):
                course["parts"][i] = part
                storage.save_parts(v["video_id"], course["parts"], model=llm.model_for(settings, "summarize"), keep_progress=True)

            try:
                complete = complete or llm.make_completer(settings, "summarize")
                with llm.video_context(v["video_id"]):
                    summarize_parts(v, segments, settings, complete,
                                    llm.context_chars(settings, "summarize", CHAR_BUDGET_REMOTE), should_stop,
                                    parts=course["parts"],
                                    on_part=on_part)
            except LLMError as e:
                print(f"Error: {e}")
                return False
        course = storage.get_course(v["video_id"])
        if not course.get("overview") and not any(p.get("pending") for p in course["parts"]):
            try:
                complete = complete or llm.make_completer(settings, "summarize")
                with llm.video_context(v["video_id"]):
                    storage.save_course_overview(v["video_id"], course_overview(v, course["parts"], settings, complete))
            except LLMError as e:
                print(f"Warning: no course overview ({e}); the parts are saved.")
        storage.set_course_pace(v["video_id"], per_week)
        if daily_minutes is not None:
            storage.set_course_daily(v["video_id"], daily_minutes)
        n = len(storage.get_course(v["video_id"])["parts"])
        print(f"   Course ready: {n} parts, {-(-n // per_week)} weeks at {per_week} a week: {v['title'][:60]}")
    return ok
