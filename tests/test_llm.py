import contextlib
import io
import unittest
import urllib.error
from unittest import mock

import llm


class LanguageRuleTest(unittest.TestCase):
    def test_language_rule_requires_translation_but_preserves_names_and_text(self):
        rule = llm.language_rule("German")
        self.assertIn("Write all text in German", rule)
        self.assertIn("even when the video", rule)
        self.assertEqual(rule, "Write all text in German, even when the video, transcript or excerpts are in another language; translate what you report, but keep names, code and on-screen text as they are.")


class RetryTest(unittest.TestCase):
    def setUp(self):   # pacing has its own test; here only the retry waits reach time.sleep
        patcher = mock.patch.object(llm, "_wait_turn", lambda service: None)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(llm._PACE.clear)

    def _error(self, code, body, headers=None):
        import email.message
        msg = email.message.Message()
        for k, v in (headers or {}).items():
            msg[k] = v
        return urllib.error.HTTPError("https://x.test/v1", code, "busy", msg, io.BytesIO(body.encode()))

    def test_rate_limit_waits_and_tries_again(self):
        ok = mock.MagicMock()
        ok.__enter__.return_value.read.return_value = b'{"fine": true}'
        calls = [self._error(429, '{"retryDelay": "7s"}'), self._error(503, "overloaded", {"Retry-After": "3"}), ok]
        with mock.patch("urllib.request.urlopen", side_effect=calls), mock.patch("time.sleep") as sleep, \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(llm._get_json("https://x.test/v1", {}), {"fine": True})
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [8, 4])

    def test_used_up_daily_quota_and_other_errors_fail_at_once(self):
        for err, kind in ((self._error(429, "Quota exceeded for metric: requests per day"), llm.QuotaError),
                          (self._error(400, "bad request"), llm.LLMError)):
            with mock.patch("urllib.request.urlopen", side_effect=[err]), mock.patch("time.sleep") as sleep:
                with self.assertRaises(kind) as caught:
                    llm._get_json("https://x.test/v1", {})
            sleep.assert_not_called()
        self.assertNotIsInstance(caught.exception, llm.QuotaError)   # a 400 is not a used-up quota


class PaceStatusTest(unittest.TestCase):
    def setUp(self):
        saved = dict(llm._PACE)
        self.addCleanup(lambda: (llm._PACE.clear(), llm._PACE.update(saved)))
        llm._PACE.clear()

    def test_lists_only_slowed_services_with_readable_names(self):
        llm._PACE.update({
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent": {"gap": 8.4, "next": 0},
            "https://api.openai.com/v1/embeddings": {"gap": 16.0, "next": 0},
            "https://api.groq.com/openai/v1/chat/completions": {"gap": 0.0, "next": 0},   # never limited: not listed
        })
        self.assertEqual(llm.pace_status(), [{"service": "OpenAI · embeddings", "seconds": 16},
                                             {"service": "Gemini · gemini-2.5-flash", "seconds": 8}])

    def test_nothing_slowed(self):
        self.assertEqual(llm.pace_status(), [])


class PaceTest(unittest.TestCase):
    def setUp(self):
        self.addCleanup(llm._PACE.clear)

    def test_gap_starts_after_a_429_doubles_and_shrinks_while_calls_succeed(self):
        service = "https://pace.test/v1"
        with mock.patch("time.sleep") as sleep, mock.patch("time.monotonic", return_value=100.0), \
                contextlib.redirect_stdout(io.StringIO()):
            llm._wait_turn(service)
            sleep.assert_not_called()                                # no limit seen yet: no waiting
            llm._pace_after(service, True)
            self.assertEqual(llm._PACE[service]["gap"], llm.PACE_MIN)
            llm._pace_after(service, True)
            self.assertEqual(llm._PACE[service]["gap"], llm.PACE_MIN * 2)
            llm._wait_turn(service)                                  # takes the slot at 100, books the next at 108
            llm._wait_turn(service)                                  # a second caller (helper thread) waits its turn
            self.assertEqual(sleep.call_args.args[0], llm.PACE_MIN * 2)
            for _ in range(200):
                llm._pace_after(service, False)
            self.assertEqual(llm._PACE[service]["gap"], 0.0)         # back to full speed after a run of successes
            llm._pace_after(service, True)
            for _ in range(50):
                llm._pace_after(service, True)
            self.assertEqual(llm._PACE[service]["gap"], llm.PACE_MAX)


class UsageTest(unittest.TestCase):
    def setUp(self):
        import storage
        self.storage = storage
        storage.init_db()
        with storage.get_connection() as conn:
            conn.execute("DELETE FROM ai_usage")
            conn.commit()

    def _settings(self, provider, model, **cfg):
        s = llm.default_settings()
        s["provider"] = provider
        s["providers"][provider].update(model=model, api_key="test-key", **cfg)
        return s

    def rows(self):
        return self.storage.usage_summary("2000-01-01 00:00:00")

    def test_daily_cap_and_cost_since(self):
        self.assertIsNone(llm.default_settings()["daily_cap"])
        self.storage.record_usage("rate", "openai", "m", 1, 1, 1.2)
        self.assertAlmostEqual(self.storage.cost_since("2000-01-01 00:00:00"), 1.2)
        self.assertEqual(self.storage.cost_since("2999-01-01 00:00:00"), 0)
        with mock.patch.object(llm, "_today_start", return_value="2000-01-01 00:00:00"):
            with self.assertRaises(llm.QuotaError):
                llm.check_cap({"daily_cap": 1.0})
            with mock.patch.object(self.storage, "cost_since", return_value=0.5):
                self.assertIsNone(llm.check_cap({"daily_cap": 1.0}))
            self.assertIsNone(llm.check_cap({"daily_cap": None}))

    def test_open_checks_only_cloud_hosts(self):
        ok = mock.MagicMock()
        ok.__enter__.return_value.read.return_value = b'{}'
        with mock.patch.object(llm, "check_cap") as check, mock.patch("urllib.request.urlopen", return_value=ok):
            llm._get_json("http://127.0.0.1:11434/api/chat", {})
            check.assert_not_called()
            llm._get_json("https://api.example/v1/chat", {})
            check.assert_called_once()

    def test_anthropic_checks_daily_budget_before_import_or_call(self):
        with mock.patch.object(llm, "check_cap", side_effect=llm.QuotaError("cap reached")) as check:
            with mock.patch.dict("sys.modules", {"anthropic": None}):
                with self.assertRaises(llm.QuotaError):
                    llm._anthropic({"model": "m"}, "k", "s", "p")
            check.assert_called_once()

    def test_anthropic_with_no_cap_proceeds_to_sdk(self):
        fake_resp = mock.MagicMock(usage=None, stop_reason="end_turn", content=[mock.MagicMock(type="text", text="ok")])
        fake_client = mock.MagicMock()
        fake_client.messages.create.return_value = fake_resp
        with mock.patch("anthropic.Anthropic", return_value=fake_client), \
                mock.patch.object(llm, "load_settings", return_value={"daily_cap": None}):
            res = llm._anthropic({"model": "m"}, "k", "s", "p")
            self.assertEqual(res, "ok")

    def test_cloud_call_is_saved_with_the_reported_tokens_and_price(self):
        reply = {"candidates": [{"content": {"parts": [{"text": "{}"}]}}],
                 "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 200, "thoughtsTokenCount": 50}}
        with mock.patch.object(llm, "_post_json", return_value=reply):
            llm.make_completer(self._settings("gemini", "gemini-2.5-flash"), "rate")("system", "prompt")
        [row] = self.rows()
        self.assertEqual((row["task"], row["provider"], row["model"], row["calls"]), ("rate", "gemini", "gemini-2.5-flash", 1))
        self.assertEqual((row["tokens_in"], row["tokens_out"], row["estimated"], row["unpriced"]), (1000, 250, 0, 0))
        self.assertAlmostEqual(row["cost"], 0.0009, places=4)   # 1000 * 0.30/M + 250 * 2.50/M

    def test_reply_without_usage_is_estimated_and_unknown_model_unpriced(self):
        reply = {"choices": [{"message": {"content": "x" * 40}}]}
        s = self._settings("openai", "some-new-model", base_url="https://api.openai.test/v1")
        with mock.patch.object(llm, "_post_json", return_value=reply):
            llm.make_completer(s, "summarize")("s" * 100, "p" * 300)
        [row] = self.rows()
        self.assertEqual((row["tokens_in"], row["tokens_out"], row["estimated"], row["unpriced"]), (100, 10, 1, 1))

    def test_billed_reply_that_cannot_be_read_is_still_saved(self):
        reply = {"promptFeedback": {"blockReason": "SAFETY"}, "usageMetadata": {"promptTokenCount": 70}}
        with mock.patch.object(llm, "_post_json", return_value=reply), self.assertRaises(llm.LLMError):
            llm.make_completer(self._settings("gemini", "gemini-2.5-flash"), "ask")("s", "p")
        self.assertEqual(self.rows()[0]["tokens_in"], 70)

    def test_models_on_this_computer_are_not_saved(self):
        with mock.patch.object(llm, "_post_json", return_value={"message": {"content": "{}"}}):
            llm.make_completer(self._settings("ollama", "qwen3:8b"), "rate")("s", "p")
        self.assertEqual(self.rows(), [])

    def test_task_totals_include_helper_threads(self):
        import contextvars
        import threading
        self.addCleanup(llm._RUN.set, None)
        run = llm.start_run()
        threads = [threading.Thread(target=contextvars.copy_context().run,
                                    args=(llm.record_usage, "rate", "gemini", "gemini-2.5-flash", 1000, 100)) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        llm.record_usage("rate", "gemini", "unpriced-model", 500, 0, exact=False)
        self.assertEqual((run["calls"], run["tokens_in"], run["tokens_out"]), (5, 4500, 400))
        line = llm.run_usage_line(run)
        self.assertIn("AI use: 5 cloud calls, about 4.5k tokens in, about 400 out", line)
        self.assertIn("(some calls unpriced)", line)
        self.assertEqual(llm.run_usage_line(llm.start_run()), "")   # nothing sent: no line


class CacheTest(unittest.TestCase):
    """Cached input is billed at the cache-read rate; each provider reports it differently."""
    setUp = UsageTest.setUp   # reuse the usage table set-up and helpers without repeating UsageTest's tests
    _settings = UsageTest._settings
    rows = UsageTest.rows

    def _stored(self):   # the unrounded row (usage_summary rounds cost to 4 places)
        import storage
        with storage.get_connection() as conn:
            return dict(conn.execute("SELECT tokens_in, tokens_out, cost FROM ai_usage").fetchone())

    def _claude_reply(self, **usage):
        import types
        block = types.SimpleNamespace(type="text", text="{}")
        return types.SimpleNamespace(usage=types.SimpleNamespace(**usage), stop_reason="end_turn", content=[block])

    def test_claude_sends_the_fixed_prefix_as_a_cached_block(self):
        fake = mock.MagicMock()
        fake.messages.create.return_value = fake.beta.messages.create.return_value = self._claude_reply(
            input_tokens=5, output_tokens=1)
        prompt = llm.CachedPrompt("Fixed instructions", "Video details")
        with mock.patch("anthropic.Anthropic", return_value=fake), \
                mock.patch.object(llm, "check_cap"), mock.patch.object(llm, "load_settings", return_value={}):
            llm._anthropic({"model": "claude-sonnet-5-5"}, "k", "system", prompt)
        sent = fake.beta.messages.create.call_args or fake.messages.create.call_args   # models with fallbacks use beta
        blocks = sent.kwargs["messages"][0]["content"]
        self.assertEqual(blocks[0], {"type": "text", "text": "Fixed instructions", "cache_control": {"type": "ephemeral"}})
        self.assertEqual(blocks[1], {"type": "text", "text": "Video details"})

    def test_claude_cache_reads_and_writes_are_priced_apart(self):
        # Sonnet 5.5: $2 in, $0.10 cache read, $2.50 cache write, $10 out per million
        reply = self._claude_reply(input_tokens=100, cache_read_input_tokens=800,
                                   cache_creation_input_tokens=200, output_tokens=50)
        fake = mock.MagicMock()
        fake.messages.create.return_value = fake.beta.messages.create.return_value = reply
        with mock.patch("anthropic.Anthropic", return_value=fake), \
                mock.patch.object(llm, "check_cap"), mock.patch.object(llm, "load_settings", return_value={}):
            llm.make_completer(self._settings("anthropic", "claude-sonnet-5-5"), "rate")(
                "system", llm.CachedPrompt("a", "b"))
        row = self._stored()
        self.assertEqual((row["tokens_in"], row["tokens_out"]), (1100, 50))
        expected = (100 * 2.00 + 800 * 0.10 + 200 * 2.50 + 50 * 10.00) / 1e6
        self.assertAlmostEqual(row["cost"], expected, places=9)

    def test_openai_cached_prompt_tokens_are_priced_at_the_cache_rate(self):
        reply = {"choices": [{"message": {"content": "{}"}}],
                 "usage": {"prompt_tokens": 1000, "completion_tokens": 100,
                           "prompt_tokens_details": {"cached_tokens": 600}}}
        with mock.patch.object(llm, "_post_json", return_value=reply):
            llm.make_completer(self._settings("openai", "gpt-5.4-mini"), "rate")("s", "p")
        row = self._stored()
        self.assertEqual(row["tokens_in"], 1000)
        # gpt-5.4-mini: $0.75 in, $0.075 cached, $4.50 out per million
        self.assertAlmostEqual(row["cost"], (400 * 0.75 + 600 * 0.075 + 100 * 4.50) / 1e6, places=9)

    def test_gemini_cached_content_is_inside_the_prompt_count_and_priced_cheaper(self):
        reply = {"candidates": [{"content": {"parts": [{"text": "{}"}]}}],
                 "usageMetadata": {"promptTokenCount": 1000, "cachedContentTokenCount": 600,
                                   "candidatesTokenCount": 100}}
        with mock.patch.object(llm, "_post_json", return_value=reply):
            llm.make_completer(self._settings("gemini", "gemini-2.5-flash"), "rate")("s", "p")
        row = self._stored()
        self.assertEqual(row["tokens_in"], 1000)
        # gemini-2.5-flash: $0.30 in, $0.03 cached, $2.50 out per million
        self.assertAlmostEqual(row["cost"], (400 * 0.30 + 600 * 0.03 + 100 * 2.50) / 1e6, places=9)

    def test_haiku_55_is_priced_by_prompt_length(self):
        # up to 100k input tokens: $0.10 in, $0.01 cache read, $0.125 cache write, $0.50 out per million
        self.assertAlmostEqual(llm.price_of("anthropic", "claude-haiku-5-5", 100_000, 1000),
                               (100_000 * 0.10 + 1000 * 0.50) / 1e6, places=5)
        # over 100k: $0.50 in, $0.05 cache read, $0.625 cache write, $2.50 out per million
        self.assertAlmostEqual(llm.price_of("anthropic", "claude-haiku-5-5", 100_001, 1000),
                               (100_001 * 0.50 + 1000 * 2.50) / 1e6, places=5)
        self.assertAlmostEqual(llm.price_of("anthropic", "claude-haiku-5-5", 200_000, 0, cached_in=150_000),
                               (50_000 * 0.50 + 150_000 * 0.05) / 1e6, places=5)

    def test_cache_counts_never_exceed_the_prompt(self):
        self.assertAlmostEqual(llm.price_of("openai", "gpt-5.4-mini", 1000, 0, cached_in=5000),
                               round(1000 * 0.075 / 1e6, 6))


class CostTest(unittest.TestCase):
    def setUp(self):
        import storage
        self.storage = storage
        storage.init_db()
        with storage.get_connection() as conn:
            conn.execute("DELETE FROM ai_usage")
            conn.commit()

    def test_gemini_35_flash_lite_is_priced_and_counted_by_daily_cap(self):
        s = llm.default_settings()
        s["provider"] = "gemini"
        s["providers"]["gemini"]["model"] = "gemini-3.5-flash-lite"
        s["daily_cap"] = 0.01

        self.assertEqual(llm.price_of("gemini", "gemini-3.5-flash-lite", 1_000_000, 1_000_000), 2.8)
        self.assertEqual(llm.estimate_cost(s, "rate", 1_000_000, 1_000_000), 2.8)
        self.assertEqual(llm.price_of("gemini", "gemini-3.8-flash", 1_000_000, 1_000_000), 4.5)
        self.assertIsNone(llm.price_of("gemini", "unknown-model", 1000, 1000))

        reply = {"candidates": [{"content": {"parts": [{"text": "{}"}]}}],
                 "usageMetadata": {"promptTokenCount": 30_000, "candidatesTokenCount": 1_000}}
        with mock.patch.object(llm, "_post_json", return_value=reply):
            s["providers"]["gemini"]["api_key"] = "test-key"
            llm.make_completer(s, "rate")("system", "prompt")

        [row] = self.storage.usage_summary("2000-01-01 00:00:00")
        self.assertEqual(row["unpriced"], 0)
        self.assertAlmostEqual(row["cost"], 0.0115, places=6)   # 30k * 0.30/M + 1k * 2.50/M
        with mock.patch.object(llm, "_today_start", return_value="2000-01-01 00:00:00"):
            with self.assertRaises(llm.QuotaError):
                llm.check_cap(s)
