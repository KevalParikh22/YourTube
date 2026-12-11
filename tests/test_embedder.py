import unittest
from unittest import mock

import embedder
import llm
import storage


class CatchUpTest(unittest.TestCase):
    """Ask updates a small index gap first, but never pays for a cloud update the user didn't turn on."""

    def _run(self, missing, engine="local", auto_index=False, available=True):
        settings = llm.default_settings()
        settings["auto_index"] = auto_index
        with mock.patch.object(llm, "media_provider", return_value=engine), \
                mock.patch.object(embedder, "available", return_value=available), \
                mock.patch.object(storage, "docs_missing_embeddings", return_value=[{"hash": str(i)} for i in range(missing)]), \
                mock.patch.object(embedder, "run_embed", return_value=True) as run:
            return embedder.catch_up(settings, limit=5), run

    def test_small_local_gap_is_embedded(self):
        done, run = self._run(3)
        self.assertEqual(done, 3)
        run.assert_called_once()

    def test_nothing_missing_does_nothing(self):
        done, run = self._run(0)
        self.assertEqual(done, 0)
        run.assert_not_called()

    def test_large_gap_is_left_to_update_index(self):
        done, run = self._run(6)
        self.assertEqual(done, 0)
        run.assert_not_called()

    def test_cloud_index_needs_automatic_updates_on(self):
        done, run = self._run(3, engine="gemini")
        self.assertEqual(done, 0)
        run.assert_not_called()
        done, run = self._run(3, engine="gemini", auto_index=True)
        self.assertEqual(done, 3)

    def test_unavailable_model_does_nothing(self):
        done, run = self._run(3, available=False)
        self.assertEqual(done, 0)
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
