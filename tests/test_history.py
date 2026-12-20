"""Watched on YouTube: videos from the YouTube watch history suggested as watched."""
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

import dashboard
import extractor
import storage
from tests.helpers import playlist, temp_db, video


class HistoryStorageTest(unittest.TestCase):
    def setUp(self):
        self.db = temp_db()
        storage.save_playlist(playlist("PLH"), [video("h1"), video("h2"), video("h3"), video("h4")], db_path=self.db)
        storage.update_videos(["h3"], status="completed", db_path=self.db)
        storage.update_videos(["h4"], status="in_progress", db_path=self.db)

    def test_only_library_videos_not_done(self):
        res = storage.save_history_matches(["zz-not-in-library", "h1", "h3", "h4", "h1"], db_path=self.db)
        self.assertEqual(res, {"read": 4, "in_library": 2, "new": 2})
        self.assertEqual(storage.history_suggestions(db_path=self.db), ["h1", "h4"])
        self.assertEqual(storage.save_history_matches(["h1"], db_path=self.db)["new"], 0)

    def test_marked_or_dismissed_leave_and_dismissed_stay_out(self):
        storage.save_history_matches(["h1", "h2"], db_path=self.db)
        storage.update_videos(["h1"], status="completed", db_path=self.db)
        storage.dismiss_history(["h2"], db_path=self.db)
        self.assertEqual(storage.history_suggestions(db_path=self.db), [])
        storage.save_history_matches(["h2"], db_path=self.db)       # seen again in a later check
        self.assertEqual(storage.history_suggestions(db_path=self.db), [])


class ReadHistoryTest(unittest.TestCase):
    def test_needs_a_sign_in(self):
        with self.assertRaisesRegex(ValueError, "needs a sign-in"):
            extractor.read_history()

    def test_reads_the_history_feed_with_the_sign_in(self):
        raw = {"id": "history", "title": "History", "entries": [{"id": "a1", "title": "One"}, {"id": "a2", "title": "Two"}]}
        with mock.patch.object(extractor, "_read_playlist", return_value=raw) as read:
            self.assertEqual(extractor.read_history("firefox", count=50), ["a1", "a2"])
        url, opts = read.call_args[0]
        self.assertEqual((url, opts["cookiesfrombrowser"], opts["playlistend"]), (extractor.HISTORY_URL, ("firefox",), 50))


class HistoryApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), dashboard.Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def call(self, path, body=None):
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"X-YTKB": "1", "Content-Type": "application/json"} if body is not None else {},
                                     method="GET" if body is None else "POST")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.loads(e.read() or b"{}")

    def test_check_task_and_dismiss(self):
        self.assertEqual(self.call("/api/history/check", {"access": "public"})[0], 400)
        self.assertEqual(self.call("/api/history/check", {"access": "cookies", "cookies_file": "/nope.txt"})[0], 400)
        storage.save_playlist(playlist("PLHA"), [video("ha1"), video("ha2")])
        with mock.patch.object(extractor, "read_history", return_value=["ha1", "ha2", "elsewhere"]):
            self.assertTrue(dashboard._check_history("firefox", None))
        self.assertEqual(self.call("/api/state")[1]["watched_elsewhere"][-2:], ["ha1", "ha2"])
        self.assertEqual(self.call("/api/history/dismiss", {"ids": "ha1"})[0], 400)
        code, r = self.call("/api/history/dismiss", {"ids": ["ha1"]})
        self.assertEqual((code, r["dismissed"]), (200, 1))
        self.assertNotIn("ha1", self.call("/api/state")[1]["watched_elsewhere"])
        with mock.patch.object(extractor, "read_history", side_effect=ValueError("signed out")):
            self.assertFalse(dashboard._check_history("firefox", None))


if __name__ == "__main__":
    unittest.main()
