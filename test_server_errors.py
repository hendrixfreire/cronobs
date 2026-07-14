import json
import tempfile
import unittest
from pathlib import Path

import server


class JobsReportTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.home = Path(self.temp_dir.name)
        self.original_home = server.HERMES_HOME
        self.original_profiles = server.PROFILES_DIR
        server.HERMES_HOME = self.home
        server.PROFILES_DIR = self.home / "profiles"

    def tearDown(self):
        server.HERMES_HOME = self.original_home
        server.PROFILES_DIR = self.original_profiles
        self.temp_dir.cleanup()

    def write_jobs(self, profile, payload):
        if profile == "default":
            path = self.home / "cron" / "jobs.json"
        else:
            path = self.home / "profiles" / profile / "cron" / "jobs.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(payload, str):
            path.write_text(payload, encoding="utf-8")
        else:
            path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_preserves_valid_profiles_when_another_file_is_invalid(self):
        self.write_jobs("default", {"jobs": [{"id": "healthy", "name": "Healthy"}]})
        broken_path = self.write_jobs("broken", "{invalid json")

        report = server.get_all_jobs_report()

        self.assertTrue(report["partial"])
        self.assertEqual([job["id"] for job in report["jobs"]], ["healthy"])
        self.assertEqual(report["jobs"][0]["_profile"], "default")
        self.assertEqual(len(report["errors"]), 1)
        self.assertEqual(report["errors"][0]["profile"], "broken")
        self.assertEqual(report["errors"][0]["path"], str(broken_path))
        self.assertEqual(report["errors"][0]["error_type"], "JSONDecodeError")

    def test_reports_invalid_root_shape(self):
        self.write_jobs("default", [])

        report = server.get_all_jobs_report()

        self.assertEqual(report["jobs"], [])
        self.assertTrue(report["partial"])
        self.assertIn("raiz do jobs.json", report["errors"][0]["error"])

    def test_skips_invalid_job_entry_and_keeps_valid_entries(self):
        self.write_jobs("default", {"jobs": ["invalid", {"id": "valid"}]})

        report = server.get_all_jobs_report()

        self.assertEqual([job["id"] for job in report["jobs"]], ["valid"])
        self.assertEqual(len(report["errors"]), 1)
        self.assertIn("índice 0", report["errors"][0]["error"])

    def test_report_without_files_is_a_valid_empty_result(self):
        report = server.get_all_jobs_report()

        self.assertEqual(report, {"jobs": [], "errors": [], "partial": False})


class OperationResultTest(unittest.TestCase):
    def test_marks_scheduler_failure_as_partial_success(self):
        result = server.operation_result_with_ticks(
            {"ok": True, "action": "update"},
            scheduler_tick={"ok": False, "stderr": "scheduler unavailable", "returncode": 1},
        )

        self.assertTrue(result["ok"])
        self.assertTrue(result["partial"])
        self.assertEqual(result["warnings"][0]["code"], "scheduler_sync_failed")
        self.assertEqual(result["warnings"][0]["message"], "scheduler unavailable")

    def test_marks_successful_scheduler_sync_as_complete(self):
        result = server.operation_result_with_ticks(
            {"ok": True, "action": "update"},
            scheduler_tick={"ok": True, "returncode": 0},
        )

        self.assertFalse(result["partial"])
        self.assertEqual(result["warnings"], [])


if __name__ == "__main__":
    unittest.main()
