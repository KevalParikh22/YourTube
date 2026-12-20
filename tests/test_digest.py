"""Weekly digest: the last 7 days, with the finish date from Home's plan."""
import datetime
import unittest

import digest
import storage
from tests.helpers import playlist, temp_db, video

NOW = datetime.datetime(2026, 12, 19, 12, 0, 0)


class DigestTest(unittest.TestCase):
    def setUp(self):
        self.db = temp_db()
        vids = [video("old1", duration=3600), video("old2", duration=1800), video("new1", "Fresh *talk*", duration=600),
                video("done1", duration=1200), video("skip1", duration=900)]
        storage.save_playlist(playlist("PLD"), vids, db_path=self.db)
        storage.update_videos(["done1"], status="completed", db_path=self.db)
        storage.update_videos(["skip1"], status="skipped", db_path=self.db)
        storage.save_rating("old2", {"score": 8, "verdict": "watch", "reason": "good"}, db_path=self.db)
        storage.save_rating("old1", {"score": 6, "verdict": "watch", "reason": "ok"}, db_path=self.db)
        with storage.get_connection(self.db) as conn:   # dates as if the last 7 days happened
            conn.execute("UPDATE videos SET added_at = '2026-11-01 10:00:00'")
            conn.execute("UPDATE videos SET added_at = '2026-12-17 09:00:00' WHERE video_id = 'new1'")
            conn.execute("UPDATE videos SET status_updated_at = '2026-12-18 20:00:00' WHERE video_id IN ('done1', 'skip1')")
            conn.commit()

    def test_counts_picks_and_finish_date(self):
        d = digest.build(1, now=NOW, minutes_a_day=30, days_a_week=7, speed=1.5, db_path=self.db)
        self.assertEqual((d["since"], d["until"]), ("2026-12-12", "2026-12-19"))
        self.assertEqual((d["added"]["count"], [v["video_id"] for v in d["added"]["videos"]]), (1, ["new1"]))
        self.assertEqual((d["finished"]["count"], d["finished"]["seconds"], d["skipped"]), (1, 1200, 1))
        self.assertEqual([v["video_id"] for v in d["picks"]], ["old2", "old1"])   # best score first
        self.assertEqual((d["left"]["videos"], d["left"]["seconds"]), (3, 4000))   # 6000 s at 1.5x
        self.assertEqual(d["left"]["finish"], "2026-12-22")                       # 3 days of 30 min, every day

    def test_markdown_escapes_titles_and_links_videos(self):
        md = digest.markdown(digest.build(1, now=NOW, db_path=self.db), "Tech")
        self.assertTrue(md.startswith("# Week of 2026-12-12 to 2026-12-19: Tech"))
        self.assertIn(r"[Fresh \*talk\*](https://www.youtube.com/watch?v=new1)", md)
        self.assertIn("## Top picks to watch next", md)
        self.assertIn("**Finished:** 1 video (20m), 1 skipped", md)

    def test_all_libraries_leave_out_the_sample(self):
        lib = storage.create_library("Sample", db_path=self.db)
        with storage.get_connection(self.db) as conn:
            conn.execute("UPDATE libraries SET sample = 1 WHERE id = ?", (lib,))
            conn.commit()
        storage.save_playlist(playlist("_sample"), [video("sample-x")], db_path=self.db, library_id=lib)
        self.assertEqual(digest.build(None, now=NOW, db_path=self.db)["left"]["videos"], 3)
        self.assertEqual(digest.build(lib, now=NOW, db_path=self.db)["left"]["videos"], 1)


if __name__ == "__main__":
    unittest.main()
