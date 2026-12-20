"""Viewing decisions kept for a future taste model: status and category changes, and opened videos."""
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import dashboard
import storage
from tests.helpers import playlist, temp_db, video


def events(db, vid=None):
    with storage.get_connection(db) as conn:
        rows = conn.execute("SELECT video_id, kind, value FROM video_events WHERE ? IS NULL OR video_id = ? ORDER BY id",
                            (vid, vid)).fetchall()
    return [(r["video_id"], r["kind"], json.loads(r["value"]) if r["value"] else None) for r in rows]


class VideoEventsTest(unittest.TestCase):
    def setUp(self):
        self.db = temp_db()
        storage.save_playlist(playlist("PLE"), [video("e1", category="AI"), video("e2"), video("sample-x")], db_path=self.db)
        storage.save_rating("e1", {"score": 8, "verdict": "watch", "reason": "good"}, db_path=self.db)

    def test_status_and_category_changes_with_the_rating_at_the_time(self):
        storage.update_videos(["e1"], status="skipped", db_path=self.db)
        storage.update_videos(["e1"], status="skipped", db_path=self.db)        # no change: nothing new
        storage.update_videos(["e1", "e2"], category="Cooking", db_path=self.db)
        storage.update_videos(["e2"], notes="just a note", db_path=self.db)    # notes are not a decision
        self.assertEqual(events(self.db), [
            ("e1", "status", {"from": "unwatched", "to": "skipped", "verdict": "watch", "score": 8.0}),
            ("e1", "category", {"from": "AI", "to": "Cooking", "verdict": "watch", "score": 8.0}),
            ("e2", "category", {"from": "Uncategorized", "to": "Cooking", "verdict": None, "score": None})])

    def test_sample_videos_are_not_recorded(self):
        storage.update_videos(["sample-x"], status="completed", db_path=self.db)
        self.assertFalse(storage.record_opened("sample-x", db_path=self.db))
        self.assertEqual(events(self.db), [])

    def test_opened_once_per_visit_and_counts(self):
        self.assertTrue(storage.record_opened("e1", db_path=self.db))
        self.assertFalse(storage.record_opened("e1", db_path=self.db))         # again within half an hour
        self.assertFalse(storage.record_opened("nope", db_path=self.db))
        storage.update_videos(["e1"], status="in_progress", db_path=self.db)   # not a decision yet
        storage.update_videos(["e1"], status="completed", db_path=self.db)
        storage.update_videos(["e1"], status="unwatched", db_path=self.db)     # taken back: also a decision
        c = storage.event_counts(db_path=self.db)
        self.assertEqual((c["decisions"], c["opened"], c["videos"]), (2, 1, 1))
        self.assertIsNotNone(c["since"])

    def test_removed_with_the_video(self):
        storage.record_opened("e2", db_path=self.db)
        storage.remove_videos(["e2"], db_path=self.db)
        self.assertEqual(events(self.db, "e2"), [])


class VideoEventsApiTest(unittest.TestCase):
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

    def test_opened_endpoint_and_state(self):
        storage.save_playlist(playlist("PLEA"), [video("ea1")])
        self.assertEqual(self.call("/api/videos/opened", {})[0], 400)
        before = self.call("/api/state")[1]["taste"]["opened"]
        self.assertEqual(self.call("/api/videos/opened", {"id": "ea1"})[1]["recorded"], True)
        self.assertEqual(self.call("/api/videos/opened", {"id": "ea1"})[1]["recorded"], False)
        self.assertEqual(self.call("/api/state")[1]["taste"]["opened"], before + 1)


if __name__ == "__main__":
    unittest.main()
