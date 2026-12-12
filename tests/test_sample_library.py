import json
import os
import tempfile
import unittest
from unittest import mock

import storage
import sample_library
from tests.helpers import playlist, video, temp_db
from tests import test_summarizer


class SampleDataTest(unittest.TestCase):
    def test_data_is_consistent(self):
        d = sample_library.data()
        ids = [v["video_id"] for v in d["videos"]]
        self.assertEqual(len(ids), len(set(ids)))
        for v in d["videos"]:
            self.assertTrue(v["video_id"].startswith("sample-") and len(v["video_id"]) != 11, v["video_id"])
            self.assertIn(v["category"], d["taxonomy"])
            self.assertIn(v.get("status", "unwatched"), storage.VALID_STATUSES)
            times = [t for t, _ in v["transcript"]]
            self.assertEqual(times, sorted(times))
            self.assertTrue(all(0 <= t < v["duration"] for t in times), v["video_id"])
            self.assertIn("(sample)", v["channel"])   # made-up channels say so
        for a in d["asks"]:
            self.assertTrue(set(a["cited"]) <= set(range(1, len(a["sources"]) + 1)))
            for n in a["cited"]:
                self.assertIn(f"[{n}]", a["answer"])
            self.assertTrue(all(s["video_id"] in ids for s in a["sources"]))


class SampleLibraryTest(unittest.TestCase):
    def setUp(self):
        self.db = temp_db()
        self.tax = os.path.join(tempfile.mkdtemp(), "taxonomy.json")

    def test_load_is_complete_and_kept_apart(self):
        storage.save_playlist(playlist("PLREAL"), [video("realvid0001", "My own video")], db_path=self.db)
        lib = sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        libs = {l["id"]: l for l in storage.get_libraries(db_path=self.db)}
        self.assertTrue(libs[lib]["sample"])
        self.assertFalse(libs[1]["sample"])
        self.assertEqual(storage.sample_library_id(db_path=self.db), lib)
        videos = {v["video_id"]: v for v in storage.get_library(db_path=self.db)}
        sample = [v for v in videos if v.startswith("sample-")]
        self.assertEqual(len(sample), len(sample_library.data()["videos"]))
        self.assertTrue(all(videos[v]["library"] == lib for v in sample))
        self.assertEqual(videos["realvid0001"]["library"], 1)
        self.assertEqual(videos["sample-py-01"]["status"], "completed")
        self.assertTrue(videos["sample-py-01"]["category_locked"])
        self.assertEqual(videos["sample-py-03"]["rating"]["verdict"], "skip")
        self.assertIsNone(videos["sample-run-02"].get("rating"))   # left unrated, to try Rate on
        self.assertEqual(storage.get_summary("sample-bread-01", db_path=self.db)["learn_more"]["related"][0]["video_id"],
                         "sample-bread-02")
        hits = storage.search("starter", db_path=self.db)
        found = {r["video_id"] for r in (hits["results"] if isinstance(hits, dict) else hits)}
        self.assertIn("sample-bread-01", found)
        asks = storage.list_asks(db_path=self.db)
        self.assertEqual(len(asks), len(sample_library.data()["asks"]))
        thread = storage.get_thread(asks[0]["id"], db_path=self.db)[0]
        self.assertEqual(thread["model"], sample_library.MODEL)
        self.assertTrue(all(s["text"] for s in thread["sources"]))
        with open(self.tax.replace(".json", f"-{lib}.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), sample_library.data()["taxonomy"])
        self.assertEqual(sample_library.load(db_path=self.db, taxonomy_path=self.tax), lib)   # once only
        self.assertEqual(len(storage.get_libraries(db_path=self.db)), 2)

    def test_name_clash_gets_a_number(self):
        storage.create_library("Sample library", db_path=self.db)
        lib = sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        self.assertEqual({l["id"]: l["name"] for l in storage.get_libraries(db_path=self.db)}[lib], "Sample library 2")

    def test_remove_takes_everything_out_and_leaves_the_real_library(self):
        storage.save_playlist(playlist("PLREAL"), [video("realvid0001", "My own video")], db_path=self.db)
        real_ask = storage.save_ask({"question": "Mine?", "answer": "Yes", "mode": "meaning"}, db_path=self.db)
        lib = sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        sample_ask = next(a["id"] for a in storage.list_asks(db_path=self.db) if a["id"] != real_ask)
        storage.save_ask({"question": "Follow-up", "answer": "Sure", "mode": "meaning"}, thread_id=sample_ask, db_path=self.db)
        storage.update_videos(["sample-py-02"], notes="my note", db_path=self.db)   # notes don't keep a sample video
        storage.create_goal("Sample goal", None, ["Python"], library_id=lib, db_path=self.db)
        with mock.patch("llm.load_settings", return_value={"libraries": {str(lib): {"interests": "x"}, "9": {}}}), \
             mock.patch("llm.save_settings") as save:
            out = sample_library.remove(db_path=self.db, taxonomy_path=self.tax)
        self.assertEqual(out, {"videos": len(sample_library.data()["videos"]), "answers": len(sample_library.data()["asks"]) + 1})
        self.assertEqual(save.call_args[0][0], {"libraries": {"9": {}}})
        self.assertIsNone(storage.sample_library_id(db_path=self.db))
        self.assertEqual([v["video_id"] for v in storage.get_library(db_path=self.db)], ["realvid0001"])
        self.assertEqual([a["id"] for a in storage.list_asks(db_path=self.db)], [real_ask])
        self.assertEqual(storage.list_goals(lib, db_path=self.db), [])
        self.assertFalse(os.path.exists(self.tax.replace(".json", f"-{lib}.json")))
        hits = storage.search("starter", db_path=self.db)
        self.assertFalse(hits["results"] if isinstance(hits, dict) else hits)
        with storage.get_connection(self.db) as conn:
            for table in storage.VIDEO_DATA_TABLES:
                self.assertEqual(conn.execute(f"SELECT COUNT(*) FROM {table} WHERE video_id LIKE 'sample-%'").fetchone()[0], 0, table)
        self.assertEqual(sample_library.remove(db_path=self.db, taxonomy_path=self.tax), {"videos": 0, "answers": 0})

    def test_load_again_after_its_playlist_was_removed_by_hand(self):
        lib = sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        storage.remove_playlist("_sample", db_path=self.db)
        with mock.patch("llm.load_settings", return_value={}):
            again = sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        self.assertNotEqual(again, lib)
        self.assertEqual(sum(v["video_id"].startswith("sample-") for v in storage.get_library(db_path=self.db)),
                         len(sample_library.data()["videos"]))
        self.assertEqual(len(storage.list_asks(db_path=self.db)), len(sample_library.data()["asks"]))

    def test_sample_channels_are_never_suggested(self):
        sample_library.load(db_path=self.db, taxonomy_path=self.tax)
        storage.update_videos([v["video_id"] for v in sample_library.data()["videos"]], status="completed", db_path=self.db)
        self.assertEqual(storage.channel_suggestions(set(), db_path=self.db), [])


class SampleEndpointTest(test_summarizer.EndpointTest):
    def test_summarize_endpoints(self):   # inherited test belongs to test_summarizer
        pass

    def tearDown(self):
        with mock.patch("llm.load_settings", return_value={}), mock.patch("llm.save_settings"):
            self.call("/api/sample", {"action": "remove"})

    def test_load_remove_and_keep_real_playlists_out(self):
        self.assertEqual(self.call("/api/sample", {"action": "nope"})[0], 400)
        code, r = self.call("/api/sample", {"action": "load"})
        self.assertEqual(code, 200)
        lib = r["library"]
        self.assertTrue(next(l for l in r["libraries"] if l["id"] == lib)["sample"])
        self.assertEqual(self.call("/api/sample", {"action": "load"})[1]["library"], lib)
        state = self.call(f"/api/state?library={lib}")[1]
        self.assertTrue(any(v["video_id"] == "sample-py-01" for v in state["videos"]))
        # a playlist added while the sample library is open goes to library 1
        with mock.patch("dashboard.JOB.start", return_value={"id": 1, "position": 0}) as start:
            self.call("/api/ingest", {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "library": lib})
        self.assertEqual(start.call_count, 1)
        with mock.patch("dashboard._add_video") as add:
            start.call_args[0][2]()
        self.assertEqual(add.call_args[0][1], 1)
        code, r = self.call("/api/ingest", {"playlist_id": "_sample", "library": lib})
        self.assertEqual((code, r["error"]), (400, "The sample videos are made up: there is nothing to sync"))
        storage.save_playlist(playlist("PLMOVE"), [video("movevid0001", "Move me")])
        for body in ({"id": "PLMOVE", "library": lib}, {"id": "_sample", "library": 1}):
            code, r = self.call("/api/playlists/library", body)
            self.assertEqual((code, r["error"]), (400, "The sample library keeps only its own made-up videos"), body)
        # removing waits for running or waiting tasks
        import dashboard
        lane = next(iter(dashboard.JOB.lanes.values()))
        with mock.patch.dict(lane.state, {"running": True}):
            self.assertEqual(self.call("/api/sample", {"action": "remove"})[0], 409)
        self.assertIsNotNone(storage.sample_library_id())
        with mock.patch("llm.load_settings", return_value={}), mock.patch("llm.save_settings"):
            code, r = self.call("/api/sample", {"action": "remove"})
        self.assertEqual((code, r["videos"]), (200, len(sample_library.data()["videos"])))
        self.assertIsNone(storage.sample_library_id())
        self.assertFalse(any(v["video_id"].startswith("sample-") for v in storage.get_library()))


if __name__ == "__main__":
    unittest.main()
