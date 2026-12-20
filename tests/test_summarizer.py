import contextlib
import io
import json
import unittest
from unittest import mock

import embedder
import llm
import storage
import summarizer
from llm import LLMError
from tests.helpers import playlist, video

GOOD = {
    "tldr": "LoRA trains small adapters.",
    "minutes": [{"t": "4:05", "topic": "Adapters", "notes": ["Only two small matrices train", "", 3]},
                {"t": "0:30", "topic": "Intro to fine-tuning", "notes": ["Why full tuning is costly"]},
                {"t": "99:00", "topic": "Past the end", "notes": ["x"]}, {"t": "soon", "topic": "No time"}],
    "claims": [{"t": "4:10", "kind": "number", "text": "A 70B model fits on one GPU"}, {"t": "1:00", "kind": "rumour", "text": "Most teams use QLoRA"},
               {"t": "2:00", "kind": "quote", "text": ""}],
    "quiz": [{"q": "What does LoRA freeze?", "a": "The base weights", "t": "4:05"}, {"q": "No answer"}],
    "takeaways": ["Start with QLoRA", 5, ""],
    "learn_more": {"related": [{"video_id": "c1", "relation": "deeper", "why": "More math"},
                               {"video_id": "zz", "relation": "deeper", "why": "not offered"},
                               {"video_id": "c1", "relation": "prerequisite", "why": "duplicate"},
                               {"video_id": "c2", "relation": "odd", "why": "x"}],
                   "searches": [{"query": "LoRA rank choice", "why": "Not covered"}, {"query": ""}]},
}


class ValidateTest(unittest.TestCase):
    def test_cleans_times_kinds_candidates_and_limits(self):
        s = summarizer.validate(GOOD, 600, ["c1", "c2"])
        self.assertEqual([(m["t"], m["topic"]) for m in s["minutes"]], [(30, "Intro to fine-tuning"), (245, "Adapters")])
        self.assertEqual(s["minutes"][1]["notes"], ["Only two small matrices train"])
        self.assertEqual([(c["t"], c["kind"]) for c in s["claims"]], [(60, "claim"), (250, "number")])   # unknown kind → claim
        self.assertEqual(s["quiz"], [{"q": "What does LoRA freeze?", "a": "The base weights", "t": 245}])
        self.assertEqual(s["takeaways"], ["Start with QLoRA"])
        self.assertEqual(s["learn_more"]["related"], [{"video_id": "c1", "relation": "deeper", "why": "More math"},
                                                      {"video_id": "c2", "relation": "same_topic", "why": "x"}])
        self.assertEqual(s["learn_more"]["searches"], [{"query": "LoRA rank choice", "why": "Not covered"}])
        many = {**GOOD, "minutes": [{"t": f"{i}:00", "topic": f"T{i}"} for i in range(1, 15)]}
        self.assertEqual(len(summarizer.validate(many, 3600, [])["minutes"]), summarizer.LIMITS["minutes"])

    def test_no_usable_minutes_is_an_error(self):
        with self.assertRaises(LLMError):
            summarizer.validate({"tldr": "x", "minutes": [{"t": "nope", "topic": "a"}]}, 600, [])
        with self.assertRaises(LLMError):
            summarizer.validate([], 600, [])


class PromptTest(unittest.TestCase):
    def test_video_specific_content_follows_fixed_instructions(self):
        first = summarizer.build_prompt(video("one", "First"), [], {"language": "English"}, [])
        second = summarizer.build_prompt(video("two", "Second"), [], {"language": "English"}, [])
        self.assertGreaterEqual(len(first), 1500)
        self.assertEqual(first[:1500], second[:1500])

    def test_language_rule_in_main_and_part_prompts(self):
        rule = llm.language_rule("Hindi")
        prompt = summarizer.build_prompt(video("one", "First"), [], {"language": "Hindi"}, [])
        self.assertIn(rule, prompt)
        part_prompt = summarizer._part_prompt(
            video("one", "First"), [{"start": 0, "text": "hello"}], [[0, 60]], 1,
            {"language": "Hindi"}, 1000)
        self.assertIn(rule, part_prompt)


class EstimatePartsTest(unittest.TestCase):
    def _estimate(self, saved_parts=None):
        import llm
        long_video = video("estimate-long", "Long video", duration=3 * 3600)
        segments = [{"start": i * 10, "text": "a" * 40} for i in range(1080)]
        settings = {"provider": "anthropic", "providers": {"anthropic": {"model": "test", "api_key": "key"}}}
        with mock.patch("summarizer._videos", return_value=[long_video]), \
             mock.patch("storage.get_segments", return_value=segments), \
             mock.patch("storage.get_course", return_value=saved_parts), \
             mock.patch("llm.load_settings", return_value=settings), \
             mock.patch("llm.context_chars", return_value=20_000), \
             mock.patch("llm.estimate_cost", return_value=1.0), \
             mock.patch("llm.describe", return_value="Cloud"), \
             mock.patch("llm.helper_for", return_value=None), \
             mock.patch("llm.is_configured", return_value=True):
            return summarizer.estimate(["estimate-long"]), long_video, segments

    def test_long_transcript_counts_part_calls(self):
        estimate, v, segments = self._estimate()
        self.assertEqual(estimate["in_parts"], 1)
        self.assertEqual(estimate["tokens_out"], summarizer.OUTPUT_TOKENS + len(
            summarizer.split_parts(v["duration_seconds"], segments, v.get("chapters") or [])) * summarizer.PART_OUTPUT_TOKENS)
        one_call_chars = len(summarizer.build_prompt(v, segments, {"language": "English"}, [], 20_000)) + len(summarizer.SYSTEM) + 2000
        self.assertGreater(estimate["tokens_in"], one_call_chars // 4)

    def test_saved_course_parts_are_reused_in_estimate(self):
        estimate, _, _ = self._estimate({"parts": [{"start": 0, "end": 1}]})
        self.assertEqual(estimate["in_parts"], 0)
        self.assertEqual(estimate["tokens_out"], summarizer.OUTPUT_TOKENS)

    def test_length_estimate_counts_part_calls(self):
        import llm
        settings = {"provider": "anthropic", "providers": {"anthropic": {"model": "test", "api_key": "key"}}}
        with mock.patch("llm.context_chars", return_value=20_000), \
             mock.patch("llm.estimate_cost", return_value=1.0), \
             mock.patch("llm.describe", return_value="Cloud"), \
             mock.patch("llm.is_configured", return_value=True):
            long = summarizer.estimate_by_length([3 * 3600], settings)
            short = summarizer.estimate_by_length([600], settings)
        self.assertGreater(long["tokens_out"], summarizer.OUTPUT_TOKENS)
        plain_diff = (min(3 * 3600 * summarizer.CHARS_PER_SECOND, 20_000) -
                      min(600 * summarizer.CHARS_PER_SECOND, 20_000)) // 4
        self.assertGreater(long["tokens_in"] - short["tokens_in"], plain_diff)


class CheckTest(unittest.TestCase):
    SEGS = [{"start": 0, "text": "an outro should not be just like share subscribe"}, {"start": 30, "text": "write titles first"}]

    def summary(self):
        return summarizer.validate({"tldr": "t", "minutes": [{"t": 0, "topic": "Outro", "notes": ["Outro: only like share subscribe", "keep it short"]}],
                                    "claims": [{"t": 0, "text": "Outro should only be CTAs"}, {"t": 30, "text": "Titles come last"}],
                                    "quiz": [{"q": "Outro?", "a": "Just CTAs", "t": 0}], "takeaways": ["Write titles first"]}, 60, [])

    def test_fix_drop_and_missed_are_applied(self):
        reply = {"items": [{"n": 1, "verdict": "fix", "text": "Outro: not just like, share, subscribe"}, {"n": 2, "verdict": "ok"},
                           {"n": 3, "verdict": "fix", "text": "Outro should not be only CTAs"}, {"n": 4, "verdict": "drop"},
                           {"n": 5, "verdict": "fix", "text": "More than CTAs"}, {"n": 6, "verdict": "fix"}, {"n": 99, "verdict": "drop"}],
                 "missed": ["Write when your energy is high", "Write titles first"]}
        out = summarizer.apply_check(self.summary(), reply)
        self.assertEqual(out["minutes"][0]["notes"], ["Outro: not just like, share, subscribe", "keep it short"])
        self.assertEqual([c["text"] for c in out["claims"]], ["Outro should not be only CTAs"])
        self.assertEqual(out["quiz"][0]["a"], "More than CTAs")
        self.assertEqual(out["takeaways"], ["Write titles first", "Write when your energy is high"])
        self.assertEqual(out["checked"], {"fixed": 3, "dropped": 1, "added": 1})

    def test_summarize_video_checks_and_keeps_summary_when_check_fails(self):
        v = {"video_id": "v", "title": "Scripting", "duration_seconds": 60}
        good = json.dumps({"tldr": "t", "minutes": [{"t": 0, "topic": "Outro", "notes": ["n"]}]})
        replies = iter([good, json.dumps({"items": [{"n": 1, "verdict": "drop"}], "missed": []})])
        s = summarizer.summarize_video(v, self.SEGS, {}, lambda sy, p: next(replies), [], budget=10 ** 6)
        self.assertEqual((s["minutes"][0]["notes"], s["checked"]["dropped"]), ([], 1))
        replies = iter([good, "not json"])
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            s = summarizer.summarize_video(v, self.SEGS, {}, lambda sy, p: next(replies), [], budget=10 ** 6)
        self.assertEqual((s["minutes"][0]["notes"], "checked" in s), (["n"], False))
        self.assertIn("Warning:", out.getvalue())
        calls = []
        summarizer.summarize_video(v, self.SEGS, {"summary_check": False}, lambda sy, p: calls.append(p) or good, [], budget=10 ** 6)
        self.assertEqual(len(calls), 1)

    def test_sampled_transcript_is_not_checked(self):
        calls = []
        s = summarizer.check_summary({"title": "x"}, self.summary(), self.SEGS * 200, {}, lambda sy, p: calls.append(p), budget=200)
        self.assertEqual((calls, "checked" in s), ([], False))

    def test_prompt_keeps_negations_and_coverage(self):
        p = str(summarizer.build_prompt({"title": "t", "duration_seconds": 60}, self.SEGS, {}, []))
        self.assertIn("Keep negations", p)
        self.assertIn("Cover the whole video", p)


class StorageAndRunTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        storage.save_playlist(playlist("PLS"), [video("s1", "LoRA explained", duration=600), video("s2", "Graph databases", duration=600),
                                                video("s3", "No transcript", duration=600)])
        storage.save_details("s1", {"status": "done", "segments": [{"start": 30, "text": "fine tuning is costly"},
                                                                    {"start": 245, "text": "lora trains small adapter matrices"}]})
        storage.save_details("s2", {"status": "done", "segments": [{"start": 10, "text": "small adapter matrices also appear in graph models"}]})

    def test_save_get_and_search(self):
        storage.save_summary("s1", summarizer.validate(GOOD, 600, []), model="m")
        s = storage.get_summary("s1")
        self.assertEqual((s["tldr"], s["minutes"][1]["topic"], s["model"]), ("LoRA trains small adapters.", "Adapters", "m"))
        hit = storage.search("70B model fits")["results"][0]
        self.assertEqual((hit["video_id"], hit["hits"][0]["kind"], hit["hits"][0]["t"]), ("s1", "summary", 250))
        self.assertIsNone(storage.get_summary("s3"))

    def test_run_summarizes_skips_missing_transcripts_and_stops(self):
        reply = json.dumps({**GOOD, "learn_more": {"related": [{"video_id": "s2", "relation": "deeper", "why": "w"}]}})
        out = io.StringIO()
        with mock.patch("llm.make_completer", return_value=lambda s, p: reply), \
             mock.patch("summarizer.candidates", return_value=[{"video_id": "s2", "title": "Graph databases", "channel": "", "about": ""}]), \
             contextlib.redirect_stdout(out):
            self.assertTrue(summarizer.run_summarize(["s1", "s3"]))
            self.assertIn("no transcript yet", out.getvalue())
            self.assertEqual(storage.get_summary("s1")["learn_more"]["related"][0]["video_id"], "s2")
            calls = []
            with mock.patch("summarizer.summarize_video", side_effect=lambda *a: calls.append(1)):
                summarizer.run_summarize(["s1"], should_stop=lambda: True)
            self.assertEqual(calls, [])

    def test_related_moments_find_other_videos(self):
        groups = [("lora", "adapter", "adapters", "matrices", "small"), ("graph", "database"), ("costly", "fine", "tuning")]
        vec = lambda t: [sum(w in g for w in t.lower().replace(":", " ").split()) + 0.01 for g in groups]
        with contextlib.redirect_stdout(io.StringIO()):
            embedder.run_embed(embed_fn=lambda texts: [vec(t) for t in texts])
        summary = {"minutes": [{"t": 245, "topic": "Adapters", "notes": ["small adapter matrices"]}]}
        with mock.patch("embedder.model_name", return_value=embedder.DEFAULT_MODEL):
            m = summarizer.related_moments("s1", summary, embed_fn=lambda texts: [vec(t) for t in texts])
        found = [(x["video_id"], x["t"]) for x in m[0]]
        self.assertIn(("s2", 10), found)                                                  # the other video's moment
        self.assertNotIn("s1", [v for v, _ in found])                                     # never the video itself
        self.assertLessEqual(len(found), summarizer.MOMENTS_PER_TOPIC)
        self.assertEqual(summarizer.related_moments("s1", {"minutes": []}), {})


class EndpointTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import threading
        from http.server import ThreadingHTTPServer
        import dashboard
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), dashboard.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def call(self, path, body=None):
        import urllib.error
        import urllib.request
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"X-YTKB": "1", "Content-Type": "application/json"} if body is not None else {},
                                     method="GET" if body is None else "POST")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.loads(e.read() or b"{}")

    def test_summarize_endpoints(self):
        for bad in (None, [], [1], ["a"] * 51):
            self.assertEqual(self.call("/api/summarize", {"ids": bad})[0], 400, bad)
        with mock.patch("llm.is_configured", return_value=True), mock.patch("dashboard.JOB.start", return_value={"id": 9, "position": 0}) as start:
            code, r = self.call("/api/summarize", {"ids": ["s1"]})
        self.assertEqual((code, r["position"], start.call_args[0][0]), (200, 0, "summarize"))
        self.assertEqual(self.call("/api/summary?id=nope"), (200, {"summary": None, "moments": {}}))
        with mock.patch("storage.get_summary", return_value={"tldr": "x"}), mock.patch("summarizer.related_moments", return_value={"0": []}) as rel:
            self.assertEqual(self.call("/api/summary?id=s1&moments=0")[1]["moments"], {})
            rel.assert_not_called()
            self.assertEqual(self.call("/api/summary?id=s1")[1]["moments"], {"0": []})


class HelperSummarizeTest(unittest.TestCase):
    def setUp(self):
        import time
        import llm
        self.time = time
        self.reply = json.dumps({
            **GOOD,
            "claims": [{"t": "4:10", "kind": "number", "text": "Helper separate test statement"}],
        })
        storage.save_playlist(playlist("PLSH"), [video(f"hs{i}", f"Sum Video {i}", duration=600) for i in range(1, 6)])
        for i in range(1, 6):
            storage.save_details(f"hs{i}", {"status": "done", "segments": [{"start": 10, "text": f"topic line {i}"}]})
        s = llm.load_settings()
        s.update(provider="ollama", tasks={"summarize": None}, helpers={"summarize": "anthropic"})
        s["providers"]["ollama"]["model"] = "qwen3.5:4b"
        s["providers"]["anthropic"] = {"model": "claude-haiku-5-5", "api_key": "fake-key", "base_url": ""}
        llm.save_settings(s)

    def tearDown(self):
        import llm
        with storage.get_connection() as conn:
            conn.execute("DELETE FROM search_docs WHERE video_id LIKE 'hs%'")
            conn.execute("DELETE FROM video_summaries WHERE video_id LIKE 'hs%'")
            conn.execute("DELETE FROM videos WHERE video_id LIKE 'hs%'")
        s = llm.load_settings()
        s["provider"] = "none"
        s.get("helpers", {}).pop("summarize", None)
        llm.save_settings(s)

    def test_summarizes_with_two_completers_one_slow_and_counts_line_per_worker(self):
        import llm

        def fake_make_completer(settings, task=None):
            provider = llm.provider_for(settings, task)
            if provider == "anthropic":
                def slow_call(system, prompt):
                    self.time.sleep(0.04)
                    return self.reply
                return slow_call
            else:
                def fast_call(system, prompt):
                    self.time.sleep(0.005)
                    return self.reply
                return fast_call

        out = io.StringIO()
        with mock.patch("llm.make_completer", side_effect=fake_make_completer), \
             mock.patch("summarizer.candidates", return_value=[]), \
             contextlib.redirect_stdout(out):
            ok = summarizer.run_summarize([f"hs{i}" for i in range(1, 5)])

        self.assertTrue(ok)
        output = out.getvalue()
        # All 4 videos summarised
        for i in range(1, 5):
            self.assertIsNotNone(storage.get_summary(f"hs{i}"))

        # Both workers did some
        models = {storage.get_summary(f"hs{i}")["model"] for i in range(1, 5)}
        self.assertIn("qwen3.5:4b", models)
        self.assertIn("claude-haiku-5-5", models)

        # Worker tags in progress lines
        self.assertIn("· qwen3.5:4b", output)
        self.assertIn("· claude-haiku-5-5", output)

        # Summary line per worker
        self.assertIn("Summarised 4 videos: ", output)
        self.assertIn("by Local: Ollama · qwen3.5:4b", output)
        self.assertIn("by Claude (Anthropic) · claude-haiku-5-5", output)

    def test_helper_stop_halts_both(self):
        stop_flag = False

        def fake_make_completer(settings, task=None):
            def call(system, prompt):
                nonlocal stop_flag
                stop_flag = True
                self.time.sleep(0.02)
                return self.reply
            return call

        out = io.StringIO()
        with mock.patch("llm.make_completer", side_effect=fake_make_completer), \
             mock.patch("summarizer.candidates", return_value=[]), \
             contextlib.redirect_stdout(out):
            summarizer.run_summarize([f"hs{i}" for i in range(1, 5)], should_stop=lambda: stop_flag)

        self.assertIn("Stopped. Summaries so far are saved.", out.getvalue())
        summarized = [storage.get_summary(f"hs{i}") for i in range(1, 5) if storage.get_summary(f"hs{i}")]
        self.assertLess(len(summarized), 4)

    def test_three_errors_in_a_row_stops_one_worker_and_other_finishes(self):
        import llm

        def fake_make_completer(settings, task=None):
            provider = llm.provider_for(settings, task)
            if provider == "ollama":
                def failing_call(system, prompt):
                    self.time.sleep(0.005)
                    raise LLMError("ollama down")
                return failing_call
            else:
                def healthy_call(system, prompt):
                    self.time.sleep(0.01)
                    return self.reply
                return healthy_call

        out = io.StringIO()
        with mock.patch("llm.make_completer", side_effect=fake_make_completer), \
             mock.patch("summarizer.candidates", return_value=[]), \
             contextlib.redirect_stdout(out):
            ok = summarizer.run_summarize([f"hs{i}" for i in range(1, 6)])

        self.assertTrue(ok)
        output = out.getvalue()
        # the videos ollama failed go to claude
        self.assertIn("Summarised 5 videos: 0 by Local: Ollama · qwen3.5:4b, 5 by Claude (Anthropic) · claude-haiku-5-5.", output)
        self.assertNotIn("3 failed", output)

    def test_estimate_with_helper(self):
        est = summarizer.estimate(["hs1", "hs2"])
        self.assertEqual(est["videos"], 2)
        self.assertIn("Ollama", est["uses"])
        self.assertIn("Claude", est["uses"])
        self.assertEqual(est["cost_note"], "less if the local model keeps up")


if __name__ == "__main__":
    unittest.main()
