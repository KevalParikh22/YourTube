import threading
import time
import unittest
from unittest import mock

import dashboard
import llm


def wait_until(cond, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.01)
    return False


class QueueTest(unittest.TestCase):
    def setUp(self):
        # Tasks of these kinds update the meaning index afterwards; keep the real model out of tests
        for patcher in (mock.patch("embedder.run_embed", return_value=True), mock.patch("embedder.available", return_value=False),
                        mock.patch("dashboard.lane_for", return_value="youtube")):   # the old one-lane tests share a lane
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_tasks_run_in_order_one_at_a_time(self):
        job, gate, order = dashboard.Job(), threading.Event(), []

        def task(name, block=False):
            def fn():
                order.append(name)
                if block:
                    gate.wait(5)
                print(f"did {name}")
                return name != "b"
            return fn
        first = job.start("details", "A", task("a", block=True))
        self.assertEqual(first["position"], 0)
        self.assertTrue(wait_until(lambda: job.snapshot()["running"]))
        second = job.start("rate", "B", task("b"))
        third = job.start("rate", "C", task("c"))
        self.assertEqual((second["position"], third["position"]), (1, 2))
        self.assertIsNone(job.start("rate", "B", task("b")))                     # the same task isn't queued twice
        self.assertEqual([t["label"] for t in job.snapshot()["queue"]], ["B", "C"])
        self.assertEqual(order, ["a"])                                            # nothing else starts meanwhile
        gate.set()
        self.assertTrue(wait_until(lambda: len(job.snapshot()["recent"]) == 3))
        snap = job.snapshot()
        self.assertEqual(order, ["a", "b", "c"])
        self.assertEqual([(t["label"], t["ok"]) for t in snap["recent"]], [("C", True), ("B", False), ("A", True)])
        self.assertIn("did c", snap["log"])                                       # the last task's own output
        self.assertNotIn("did a", snap["log"])

    def test_keys_tell_per_video_tasks_apart_and_queued_ones_can_be_removed(self):
        job, gate = dashboard.Job(), threading.Event()
        job.start("asr", "Transcribe", lambda: gate.wait(5))
        self.assertTrue(wait_until(lambda: job.snapshot()["running"]))
        one = job.start("rate", "Rate", lambda: True, key=["v1"])
        two = job.start("rate", "Rate", lambda: True, key=["v2"])
        self.assertIsNotNone(two)
        self.assertIsNone(job.start("rate", "Rate", lambda: True, key=["v1"]))
        self.assertTrue(job.request_stop(one["id"]))                              # removed before it started
        self.assertEqual([t["id"] for t in job.snapshot()["queue"]], [two["id"]])
        self.assertTrue(job.request_stop())                                       # stops the running one
        self.assertFalse(job.stop_requested())                                    # outside a task: never "stopping"
        self.assertTrue(job.snapshot()["stopping"])
        gate.set()
        self.assertTrue(wait_until(lambda: not job.snapshot()["running"] and not job.snapshot()["queue"]))
        self.assertTrue(job.snapshot()["recent"][-1]["stopped"])


class LaneTest(unittest.TestCase):
    def setUp(self):
        for patcher in (mock.patch("embedder.run_embed", return_value=True), mock.patch("embedder.available", return_value=True),
                        mock.patch("llm.media_provider", create=True, return_value="local")):
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_local_and_cloud_tasks_run_together_and_keep_their_own_logs(self):
        job, gate, both = dashboard.Job(), threading.Event(), threading.Barrier(2, timeout=5)

        def task(name):
            def fn():
                print(f"start {name}")
                both.wait()                      # only passes when the other lane's task runs at the same time
                if name == "cloud":              # a helper thread inside the task prints into the same log
                    import contextvars
                    t = threading.Thread(target=contextvars.copy_context().run, args=(print, "helper line"))
                    t.start(); t.join()
                gate.wait(5)
                print(f"end {name}")
                return True
            return fn
        a = job.start("asr", "Transcribe", task("local"), lane="local")
        b = job.start("rate", "Rate", task("cloud"), lane="cloud")
        c = job.start("pull", "Download", lambda: True, lane="local")
        self.assertEqual((a["position"], b["position"], c["position"]), (0, 0, 1))
        self.assertTrue(wait_until(lambda: sum(l["running"] for l in job.snapshot()["lanes"]) == 2))
        snap = job.snapshot()
        self.assertEqual([t["lane"] for t in snap["queue"]], ["local"])         # the second local task waits
        logs = {l["lane"]: l["log"] for l in snap["lanes"]}
        self.assertTrue(wait_until(lambda: "helper line" in {l["lane"]: l["log"] for l in job.snapshot()["lanes"]}["cloud"]))
        self.assertNotIn("cloud", logs["local"])
        self.assertNotIn("local", logs["cloud"])
        gate.set()
        self.assertTrue(wait_until(lambda: len([t for t in job.snapshot()["recent"] if t["kind"] != "embed"]) == 3))

    def test_stop_one_lane_or_all(self):
        job, gate = dashboard.Job(), threading.Event()
        seen = {}

        def fn(name):
            def run():
                gate.wait(5)
                seen[name] = job.stop_requested()
                return True
            return run
        one = job.start("asr", "A", fn("a"), lane="local")
        job.start("rate", "B", fn("b"), lane="cloud")
        self.assertTrue(wait_until(lambda: sum(l["running"] for l in job.snapshot()["lanes"]) == 2))
        self.assertTrue(job.request_stop(one["id"]))
        self.assertEqual({l["lane"]: l["stopping"] for l in job.snapshot()["lanes"]}, {"youtube": False, "local": True, "cloud": False})
        gate.set()
        self.assertTrue(wait_until(lambda: len(seen) == 2))
        self.assertEqual(seen, {"a": True, "b": False})
        gate.clear()
        job.start("asr", "C", lambda: gate.wait(5) and False, lane="local")
        job.start("rate", "D", lambda: gate.wait(5) and False, lane="cloud")
        self.assertTrue(wait_until(lambda: sum(l["running"] for l in job.snapshot()["lanes"]) == 2))
        self.assertTrue(job.request_stop())
        self.assertTrue(all(l["stopping"] for l in job.snapshot()["lanes"] if l["running"]))
        gate.set()

    def test_auto_embed_is_off_by_default(self):
        self.assertFalse(llm.load_settings().get("auto_index"))
        job = dashboard.Job()
        job.start("rate", "R0", lambda: True, lane="cloud")
        self.assertTrue(wait_until(lambda: len(job.snapshot()["recent"]) == 1))
        time.sleep(0.2)
        self.assertEqual(job.snapshot()["queue"], [])
        self.assertFalse(any(l["running"] for l in job.snapshot()["lanes"]))

    def test_auto_embed_is_queued_once(self):
        s = llm.load_settings()
        llm.save_settings({**s, "auto_index": True})
        self.addCleanup(llm.save_settings, s)
        job, gate = dashboard.Job(), threading.Event()
        job.start("embed", "Busy index", lambda: gate.wait(5), lane="local", key="other")
        self.assertTrue(wait_until(lambda: job.snapshot()["running"]))
        job.start("rate", "R1", lambda: True, lane="cloud")
        job.start("sync", "S1", lambda: True, lane="youtube")
        self.assertTrue(wait_until(lambda: len(job.snapshot()["recent"]) == 2))
        # each finished task queues the update just after it shows as finished, so wait for both to have tried
        time.sleep(0.2)
        self.assertEqual([t["label"] for t in job.snapshot()["queue"]], ["Update meaning index"])
        gate.set()
        self.assertTrue(wait_until(lambda: not any(l["running"] for l in job.snapshot()["lanes"]) and not job.snapshot()["queue"]))

    def test_lane_for(self):
        s = {"tasks": {}}
        with mock.patch("llm.media_provider", create=True, side_effect=lambda st, task: {"transcribe": "groq"}.get(task, "local")), \
             mock.patch("llm.is_local", side_effect=lambda st, task: task == "rate"):
            got = {k: dashboard.lane_for(k, s) for k in ("sync", "details", "remove", "pull", "asr", "visual", "embed", "rate",
                                                          "knowledge", "summarize", "suggest", "discover", "weird")}
        self.assertEqual(got, {"sync": "youtube", "details": "youtube", "remove": "youtube", "pull": "local", "asr": "cloud",
                               "visual": "local", "embed": "local", "rate": "local", "knowledge": "local", "summarize": "cloud",
                               "suggest": "cloud", "discover": "cloud", "weird": "youtube"})


class ConcurrentWritesTest(unittest.TestCase):
    def test_a_second_writer_waits_instead_of_failing(self):
        import storage
        from tests.helpers import temp_db, playlist, video
        db = temp_db()
        storage.save_playlist(playlist(), [video("w1")], db_path=db)
        errors = []

        def hold():
            with storage.get_connection(db) as conn:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute("UPDATE videos SET notes = 'a' WHERE video_id = 'w1'")
                time.sleep(1)
                conn.commit()
        t = threading.Thread(target=hold)
        t.start()
        time.sleep(0.2)
        try:
            storage.update_videos(["w1"], notes="b", db_path=db)
        except Exception as e:
            errors.append(e)
        t.join()
        self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()


class TaskUsageLineTest(unittest.TestCase):
    def test_a_task_that_called_a_cloud_ai_ends_its_log_with_the_use(self):
        job = dashboard.Job()
        def task():
            llm.record_usage("rate", "gemini", "gemini-2.5-flash", 2000, 300)
            return True
        job.start("rate", "Rate with usage", task, lane="cloud")
        self.assertTrue(wait_until(lambda: job.snapshot()["recent"]))
        self.assertIn("AI use: 1 cloud call, 2.0k tokens in, 300 out, under $0.01.", job.snapshot()["log"])


class StartTimeTest(unittest.TestCase):
    def later(self, seconds):
        from datetime import datetime, timedelta
        return (datetime.now() + timedelta(seconds=seconds)).isoformat(timespec="seconds")

    def test_task_waits_for_its_start_time_and_later_tasks_run_first(self):
        job, ran = dashboard.Job(), []
        night = job.start("rate", "Night", lambda: ran.append("night") or True, lane="cloud", not_before=self.later(3600))
        job.start("rate", "Now", lambda: ran.append("now") or True, lane="cloud")
        self.assertTrue(wait_until(lambda: ran == ["now"]))
        time.sleep(0.2)
        self.assertEqual(ran, ["now"])
        self.assertEqual([t["not_before"] is not None for t in job.snapshot()["queue"]], [True])
        self.assertTrue(job.run_now(night["id"]))       # Run now: starts without waiting for the hour
        self.assertTrue(wait_until(lambda: ran == ["now", "night"]))
        self.assertFalse(job.run_now(night["id"]))      # no longer waiting

    def test_task_starts_on_its_own_when_the_time_comes(self):
        job, ran = dashboard.Job(), []
        job.start("rate", "Soon", lambda: ran.append(1) or True, lane="cloud", not_before=self.later(1))
        self.assertTrue(wait_until(lambda: ran == [1], timeout=5))

    def test_waiting_task_can_be_removed(self):
        job = dashboard.Job()
        night = job.start("rate", "Night", lambda: True, lane="cloud", not_before=self.later(3600))
        self.assertTrue(job.request_stop(night["id"]))
        self.assertEqual(job.snapshot()["queue"], [])

    def test_next_time(self):
        from datetime import datetime
        self.assertEqual(dashboard._next_time("01:00", datetime(2026, 11, 19, 15, 30)), "2026-11-20T01:00:00")
        self.assertEqual(dashboard._next_time("23:30", datetime(2026, 11, 19, 15, 30)), "2026-11-19T23:30:00")


class NightQueueTest(unittest.TestCase):
    """Night tasks survive a restart, only start inside the window and stop at its end, the rest waiting a day."""
    WINDOW = {"on": True, "minutes": 90, "start": "01:00", "end": "06:00"}

    def setUp(self):
        import storage
        self.storage = storage
        storage.init_db()
        with storage.get_connection() as conn:
            conn.execute("DELETE FROM queued_tasks")
            conn.commit()
        patcher = mock.patch.object(llm, "night_settings", return_value=dict(self.WINDOW))
        patcher.start()
        self.addCleanup(patcher.stop)

    def at(self, seconds):
        from datetime import datetime, timedelta
        return (datetime.now() + timedelta(seconds=seconds)).isoformat(timespec="seconds")

    def rows(self):
        return self.storage.list_queued_tasks()

    def test_in_window(self):
        from datetime import datetime
        day = lambda h, m: datetime(2026, 12, 11, h, m)
        self.assertTrue(dashboard._in_window(day(1, 0), "01:00", "06:00"))
        self.assertFalse(dashboard._in_window(day(6, 0), "01:00", "06:00"))
        self.assertFalse(dashboard._in_window(day(15, 0), "01:00", "06:00"))
        self.assertTrue(dashboard._in_window(day(23, 30), "22:00", "05:00"))   # passes midnight
        self.assertTrue(dashboard._in_window(day(4, 59), "22:00", "05:00"))
        self.assertFalse(dashboard._in_window(day(12, 0), "22:00", "05:00"))

    def test_saved_while_waiting_and_forgotten_when_done(self):
        job, ran = dashboard.Job(), []
        with mock.patch.object(dashboard, "_in_window", return_value=True):
            job.start("rate", "Rate at night", lambda: ran.append(1) or True, lane="cloud", not_before=self.at(1),
                      resume={"since": "s", "ids": ["v1"]})
            self.assertEqual([(r["kind"], r["args"]["ids"]) for r in self.rows()], [("rate", ["v1"])])
            self.assertTrue(wait_until(lambda: ran == [1]))
            self.assertTrue(wait_until(lambda: self.rows() == []))

    def test_removed_waiting_task_is_forgotten(self):
        job = dashboard.Job()
        task = job.start("rate", "Rate at night", lambda: True, lane="cloud", not_before=self.at(3600),
                         resume={"since": "s", "ids": ["v1"]})
        self.assertEqual(len(self.rows()), 1)
        self.assertTrue(job.request_stop(task["id"]))
        self.assertEqual(self.rows(), [])

    def test_due_outside_the_window_waits_for_the_next_night(self):
        job, ran = dashboard.Job(), []
        with mock.patch.object(dashboard, "_in_window", return_value=False):
            job.start("rate", "Rate at night", lambda: ran.append(1) or True, lane="cloud", not_before=self.at(-60),
                      resume={"since": "s", "ids": ["v1"]})
            self.assertTrue(wait_until(lambda: self.rows() and self.rows()[0]["not_before"] > self.at(0)))
            time.sleep(0.2)
        self.assertEqual(ran, [])
        [waiting] = job.snapshot()["queue"]
        self.assertTrue(waiting["not_before"].endswith("T01:00:00"))
        self.assertEqual(self.rows()[0]["not_before"], waiting["not_before"])

    def test_window_end_stops_the_task_and_queues_the_rest_for_the_next_night(self):
        job, started = dashboard.Job(), []
        def task():
            started.append(1)
            return wait_until(job.stop_requested, timeout=5)
        later = {"06:00": self.at(1), "01:00": self.at(3600)}   # the window ends in a second; the next night in an hour
        with mock.patch.object(dashboard, "_in_window", return_value=True), \
                mock.patch.object(dashboard, "_next_time", side_effect=lambda hh_mm, now=None: later[hh_mm]):
            job.start("rate", "Rate at night", task, lane="cloud", not_before=self.at(0), resume={"since": "s", "ids": ["v1"]})
            self.assertTrue(wait_until(lambda: started and job.snapshot()["queue"], timeout=8))
        self.assertIn("The night window has ended", job.snapshot()["log"])
        [waiting] = job.snapshot()["queue"]
        self.assertEqual(waiting["not_before"], later["01:00"])
        self.assertEqual([r["not_before"] for r in self.rows()], [later["01:00"]])   # same saved row, new time

    def test_run_now_runs_to_the_end_outside_the_window(self):
        job, ran = dashboard.Job(), []
        with mock.patch.object(dashboard, "_in_window", return_value=False):
            task = job.start("rate", "Rate at night", lambda: ran.append(1) or True, lane="cloud",
                             not_before=self.at(3600), resume={"since": "s", "ids": ["v1"]})
            self.assertTrue(job.run_now(task["id"]))
            self.assertTrue(wait_until(lambda: ran == [1]))
            self.assertTrue(wait_until(lambda: self.rows() == []))

    def test_restart_queues_saved_tasks_again(self):
        job = dashboard.Job()
        self.storage.save_queued_task("rate", "Rate at night: 1 video", {"since": "s", "ids": ["v1"]}, self.at(-3600))
        self.storage.save_queued_task("summarize", "Later", {"since": "s", "ids": ["v2"]}, self.at(7200))
        self.storage.save_queued_task("unknown-kind", "Old", {"ids": ["v3"]}, self.at(60))
        self.storage.save_queued_task("course", "Broken", {"ids": ["v4"]}, self.at(60))   # per_week missing
        with mock.patch.object(dashboard, "JOB", job), mock.patch.object(dashboard, "_in_window", return_value=False):
            self.assertEqual(dashboard.restore_queued_tasks(), 2)
        queue = {t["label"]: t["not_before"] for t in job.snapshot()["queue"]}
        self.assertTrue(queue["Rate at night: 1 video"].endswith("T01:00:00"))   # missed while off: next night
        self.assertEqual(queue["Later"], self.rows()[1]["not_before"])           # still ahead: unchanged
        self.assertEqual([r["kind"] for r in self.rows()], ["rate", "summarize"])   # unreadable rows dropped

    def test_restart_inside_the_window_runs_a_missed_task_now(self):
        import rater
        job = dashboard.Job()
        self.storage.save_queued_task("rate", "Rate at night", {"since": "s", "ids": ["v1"]}, self.at(-3600))
        with mock.patch.object(dashboard, "JOB", job), mock.patch.object(dashboard, "_in_window", return_value=True), \
                mock.patch.object(rater, "run_rate", return_value=True) as run:
            self.assertEqual(dashboard.restore_queued_tasks(), 1)
            self.assertTrue(wait_until(lambda: run.called and self.rows() == []))
        self.assertEqual(run.call_args.args[0], ["v1"])
