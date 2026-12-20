import contextlib
import io
import json
import random
import unittest
from unittest import mock

import accuracy
import llm
import storage
from tests.helpers import playlist, video
from tests.test_summarizer import EndpointTest as _Endpoint

SUMMARY = {"model": "m", "tldr": "T", "minutes": [{"t": 0, "topic": "a", "notes": ["x"]}, {"t": 30, "topic": "b", "notes": []}],
           "claims": [{"t": 10, "text": "c"}], "takeaways": ["k"], "quiz": [{"q": "q?", "a": "a", "t": 12}]}


def gemini_reply(verdicts, usage=True):
    body = {"candidates": [{"content": {"parts": [{"text": json.dumps({
        "statements": [{"n": i, "verdict": v, "time_ok": True, "actual_time": "0:10", "evidence": "e"} for i, v in enumerate(verdicts, 1)],
        "missed": ["m1"], "overall": 7, "comment": "ok"})}]}}]}
    if usage:
        body["usageMetadata"] = {"promptTokenCount": 1000, "candidatesTokenCount": 100}
    return body


class StatementsTest(unittest.TestCase):
    def test_statements_and_pick(self):
        v = {"rating": {"model": "r", "reason": "Good", "miss": "the demo", "minutes": [{"t": 5, "topic": "p", "notes": []}]}}
        st = accuracy.statements_of(v, SUMMARY)
        kinds = [x["kind"] for x in st]
        self.assertEqual(kinds.count("minute"), 2)   # the rating's minutes only without a summary
        self.assertIn("you'd miss", kinds)
        p = accuracy.pick(st, 5, random.Random(1))
        self.assertEqual((p[0]["kind"], len(p), len({x["kind"] for x in p})), ("tldr", 5, 5))
        self.assertEqual(len(accuracy.pick(st, 50, random.Random(1))), len(st))
        self.assertEqual(accuracy.statements_of({"rating": None}, None), [])

    def test_score(self):
        s = accuracy.score([{"verdict": "correct", "t": 5, "time_ok": True}, {"verdict": "partly", "t": 9, "time_ok": False},
                            {"verdict": "wrong", "t": None, "time_ok": None}, {"verdict": None}])
        self.assertEqual((s["score"], s["correct"], s["partly"], s["wrong"], s["timed"], s["times_ok"]), (50, 1, 1, 1, 2, 1))
        self.assertIsNone(accuracy.score([])["score"])

    def test_judges_fall_back_to_the_set_up_gemini_model(self):
        self.assertEqual(accuracy.judges({"providers": {"gemini": {"model": "g-flash"}}}), [accuracy.DEFAULT_JUDGE, "g-flash"])
        self.assertEqual(accuracy.judges({"accuracy_model": "g-flash", "providers": {"gemini": {"model": "g-flash"}}}), ["g-flash"])


class RunTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        storage.save_playlist(playlist("PLACC"), [video("acc1", "Short talk", duration=300), video("acc2", "Long talk", duration=3600)])
        storage.save_summary("acc1", SUMMARY, model="small-model")

    @classmethod
    def tearDownClass(cls):   # other modules' meaning-index tests share this database and expect only their own videos
        storage.remove_playlist("PLACC")

    def test_run_saves_and_lists_and_falls_back_on_quota(self):
        calls = []

        def post(url, body, headers, timeout=None):
            calls.append(url)
            if "pro" in url:
                raise llm.QuotaError("daily limit")
            self.assertEqual(body["contents"][0]["parts"][0]["file_data"]["file_uri"], "https://www.youtube.com/watch?v=acc1")
            return gemini_reply(["correct", "partly", "wrong", "correct", "not_in_video"])
        settings = {"providers": {"gemini": {"model": "gemini-flash", "api_key": "k"}}}
        out = io.StringIO()
        with mock.patch("llm.load_settings", return_value=settings), mock.patch("llm._api_key", return_value="k"), \
             mock.patch("llm._post_json", side_effect=post), mock.patch("llm.record_usage") as usage, contextlib.redirect_stdout(out):
            self.assertTrue(accuracy.run_check(["acc1", "nope"], seed=1))
        self.assertEqual(len(calls), 2)
        self.assertIn("no quota left today", out.getvalue())
        self.assertEqual(usage.call_args[0][:5], ("accuracy", "gemini", "gemini-flash", 1000, 100))
        got = storage.list_accuracy("acc1")["latest"]["acc1"]
        self.assertEqual((got["score"], got["judge"], got["judged_model"]), (50, "gemini-flash", "small-model"))
        self.assertEqual(got["result"]["statements"][0]["evidence"], "e")
        self.assertIn({"model": "small-model", "videos": 1, "score": 50}, storage.list_accuracy()["models"])

    def test_own_budget_used_up_does_not_try_the_next_model(self):
        calls = []

        def post(url, body, headers, timeout=None):
            calls.append(url)
            raise llm.QuotaError("Today's cloud AI budget of $1.00 is used up.")
        settings = {"providers": {"gemini": {"model": "gemini-flash", "api_key": "k"}}}
        with mock.patch("llm._api_key", return_value="k"), mock.patch("llm._post_json", side_effect=post):
            with self.assertRaises(llm.QuotaError):
                accuracy.check_video(next(v for v in storage.get_library() if v["video_id"] == "acc1"), settings, random.Random(1))
        self.assertEqual(len(calls), 1)

    def test_no_key_and_random_pick(self):
        out = io.StringIO()
        with mock.patch("llm.load_settings", return_value={}), mock.patch("llm._api_key", return_value=""), contextlib.redirect_stdout(out):
            self.assertFalse(accuracy.run_check(["acc1"]))
        self.assertIn("Error:", out.getvalue())
        self.assertIn("acc1", accuracy.random_ids(10))
        self.assertNotIn("acc2", accuracy.random_ids(10))   # too long and not summarised


class AccuracyEndpointTest(_Endpoint):
    def test_summarize_endpoints(self):   # inherited test belongs to test_summarizer
        pass

    def test_accuracy_endpoints(self):
        for bad in ({}, {"ids": []}, {"ids": ["a"] * 11}, {"ids": [1]}, {"random": 0}, {"random": True}):
            self.assertEqual(self.call("/api/accuracy", bad)[0], 400, bad)
        with mock.patch("llm._api_key", return_value=""):
            self.assertEqual(self.call("/api/accuracy", {"ids": ["acc1"]})[0], 400)
        with mock.patch("llm._api_key", return_value="k"), mock.patch("llm.load_settings", return_value={"local_only": True}):
            self.assertIn("local AI", self.call("/api/accuracy", {"ids": ["acc1"]})[1]["error"])
        with mock.patch("llm._api_key", return_value="k"), mock.patch("dashboard.JOB.start", return_value={"id": 9, "position": 0}) as start:
            code, r = self.call("/api/accuracy", {"ids": ["acc1"]})
        self.assertEqual((code, start.call_args[0][0]), (200, "accuracy"))
        code, est = self.call("/api/accuracy/estimate", {"ids": ["acc1"]})
        self.assertEqual((code, est["videos"], est["ids"]), (200, 1, ["acc1"]))
        code, r = self.call("/api/accuracy?id=nope")
        self.assertEqual((code, r["latest"]), (200, {}))


if __name__ == "__main__":
    unittest.main()
