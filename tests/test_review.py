"""Daily review: quiz questions from summaries of watched videos, spaced out over time."""
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import dashboard
import storage
from tests.helpers import playlist, temp_db, video

QUIZ = {"v1": [{"q": "What is a closure?", "a": "A function with its outer variables.", "t": 65},
               {"q": "Why use one?", "a": "To keep state private.", "t": 120}],
        "v2": [{"q": "What does knead do?", "a": "Builds gluten.", "t": 30}],
        "v3": [{"q": "Unwatched question?", "a": "Never shown.", "t": 5}]}


def make_db():
    db = temp_db()
    storage.save_playlist(playlist("PLR"), [video("v1"), video("v2"), video("v3")], db_path=db)
    for vid, quiz in QUIZ.items():
        storage.save_summary(vid, {"tldr": "x", "quiz": quiz}, db_path=db)
    storage.update_videos(["v1"], status="completed", db_path=db)
    storage.update_videos(["v2"], status="in_progress", db_path=db)
    return db


class ReviewStorageTest(unittest.TestCase):
    def test_new_questions_one_per_video_first_and_only_watched(self):
        db = make_db()
        r = storage.review_today(today="2026-12-19", db_path=db)
        self.assertEqual(r["questions"], 3)                                   # v3 is not watched
        self.assertEqual({it["video_id"] for it in r["items"][:2]}, {"v1", "v2"})   # one per video before a second
        self.assertEqual(r["items"][2]["q"], "Why use one?")
        self.assertTrue(all(it["new"] for it in r["items"]))

    def test_spacing_and_daily_limit(self):
        db = make_db()
        day = "2026-12-19"
        items = storage.review_today(today=day, db_path=db)["items"]
        knew = storage.review_answer(items[0]["video_id"], items[0]["key"], True, today=day, db_path=db)
        self.assertEqual((knew["box"], knew["due"]), (1, "2026-12-22"))
        missed = storage.review_answer(items[1]["video_id"], items[1]["key"], False, today=day, db_path=db)
        self.assertEqual((missed["box"], missed["due"]), (0, "2026-12-20"))
        r = storage.review_today(today=day, db_path=db)
        self.assertEqual((r["done_today"], len(r["items"])), (2, 1))           # 3 a day in all
        storage.review_answer(r["items"][0]["video_id"], r["items"][0]["key"], True, today=day, db_path=db)
        self.assertEqual(storage.review_today(today=day, db_path=db)["items"], [])
        tomorrow = storage.review_today(today="2026-12-20", db_path=db)
        self.assertEqual([it["key"] for it in tomorrow["items"]], [items[1]["key"]])   # only the missed one is due
        self.assertFalse(tomorrow["items"][0]["new"])
        later = storage.review_today(today="2026-12-22", db_path=db)
        self.assertIn(items[0]["key"], [it["key"] for it in later["items"]])
        again = storage.review_answer(items[0]["video_id"], items[0]["key"], True, today="2026-12-22", db_path=db)
        self.assertEqual((again["box"], again["due"]), (2, "2026-12-29"))

    def test_unknown_question_and_library_filter(self):
        db = make_db()
        with self.assertRaisesRegex(ValueError, "Unknown question"):
            storage.review_answer("v1", "nope", True, db_path=db)
        other = storage.create_library("Other", db_path=db)
        self.assertEqual(storage.review_today(library=other, db_path=db)["questions"], 0)
        self.assertEqual(storage.review_today(library=1, db_path=db)["questions"], 3)

    def test_removed_with_the_video_data(self):
        self.assertIn("review_cards", storage.VIDEO_DATA_TABLES)


class ReviewApiTest(unittest.TestCase):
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

    def test_state_and_answer(self):
        storage.save_playlist(playlist("PLRA"), [video("ra1")])
        storage.save_summary("ra1", {"tldr": "x", "quiz": [{"q": "API question?", "a": "Yes.", "t": 3}]})
        storage.update_videos(["ra1"], status="completed")
        review = self.call("/api/state")[1]["review"]
        it = next(i for i in review["items"] if i["video_id"] == "ra1")
        self.assertEqual(self.call("/api/review/answer", {"video_id": "ra1", "key": it["key"]})[0], 400)
        self.assertEqual(self.call("/api/review/answer", {"video_id": "ra1", "key": "x", "knew": True})[0], 404)
        code, r = self.call("/api/review/answer", {"video_id": "ra1", "key": it["key"], "knew": True})
        self.assertEqual((code, r["box"]), (200, 1))
        self.assertNotIn("ra1", [i["video_id"] for i in r["review"]["items"]])


if __name__ == "__main__":
    unittest.main()
