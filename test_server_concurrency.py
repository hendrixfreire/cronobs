import threading
import time
import unittest

import server


class ProfileLocksTest(unittest.TestCase):
    def setUp(self):
        with server.PROFILE_LOCKS_GUARD:
            server.PROFILE_LOCKS.clear()

    def test_serializes_same_profile(self):
        first_entered = threading.Event()
        release_first = threading.Event()
        second_entered = threading.Event()

        def first_worker():
            with server.profile_locks("default"):
                first_entered.set()
                release_first.wait(timeout=2)

        def second_worker():
            with server.profile_locks("default"):
                second_entered.set()

        first = threading.Thread(target=first_worker)
        second = threading.Thread(target=second_worker)
        first.start()
        self.assertTrue(first_entered.wait(timeout=1))
        second.start()

        self.assertFalse(second_entered.wait(timeout=0.05))
        release_first.set()
        self.assertTrue(second_entered.wait(timeout=1))
        first.join(timeout=1)
        second.join(timeout=1)

    def test_different_profiles_can_progress_concurrently(self):
        first_entered = threading.Event()
        release_first = threading.Event()
        second_entered = threading.Event()

        def first_worker():
            with server.profile_locks("analista"):
                first_entered.set()
                release_first.wait(timeout=2)

        def second_worker():
            with server.profile_locks("engenheiro"):
                second_entered.set()

        first = threading.Thread(target=first_worker)
        second = threading.Thread(target=second_worker)
        first.start()
        self.assertTrue(first_entered.wait(timeout=1))
        second.start()

        self.assertTrue(second_entered.wait(timeout=1))
        release_first.set()
        first.join(timeout=1)
        second.join(timeout=1)


class BackgroundOperationTest(unittest.TestCase):
    def setUp(self):
        with server.OPERATIONS_GUARD:
            server.OPERATIONS.clear()

    def wait_for_terminal_state(self, operation_id):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            operation = server.get_operation(operation_id)
            if operation["status"] in ("completed", "failed"):
                return operation
            time.sleep(0.01)
        self.fail("operação não chegou a um estado terminal")

    def test_successful_operation_lifecycle(self):
        started = threading.Event()
        release = threading.Event()

        def runner():
            started.set()
            release.wait(timeout=2)
            return {"ok": True, "stdout": "done"}

        created = server.start_background_operation("test", "default", "job-1", runner)
        self.assertIn(created["status"], ("queued", "running"))
        self.assertTrue(started.wait(timeout=1))
        self.assertEqual(server.get_operation(created["id"])["status"], "running")

        release.set()
        finished = self.wait_for_terminal_state(created["id"])
        self.assertEqual(finished["status"], "completed")
        self.assertEqual(finished["result"]["stdout"], "done")
        self.assertIsNotNone(finished["started_at"])
        self.assertIsNotNone(finished["finished_at"])

    def test_failed_command_becomes_failed_operation(self):
        created = server.start_background_operation(
            "test",
            "default",
            "job-2",
            lambda: {"ok": False, "stderr": "command failed", "returncode": 1},
        )

        finished = self.wait_for_terminal_state(created["id"])
        self.assertEqual(finished["status"], "failed")
        self.assertEqual(finished["error"], "command failed")

    def test_exception_becomes_failed_operation(self):
        def runner():
            raise RuntimeError("unexpected failure")

        created = server.start_background_operation("test", "default", "job-3", runner)
        finished = self.wait_for_terminal_state(created["id"])

        self.assertEqual(finished["status"], "failed")
        self.assertEqual(finished["error"], "unexpected failure")

    def test_server_uses_threading_http_server(self):
        self.assertTrue(issubclass(server.CronobsHTTPServer, server.http.server.ThreadingHTTPServer))
        self.assertTrue(server.CronobsHTTPServer.daemon_threads)


if __name__ == "__main__":
    unittest.main()
