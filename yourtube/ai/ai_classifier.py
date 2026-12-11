"""
AI categorisation: an LLM proposes a category set from the library (seeded by the user's
preset categories), then suggests one category per video. Nothing here writes to the
library. Proposals and suggestions are reviewed and accepted in the dashboard.

Both functions take `complete(system, prompt) -> text` (see llm.make_completer), so any
provider, or a fake in tests, can drive them.
"""
import re
import unicodedata
from typing import Any, Callable, Dict, Iterable, List, Optional

from llm import LLMError, parse_json

FALLBACK_CATEGORY = "General / Other"
Complete = Callable[[str, str], str]

SAMPLE_LIMIT = 600   # titles shown to the model when proposing categories
BATCH_SIZE = 50
BATCH_CHARS = 60_000  # most text per suggestion batch (smaller for local models, see run_suggest)
DESC_CHARS = 300      # description characters shown per video
EXCERPT_CHARS = 1000  # opening transcript characters shown per video
LEFTOVER_MIN = 3

DISCOVER_SYSTEM = (
    "You organise a person's YouTube watch-later backlog into a small set of clear topic "
    "categories. Reply with JSON only."
)
ASSIGN_SYSTEM = (
    "You sort YouTube videos into a fixed list of categories using the title and channel. "
    "Reply with JSON only."
)


def _line(v: Dict[str, Any]) -> str:
    return f"{(v.get('title') or '').strip()} | {(v.get('channel') or '').strip()}"

def _flat(text: Any, limit: int) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "…"

def _item(i: int, v: Dict[str, Any]) -> str:
    """One numbered video for the suggest prompt: title | channel, plus summary, description and opening words if known."""
    lines = [f"{i}. {_line(v)}"]
    if v.get("summary"):
        lines.append(f"   Summary: {_flat(v['summary'], 400)}")
    if v.get("description"):
        lines.append(f"   Description: {_flat(v['description'], DESC_CHARS)}")
    if v.get("excerpt") and not v.get("summary"):
        lines.append(f"   Opening words: {_flat(v['excerpt'], EXCERPT_CHARS)}")
    return "\n".join(lines)

def _pack(videos: List[Dict[str, Any]], max_items: int, max_chars: int) -> List[List[Dict[str, Any]]]:
    """Splits videos into batches of at most max_items and roughly max_chars of prompt text each."""
    batches: List[List[Dict[str, Any]]] = []
    size = 0
    for v in videos:
        n = len(_item(0, v)) + 1
        if not batches or len(batches[-1]) >= max_items or (size + n > max_chars and batches[-1]):
            batches.append([])
            size = 0
        batches[-1].append(v)
        size += n
    return batches

def _sample(videos: List[Dict[str, Any]], limit: int) -> List[Dict[str, Any]]:
    if len(videos) <= limit:
        return videos
    step = len(videos) / limit
    return [videos[int(i * step)] for i in range(limit)]

# Names a model uses for a catch-all; "General / Other" always exists, so these are never proposed
_CATCH_ALL = {FALLBACK_CATEGORY.lower(), "uncategorized", "none", "other", "others", "misc", "miscellaneous", "general", "n/a"}

def _clean_name(name: Any) -> str:
    return " ".join(str(name or "").split())[:60]


def discover_categories(
    videos: List[Dict[str, Any]],
    complete: Complete,
    presets: Optional[List[str]] = None,
    taxonomy: Optional[Dict[str, List[str]]] = None,
    max_categories: int = 12,
    max_chars: int = 60_000,
    interests: str = "",
    only_new: bool = False,
    language: str = "",
) -> List[Dict[str, Any]]:
    """
    Proposes a category set: every preset kept verbatim, plus new categories the library needs, led by the
    user's learning interests (About you) when they are set. New names and descriptions are written in `language`
    (Settings → Language) when given; existing names stay as they are, and keywords stay in the titles' language
    because they are matched against the titles.
    max_chars caps the video list so the prompt and the reply fit the model's context (a local model
    with an 8k context cut its reply off at 317 videos). Returns [{'name', 'description', 'keywords', 'preset', 'existing'}].
    """
    presets = [p for p in (presets or []) if p and p != FALLBACK_CATEGORY]
    taxonomy = taxonomy or {}
    if not videos:
        raise LLMError("The library is empty. Sync a playlist first.")

    sample = _sample(videos, SAMPLE_LIMIT)
    while len(sample) > 20 and sum(len(_line(v)) + 1 for v in sample) > max_chars:
        sample = _sample(videos, int(len(sample) * 0.85))   # an even spread across the whole library, just fewer
    preset_text = "\n".join(f"- {p}" for p in presets) or "(none)"
    current = "\n".join(f"- {c}" for c in taxonomy if c not in presets) or "(none)"
    wants = (f"""The user's learning interests (from About you). Build the categories around these first: one category for
each topic they name that these videos cover, using their words where they fit:
{interests.strip()}

""" if (interests or "").strip() else "")
    if only_new:   # videos that fit none: only new categories, the existing set is not up for change
        wants += "These videos fit none of the existing categories. Propose only NEW categories for them; do not repeat existing ones.\n\n"
        task = (f"Categories that already exist (do not repeat or rename them):\n{current}\n\n"
                f"Propose at most {max_categories} NEW categories that together cover most of these videos.")
    else:
        task = (f"Categories in use now. Keep, rename, merge or drop them as the videos suggest:\n{current}\n\n"
                f"Propose at most {max_categories} categories in total, protected ones included, that together cover most of these videos.\n"
                "Add new categories only for topics that none of the existing ones cover. To keep an existing category, use its name exactly.")
    new_language = f"Write the names of new categories and every description in {language.strip()}.\n" if language.strip() else ""
    prompt = f"""{wants}Here are {len(sample)} videos (title | channel) from a library of {len(videos)}:

{chr(10).join(_line(v) for v in sample)}

Protected categories. Keep each one exactly as written; they already cover their topics, so do not propose another
category for the same topic (no near-copies such as "X Strategy" next to "X"):
{preset_text}

{task}
Each category is ONE topic (for example "Fitness", "Mental Health", "Personal Finance", "Podcasts"). Never join two topics in
one name with "&", "and" or a comma: "Health & Fitness" must be two categories. Never return a variant of an existing name.
Keep existing and protected category names exactly as written, in their own language (do not translate them or the user's interests).
{new_language}Do not include a catch-all such as "{FALLBACK_CATEGORY}"; it always exists.
For each category give a one-sentence description and 5-12 lowercase keywords or short phrases in the exact language and script of the matching video titles or channel names (do not translate keywords into another language).

Reply with JSON:
{{"categories": [{{"name": "...", "description": "...", "keywords": ["...", "..."]}}]}}"""

    reply = complete(DISCOVER_SYSTEM, prompt)
    try:
        data = parse_json(reply)
    except LLMError:
        data = None
    raw = data.get("categories") if isinstance(data, dict) else data
    if not isinstance(raw, list):
        cut = reply.count("{") > reply.count("}")
        raise LLMError("The model's reply was cut off before the end. Raise the context size (Settings, Ollama) or use a "
                       "model with a larger context." if cut else "The model's reply had no category list")

    out: Dict[str, Dict[str, Any]] = {}
    known = list(presets) + [t for t in taxonomy if t not in presets]
    for c in _one_topic(raw, keep=known):   # names in use stay whole; Split separates them
        if not isinstance(c, dict):
            continue
        name = _clean_name(c.get("name"))
        if not name or name.lower() in _CATCH_ALL:
            continue
        # A near-copy of a category that exists (or was just proposed) merges into it instead of duplicating it
        name = _same_topic(name, known + list(out)) or name
        kws = c.get("keywords") if isinstance(c.get("keywords"), list) else []
        kws = {str(k).strip().lower() for k in kws if str(k).strip()}
        if name in out:
            out[name]["keywords"] = sorted(set(out[name]["keywords"]) | kws)[:20]
            continue
        out[name] = {
            "name": name,
            "description": " ".join(str(c.get("description") or "").split())[:200],
            "keywords": sorted(kws)[:15],
        }
    for p in presets:  # the model must not drop a preset
        out.setdefault(p, {"name": p, "description": "", "keywords": []})
    for c in out.values():
        c["preset"] = c["name"] in presets
        c["existing"] = c["name"] in taxonomy
        # Keep the user's own keywords alongside the model's; "added" is what the proposal would change
        c["added"] = sorted(set(c["keywords"]) - set(taxonomy.get(c["name"], []))) if c["existing"] else []
        c["keywords"] = sorted(set(c["keywords"]) | set(taxonomy.get(c["name"], [])))
    if only_new:
        return [c for c in out.values() if not c["existing"] and not c["preset"]]
    return list(out.values())


_NAME_FILLER = {"and", "the", "of", "for", "a", "an", "to", "in", "on"}

def _name_words(name: str) -> set:
    norm = unicodedata.normalize("NFC", name).lower()
    return {w for w in re.findall(r"[^\s&,+/\-()\[\]\"':;.!?]+", norm) if w not in _NAME_FILLER}

def _stems(text: str) -> set:
    """A text's words without a trailing s, so "podcast" matches the topic "Podcasts"."""
    return {w.rstrip("s") for w in _name_words(text)}

_TOPIC_SEP = re.compile(r"\s*(?:&|,|\+|/|\band\b)\s*", re.IGNORECASE)

def _topics(name: str) -> List[set]:
    """The topics a name joins ("Health, Fitness & Wellness" -> health, fitness, wellness), each as its words."""
    return [w for w in (_name_words(part) for part in _TOPIC_SEP.split(name)) if w]

def _one_topic(cats: List[Any], keep: Iterable[str] = ()) -> List[Dict[str, Any]]:
    """
    Turns each proposed "A & B" into one category per topic (names in keep, and copies of them, stay whole):
    small models join topics even when told not to. A topic keeps the keywords that share a word with it, or all of
    them when none do; AI suggestions then sort the videos properly.
    """
    keep = list(keep)
    out: List[Dict[str, Any]] = []
    for c in cats:
        if not isinstance(c, dict):
            continue
        name = _clean_name(c.get("name"))
        parts = [p for p in _TOPIC_SEP.split(name) if _name_words(p)]
        if len(parts) < 2 or _same_topic(name, keep):
            out.append(c)
            continue
        kws = [str(k) for k in c.get("keywords") or [] if str(k).strip()] if isinstance(c.get("keywords"), list) else []
        for part in parts:
            out.append({**c, "name": part, "keywords": [k for k in kws if _stems(k) & _stems(part)] or kws})
    return out

def _same_topic(name: str, names: List[str]) -> Optional[str]:
    """The existing name this one duplicates: equal ignoring case, or naming the same topics, each pair sharing at
    least half its words ("Productivity and Career Growth" = "Productivity & Career"). A single topic never
    duplicates a combined name ("Fitness" stays apart from "Health, Fitness & Wellness"). The closest match wins."""
    for other in names:
        if other.lower() == name.lower():
            return other
    close = lambda a, b: len(a & b) / len(a | b) >= 0.5
    mine, words = _topics(name), _name_words(name)
    best, best_score = None, 0.0
    for other in names:
        theirs = _topics(other)
        if len(theirs) != len(mine) or not all(any(close(a, b) for b in theirs) for a in mine) \
                or not all(any(close(a, b) for a in mine) for b in theirs):
            continue
        ow = _name_words(other)
        score = len(words & ow) / len(words | ow)
        if score > best_score:
            best, best_score = other, score
    return best


def is_combined(name: str) -> bool:
    return len(_topics(name)) > 1

def separate_topics(names: List[str], taxonomy: Dict[str, List[str]]) -> List[Dict[str, Any]]:
    """
    One category per topic of the given combined categories, without duplicates: a topic that names a category being
    kept ("Podcasts" when it exists) or an earlier topic merges into it. Each new topic gets its name as a keyword plus
    the old keywords that share a word with it. Returns [{'name', 'keywords', 'from': [combined names], 'exists'}].
    """
    keep = [c for c in taxonomy if c not in names]
    out: Dict[str, Dict[str, Any]] = {}
    for name in names:
        for part in [p for p in _TOPIC_SEP.split(name) if _name_words(p)]:
            target = _same_topic(part, keep) or _same_topic(part, list(out)) or part
            entry = out.setdefault(target, {"name": target, "keywords": [], "from": [], "exists": target in taxonomy})
            mine = {k for k in taxonomy.get(name, []) if _stems(k) & _stems(part)}
            entry["keywords"] = sorted(set(entry["keywords"]) | mine | (set() if entry["exists"] else {part.lower()}))
            if name not in entry["from"]:
                entry["from"].append(name)
    return list(out.values())


def assign_categories(
    videos: List[Dict[str, Any]],
    categories: List[str],
    complete: Complete,
    notes: Optional[Dict[str, str]] = None,
    batch_size: int = BATCH_SIZE,
    log: Callable[[str], None] = print,
    max_chars: int = BATCH_CHARS,
    should_stop: Callable[[], bool] = lambda: False,
) -> Dict[str, Any]:
    """
    Suggests one category per video, in batches. Unknown answers fall back to the catch-all.
    Videos may carry 'summary', 'description' and 'excerpt' (see storage.ai_context) for better guesses.
    Returns {'suggestions': [{'video_id', 'category', 'confidence'}], 'failed_batches': n, 'stopped': bool}.
    """
    names = [c for c in categories if c and c != FALLBACK_CATEGORY]
    if not names:
        raise LLMError("There are no categories to sort into. Add some first.")
    notes = notes or {}
    by_lower = {c.lower(): c for c in names + [FALLBACK_CATEGORY]}
    cat_text = "\n".join(f"- {c}" + (f": {notes[c]}" if notes.get(c) else "") for c in names)
    cat_text += f"\n- {FALLBACK_CATEGORY}: anything that fits none of the above"

    suggestions: Dict[str, Dict[str, Any]] = {}
    failed = 0
    batches = _pack(videos, batch_size, max(2_000, max_chars - len(cat_text)))
    for n, batch in enumerate(batches, 1):
        if should_stop():
            break
        log(f"   Batch {n}/{len(batches)} ({len(batch)} videos)…")
        prompt = f"""Categories:
{cat_text}

Videos (number. title | channel, then a summary, description or opening words when known):
{chr(10).join(_item(i, v) for i, v in enumerate(batch, 1))}

Give every video exactly one category from the list, written exactly as listed, and your confidence from 0 to 1.
Judge by what the video is about (summary, description, opening words), not just title keywords.
Reply with JSON:
{{"items": [{{"i": 1, "category": "...", "confidence": 0.9}}]}}"""
        try:
            data = parse_json(complete(ASSIGN_SYSTEM, prompt))
        except LLMError as e:
            failed += 1
            log(f"   Warning: Batch {n} failed: {e}")
            continue
        items = data.get("items") if isinstance(data, dict) else data
        for it in items if isinstance(items, list) else []:
            if not isinstance(it, dict):
                continue
            try:
                idx = int(it.get("i")) - 1
            except (TypeError, ValueError):
                continue
            if not 0 <= idx < len(batch):
                continue
            category = by_lower.get(_clean_name(it.get("category")).lower(), FALLBACK_CATEGORY)
            try:
                confidence = max(0.0, min(1.0, float(it.get("confidence"))))
            except (TypeError, ValueError):
                confidence = None
            vid = batch[idx]["video_id"]
            suggestions[vid] = {"video_id": vid, "category": category, "confidence": confidence}
    if batches and failed == len(batches):
        raise LLMError("Every batch failed. Check the AI settings and try again.")
    return {"suggestions": list(suggestions.values()), "failed_batches": failed,
            "stopped": should_stop()}


# --- runners used by the CLI and the dashboard job ---------------------------

def run_suggest(scope: str = "unsorted", library: Optional[int] = None,
                should_stop: Callable[[], bool] = lambda: False) -> bool:
    """Category suggestions for one library, or (library=None) for each library with its own categories."""
    import storage
    libs = storage.video_libraries()
    wanted = sorted({libs.get(v["video_id"], 1) for v in storage.videos_for_ai(scope)}) if library is None else [int(library)]
    ok = True
    for lib in wanted or [1]:
        if should_stop():
            print("Stopped before the next library.")
            break
        ok = _suggest_library(scope, lib, libs, should_stop) and ok
    return ok


def _suggest_library(scope: str, library: int, libs: Dict[str, int],
                     should_stop: Callable[[], bool] = lambda: False) -> bool:
    """Asks the configured model for category suggestions and stores them for review."""
    import llm
    import storage
    from classifier import load_taxonomy

    settings = llm.for_library(llm.load_settings(), library)
    taxonomy = load_taxonomy(library=library)
    key = storage.taxonomy_key(taxonomy)
    videos = [v for v in storage.videos_for_ai(scope, no_match_key=key) if libs.get(v["video_id"], 1) == library]
    names = {l["id"]: l["name"] for l in storage.get_libraries()}
    print(f"AI suggestions for {names.get(library, 'library')} with {llm.describe(settings, 'categorize')}")
    if not videos:
        print("   Nothing to sort: every unsorted video has a suggestion waiting, was set by hand, "
              "or fits none of the current categories.")
        return True
    if not taxonomy:
        print("   This library has no categories yet. Add some, or use Propose categories with AI first.")
        return True
    context = storage.ai_context([v['video_id'] for v in videos], EXCERPT_CHARS)
    if settings.get("use_descriptions", True) is False:
        for c in context.values():
            c.pop("description", None)
    videos = [{**v, **context.get(v['video_id'], {})} for v in videos]
    known = sum(1 for v in videos if v.get("summary") or v.get("description") or v.get("excerpt"))
    try:
        complete = llm.make_completer(settings, "categorize")
        print(f"   Sorting {len(videos)} videos into {len(taxonomy)} categories"
              + (f"; {known} with a summary, description or transcript" if known else "; titles only (fetch details for better results)") + "…")
        result = assign_categories(videos, list(taxonomy), complete, notes=settings.get("category_notes"),
                                   should_stop=should_stop,
                                   max_chars=min(BATCH_CHARS, llm.context_chars(settings, "categorize")))
    except LLMError as e:
        print(f"Error: {e}")
        return False
    model = llm.model_for(settings, "categorize")
    include_locked = scope.startswith("category:")
    stored = storage.save_suggestions(result["suggestions"], model=model, include_locked=include_locked)
    # unsorted videos the AI kept unsorted: remembered, so Sort doesn't offer them again until the categories change
    unsorted = {v["video_id"] for v in videos if v.get("category") in (FALLBACK_CATEGORY, "Uncategorized")}
    no_match = [s["video_id"] for s in result["suggestions"]
                if s["video_id"] in unsorted and s["category"] in (FALLBACK_CATEGORY, "Uncategorized")]
    storage.mark_no_match(no_match, key)
    same = len(result["suggestions"]) - stored - len(no_match)
    print(f"{stored} suggestion{'' if stored == 1 else 's'} ready for review"
          + (f", {same} already in the suggested category" if same else "")
          + (f", {result['failed_batches']} batches failed" if result["failed_batches"] else "") + ".")
    if result["stopped"]:
        print(f"Stopped. {stored} suggestions so far are saved.")
        return True
    if no_match:
        print(f"   {len(no_match)} video{'' if len(no_match) == 1 else 's'} fit none of your {len(taxonomy)} categories "
              f"and stay in {FALLBACK_CATEGORY}.")
    if scope == "unsorted" and len(no_match) >= LEFTOVER_MIN and not should_stop():
        print("   Asking the AI for new categories for them…")
        leftover_videos = [v for v in videos if v["video_id"] in set(no_match)]
        try:
            budget = max(3_000, llm.context_chars(settings, "categorize") - 4_000)
            cats = discover_categories(leftover_videos, complete, presets=settings.get("presets"),
                                       taxonomy=taxonomy, interests=settings.get("interests") or "",
                                       only_new=True, max_categories=5, max_chars=budget,
                                       language=settings.get("language") or "")
            if cats and not should_stop():
                settings = llm.load_settings()
                llm.set_library_settings(settings, library,
                                         proposal={"categories": cats, "model": llm.describe(settings, "categorize"),
                                                   "for_videos": len(no_match)})
                llm.save_settings(settings)
                print(f"   Proposed {len(cats)} new categories. Review them on the Categories page.")
        except LLMError as e:
            print(f"Warning: Could not propose categories for the videos that fit none: {e}")
    if stored:
        print("   Nothing changes until you accept them (Library → AI suggestions).")
    return True


def run_discover(max_categories: int = 12, library: Optional[int] = None,
                 should_stop: Callable[[], bool] = lambda: False) -> bool:
    """Asks the configured model to propose a category set for one library and stores it for review."""
    import llm
    import storage
    from classifier import load_taxonomy

    library = int(library or 1)
    settings = llm.for_library(llm.load_settings(), library)
    everything = [v for v in storage.get_library() if v["library"] == library]
    videos = [v for v in everything if v.get("status") not in storage.DONE_STATUSES] or everything
    print(f"Proposing categories with {llm.describe(settings, 'categorize')} from {len(videos)} videos…")
    if should_stop():
        print("Stopped before asking the model.")
        return False
    try:
        complete = llm.make_completer(settings, "categorize")
        # Leave room for the instructions and a reply of ~12 categories with keywords
        budget = max(3_000, llm.context_chars(settings, "categorize") - 4_000)
        cats = discover_categories(videos, complete, presets=settings.get("presets"), taxonomy=load_taxonomy(library=library),
                                   max_categories=max_categories, max_chars=budget, interests=settings.get("interests") or "",
                                   language=settings.get("language") or "")
    except LLMError as e:
        print(f"Error: {e}")
        return False
    if should_stop():   # the call itself can't be interrupted; don't save what the user stopped
        print("Stopped. The proposal was discarded.")
        return False
    settings = llm.load_settings()  # re-read: the user may have saved settings meanwhile
    llm.set_library_settings(settings, library, proposal={"categories": cats, "model": llm.describe(settings, "categorize")})
    llm.save_settings(settings)
    print(f"Proposed {len(cats)} categories. Review them on the Categories page.")
    return True
