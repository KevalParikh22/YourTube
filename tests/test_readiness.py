import unittest
from unittest import mock

import dashboard
from tests import test_summarizer


def _settings(tasks=None, vision=""):
    return {"tasks": tasks or {}, "vision_model": vision, "embed_model": "qwen3-embedding:0.6b",
            "providers": {"ollama": {"base_url": "http://127.0.0.1:11434", "model": ""}}}


class ReadinessTest(unittest.TestCase):
    def test_local_features_report_what_is_missing(self):
        with mock.patch("embedder.available", return_value=False), \
             mock.patch("local_asr.available", return_value=False), \
             mock.patch("local_visual.available", return_value=True), \
             mock.patch("voice.available", return_value=False), \
             mock.patch("shutil.which", return_value="/usr/bin/ffmpeg"), \
             mock.patch("local_visual.model_sees_images") as sees:
            r = dashboard.readiness(_settings())
        self.assertEqual(r["embed"], {"provider": "local", "model": "qwen3-embedding:0.6b", "ready": False})
        self.assertEqual(r["transcribe"], {"provider": "local", "ready": False})
        self.assertEqual(r["slides"], {"provider": "local", "model": "", "ready": False})   # no model to read images
        self.assertEqual(sees.call_count, 0)                                                 # nothing to ask Ollama
        self.assertEqual((r["ffmpeg"], r["voice"]), (True, {"ready": False}))

    def test_slides_ask_ollama_whether_the_model_reads_images(self):
        for sees_images in (True, False):
            with mock.patch("local_visual.available", return_value=True), \
                 mock.patch("shutil.which", return_value="/usr/bin/ffmpeg"), \
                 mock.patch("embedder.available", return_value=True), \
                 mock.patch("local_visual.model_sees_images", return_value=sees_images) as sees:
                r = dashboard.readiness(_settings(vision="qwen3.5:4b"))
            self.assertEqual(r["slides"], {"provider": "local", "model": "qwen3.5:4b", "ready": sees_images})
            self.assertEqual(sees.call_args[0], ("http://127.0.0.1:11434", "qwen3.5:4b"))
        with mock.patch("shutil.which", return_value=None), mock.patch("embedder.available", return_value=True), \
             mock.patch("local_visual.model_sees_images") as sees:
            r = dashboard.readiness(_settings(vision="qwen3.5:4b"))
        self.assertEqual((r["ffmpeg"], r["slides"]["ready"], sees.call_count), (False, False, 0))   # no ffmpeg: no frames

    def test_cloud_media_choices_count_as_ready(self):
        cloud = {"embed": "gemini", "transcribe": "groq", "slides": "gemini"}
        with mock.patch("llm.media_provider", side_effect=lambda settings, task: cloud[task]), \
             mock.patch("embedder.available", return_value=True), \
             mock.patch("local_asr.available", return_value=False), \
             mock.patch("local_visual.model_sees_images") as sees:
            r = dashboard.readiness(_settings())
        self.assertEqual((r["embed"]["provider"], r["transcribe"], r["slides"]["ready"]),
                         ("gemini", {"provider": "groq", "ready": True}, True))
        self.assertEqual(sees.call_count, 0)


class ReadinessEndpointTest(test_summarizer.EndpointTest):
    def test_summarize_endpoints(self):   # inherited test belongs to test_summarizer
        pass

    def test_get_readiness(self):
        with mock.patch("dashboard.readiness", return_value={"ffmpeg": True}) as ready:
            code, r = self.call("/api/readiness")
        self.assertEqual((code, r), (200, {"ffmpeg": True}))
        self.assertEqual(ready.call_count, 1)


if __name__ == "__main__":
    unittest.main()
