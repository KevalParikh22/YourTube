import unittest

import storage
from tests.helpers import playlist, video, temp_db
from tests import test_summarizer


class GoalStorageTest(unittest.TestCase):
    def test_create_get_update_delete_round_trip(self):
        db = temp_db()
        gid = storage.create_goal("Learn n8n", "2027-01-15", ["Automation"], ["v1", "v2"], library_id=2, db_path=db)
        got = storage.get_goal(gid, db_path=db)
        self.assertEqual((got["title"], got["due"], got["categories"], got["video_ids"], got["library_id"], got["reached_at"]),
                         ("Learn n8n", "2027-01-15", ["Automation"], ["v1", "v2"], 2, None))
        self.assertIsNone(storage.get_goal(9999, db_path=db))
        self.assertTrue(storage.update_goal(gid, title="Learn n8n well", due=None, db_path=db))
        got = storage.get_goal(gid, db_path=db)
        self.assertEqual((got["title"], got["due"], got["categories"]), ("Learn n8n well", None, ["Automation"]))   # rest kept
        self.assertTrue(storage.update_goal(gid, reached=True, db_path=db))
        self.assertIsNotNone(storage.get_goal(gid, db_path=db)["reached_at"])
        self.assertTrue(storage.update_goal(gid, reached=False, db_path=db))
        self.assertIsNone(storage.get_goal(gid, db_path=db)["reached_at"])
        self.assertTrue(storage.update_goal(gid, db_path=db))            # nothing to change, but it exists
        self.assertFalse(storage.update_goal(9999, title="x", db_path=db))
        self.assertTrue(storage.delete_goal(gid, db_path=db))
        self.assertFalse(storage.delete_goal(gid, db_path=db))
        self.assertIsNone(storage.get_goal(gid, db_path=db))

    def test_list_orders_open_by_due_date_then_reached(self):
        db = temp_db()
        late = storage.create_goal("Late", "2027-03-01", ["A"], db_path=db)
        undated = storage.create_goal("Undated", None, ["A"], db_path=db)
        soon = storage.create_goal("Soon", "2027-01-01", ["A"], db_path=db)
        reached = storage.create_goal("Reached", "2026-12-01", ["A"], db_path=db)
        other = storage.create_goal("Other library", "2026-12-20", ["A"], library_id=2, db_path=db)
        storage.update_goal(reached, reached=True, db_path=db)
        self.assertEqual([g["id"] for g in storage.list_goals(1, db_path=db)], [soon, late, undated, reached])
        self.assertEqual([g["id"] for g in storage.list_goals(2, db_path=db)], [other])
        self.assertEqual(len(storage.list_goals(None, db_path=db)), 5)

    def test_category_rename_and_delete_follow_into_one_librarys_goals(self):
        db = temp_db()
        mine = storage.create_goal("Mine", None, ["Old", "Keep"], db_path=db)
        other = storage.create_goal("Other library", None, ["Old"], library_id=2, db_path=db)
        merged = storage.create_goal("Merged", None, ["Old", "New"], db_path=db)
        self.assertEqual(storage.rename_goal_category(1, "Old", "New", db_path=db), 2)
        self.assertEqual(storage.get_goal(mine, db_path=db)["categories"], ["New", "Keep"])
        self.assertEqual(storage.get_goal(merged, db_path=db)["categories"], ["New"])   # no duplicate after the rename
        self.assertEqual(storage.get_goal(other, db_path=db)["categories"], ["Old"])    # another library is not touched
        self.assertEqual(storage.drop_goal_category(1, "New", db_path=db), 2)
        self.assertEqual(storage.get_goal(mine, db_path=db)["categories"], ["Keep"])
        self.assertEqual(storage.get_goal(merged, db_path=db)["categories"], [])        # the goal stays, empty
        self.assertEqual(storage.drop_goal_category(1, "Missing", db_path=db), 0)

    def test_deleting_a_library_deletes_its_goals(self):
        db = temp_db()
        lib = storage.create_library("Goals library", db_path=db)
        gid = storage.create_goal("In it", None, ["A"], library_id=lib, db_path=db)
        keep = storage.create_goal("In library 1", None, ["A"], db_path=db)
        storage.delete_library(lib, db_path=db)
        self.assertIsNone(storage.get_goal(gid, db_path=db))
        self.assertIsNotNone(storage.get_goal(keep, db_path=db))


class GoalEndpointTest(test_summarizer.EndpointTest):
    def test_summarize_endpoints(self):   # inherited test belongs to test_summarizer
        pass

    def setUp(self):
        storage.save_playlist(playlist("PLGOAL"), [video("gl1", "One", duration=3600, category="Goal Topic"),
                                                   video("gl2", "Two", duration=3600, category="Goal Topic"),
                                                   video("gl3", "Three", duration=3600, category="Other Topic")])

    def test_create_validates_and_saves(self):
        before = len(storage.list_goals())
        for bad in ({"title": ""}, {"title": "   "}, {"title": 5}, {"title": "x" * 121}):
            code, r = self.call("/api/goal", {**bad, "categories": ["Goal Topic"]})
            self.assertEqual(code, 400, bad)
        for due in ("2027-13-01", "15/01/2027", "2027-1-5", "1999-01-01", "2101-01-01", 20270115, ""):
            code, r = self.call("/api/goal", {"title": "Due", "due": due, "categories": ["Goal Topic"]})
            self.assertEqual((code, r.get("error")), (400, "due must be a date as YYYY-MM-DD, or null"), due)
        for cats in ("Goal Topic", ["Goal Topic", "Goal Topic"], [3], ["x"] * 51):
            self.assertEqual(self.call("/api/goal", {"title": "Cats", "categories": cats})[0], 400, cats)
        code, r = self.call("/api/goal", {"title": "Cats", "categories": ["No such category"]})
        self.assertEqual((code, r.get("error")), (400, "Unknown category"))
        for ids in ("gl1", ["gl1", "gl1"], ["gl1", 2], ["nope"]):
            self.assertEqual(self.call("/api/goal", {"title": "Ids", "video_ids": ids})[0], 400, ids)
        for empty in ({}, {"categories": [], "video_ids": []}):
            code, r = self.call("/api/goal", {"title": "Empty", **empty})
            self.assertEqual((code, r.get("error")), (400, "Pick categories or videos for this goal"), empty)
        self.assertEqual(len(storage.list_goals()), before)   # nothing saved by bad requests
        code, r = self.call("/api/goal", {"title": "  Learn it  ", "due": "2027-01-15",
                                          "categories": ["Goal Topic"], "video_ids": ["gl3"], "library": 1})
        self.assertEqual(code, 200)
        g = r["goal"]
        self.assertEqual((g["title"], g["due"], g["categories"], g["video_ids"], g["library_id"]),
                         ("Learn it", "2027-01-15", ["Goal Topic"], ["gl3"], 1))
        code, r = self.call("/api/goal", {"title": "No date", "video_ids": ["gl1"]})
        self.assertEqual((code, r["goal"]["due"]), (200, None))

    def test_library_rules(self):
        second = storage.create_library("Goal second library")
        storage.save_playlist(playlist("PLGOAL2"), [video("gl-b", "B", duration=600, category="Second Topic")], library_id=second)
        code, r = self.call("/api/goal", {"title": "Mixed", "video_ids": ["gl1", "gl-b"], "library": 0})
        self.assertEqual((code, r.get("error")), (400, "Pick videos from one library"))
        code, r = self.call("/api/goal", {"title": "All, categories", "categories": ["Goal Topic"], "library": 0})
        self.assertEqual((code, r.get("error")), (400, "Choose a library first: categories belong to one library"))
        code, r = self.call("/api/goal", {"title": "Other library's category", "categories": ["Second Topic"], "library": 1})
        self.assertEqual((code, r.get("error")), (400, "Unknown category"))
        code, r = self.call("/api/goal", {"title": "All, videos", "video_ids": ["gl-b"], "library": 0})
        self.assertEqual((code, r["goal"]["library_id"]), (200, second))   # library 0: the first video's library
        code, r = self.call("/api/goal", {"title": "Second", "categories": ["Second Topic"], "library": second})
        self.assertEqual((code, r["goal"]["library_id"]), (200, second))
        state_ids = lambda lib: [g["id"] for g in self.call(f"/api/state?library={lib}")[1]["goals"]]
        self.assertIn(r["goal"]["id"], state_ids(second))
        self.assertNotIn(r["goal"]["id"], state_ids(1))
        self.assertIn(r["goal"]["id"], state_ids(0))

    def test_update_reach_and_delete(self):
        gid = self.call("/api/goal", {"title": "Before", "categories": ["Goal Topic"]})[1]["goal"]["id"]
        code, r = self.call("/api/goal/update", {"id": gid, "title": " After ", "due": "2027-02-01"})
        self.assertEqual(code, 200)
        self.assertEqual((r["goal"]["title"], r["goal"]["due"], r["goal"]["categories"]), ("After", "2027-02-01", ["Goal Topic"]))
        code, r = self.call("/api/goal/update", {"id": gid, "due": None, "video_ids": ["gl3"], "categories": []})
        self.assertEqual((r["goal"]["due"], r["goal"]["categories"], r["goal"]["video_ids"]), (None, [], ["gl3"]))
        code, r = self.call("/api/goal/update", {"id": gid, "video_ids": []})   # would leave nothing
        self.assertEqual((code, r.get("error")), (400, "Pick categories or videos for this goal"))
        for bad in ({"title": ""}, {"due": "soon"}, {"reached": "yes"}, {"reached": 1}, {"categories": ["Nope"]}):
            self.assertEqual(self.call("/api/goal/update", {"id": gid, **bad})[0], 400, bad)
        self.assertEqual(storage.get_goal(gid)["title"], "After")   # bad updates changed nothing
        code, r = self.call("/api/goal/update", {"id": gid, "reached": True})
        self.assertIsNotNone(r["goal"]["reached_at"])
        code, r = self.call("/api/goal/update", {"id": gid, "reached": False})
        self.assertIsNone(r["goal"]["reached_at"])
        self.assertEqual(self.call("/api/goal/delete", {"id": gid}), (200, {"ok": True}))
        self.assertIsNone(storage.get_goal(gid))
        self.assertEqual(len(storage.get_library()) >= 3, True)   # the videos stay
        for unknown in (gid, 999999, "1", None, True):
            self.assertEqual(self.call("/api/goal/update", {"id": unknown, "title": "x"})[0], 404, unknown)
            self.assertEqual(self.call("/api/goal/delete", {"id": unknown})[0], 404, unknown)

    def test_category_rename_and_delete_update_goals(self):
        gid = self.call("/api/goal", {"title": "Follow", "categories": ["Goal Topic", "Other Topic"], "library": 1})[1]["goal"]["id"]
        code, r = self.call("/api/categories/rename", {"old": "Goal Topic", "new": "Goal Topic Renamed", "library": 1})
        self.assertEqual(code, 200)
        self.assertEqual(storage.get_goal(gid)["categories"], ["Goal Topic Renamed", "Other Topic"])
        code, r = self.call("/api/categories/delete", {"name": "Other Topic", "library": 1})
        self.assertEqual(code, 200)
        self.assertEqual(storage.get_goal(gid)["categories"], ["Goal Topic Renamed"])
        self.call("/api/categories/rename", {"old": "Goal Topic Renamed", "new": "Goal Topic", "library": 1})


if __name__ == "__main__":
    unittest.main()
