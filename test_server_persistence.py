import json
import re
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

import server
import operations
import settings
import storage


class PersistenceTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.home = Path(self.temp_dir.name)
        self.original_home = settings.HERMES_HOME
        self.original_profiles = settings.PROFILES_DIR
        self.original_retention = settings.BACKUP_RETENTION_LIMIT
        settings.HERMES_HOME = self.home
        settings.PROFILES_DIR = self.home / "profiles"
        settings.BACKUP_RETENTION_LIMIT = 100
        with storage.PROFILE_LOCKS_GUARD:
            storage.PROFILE_LOCKS.clear()

    def tearDown(self):
        settings.HERMES_HOME = self.original_home
        settings.PROFILES_DIR = self.original_profiles
        settings.BACKUP_RETENTION_LIMIT = self.original_retention
        self.temp_dir.cleanup()

    def path_for(self, profile):
        return storage.profile_jobs_path(profile)

    def write_jobs(self, profile, jobs):
        path = self.path_for(profile)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"jobs": jobs}) + "\n", encoding="utf-8")
        return path

    def read_jobs(self, profile):
        return json.loads(self.path_for(profile).read_text(encoding="utf-8"))["jobs"]

    def test_two_writes_create_distinct_unique_backups(self):
        self.write_jobs("default", [{"id": "initial"}])

        with mock.patch.object(storage, "datetime") as datetime_mock:
            datetime_mock.now.return_value = datetime(2026, 7, 14, 12, 0, 0, 123456)
            first = storage.write_jobs_data("default", {"jobs": [{"id": "first"}]})
            second = storage.write_jobs_data("default", {"jobs": [{"id": "second"}]})

        self.assertNotEqual(first, second)
        self.assertTrue(Path(first).exists())
        self.assertTrue(Path(second).exists())
        pattern = r"^jobs-\d{8}-\d{6}-\d{6}-[0-9a-f]{12}\.json$"
        self.assertRegex(Path(first).name, pattern)
        self.assertRegex(Path(second).name, pattern)
        self.assertTrue(Path(first).name.startswith("jobs-20260714-120000-123456-"))
        self.assertTrue(Path(second).name.startswith("jobs-20260714-120000-123456-"))

    def test_move_rolls_back_destination_if_source_replace_fails(self):
        source_path = self.write_jobs("default", [{"id": "job-1", "name": "Job"}])
        target_path = self.write_jobs("target", [])
        source_before = source_path.read_bytes()
        target_before = target_path.read_bytes()
        real_replace = storage.replace_staged_file
        calls = []

        def fail_second_replace(staged_path, final_path):
            calls.append(final_path)
            if len(calls) == 2:
                raise OSError("simulated source failure")
            real_replace(staged_path, final_path)

        with mock.patch.object(storage, "replace_staged_file", side_effect=fail_second_replace):
            with self.assertRaisesRegex(OSError, "simulated source failure"):
                operations.move_job("default", "job-1", "target")

        self.assertEqual(source_path.read_bytes(), source_before)
        self.assertEqual(target_path.read_bytes(), target_before)
        self.assertEqual([job["id"] for job in self.read_jobs("default")], ["job-1"])
        self.assertEqual(self.read_jobs("target"), [])

    def test_move_removes_new_destination_file_during_rollback(self):
        source_path = self.write_jobs("default", [{"id": "job-1"}])
        target_path = self.path_for("new-profile")
        source_before = source_path.read_bytes()
        real_replace = storage.replace_staged_file
        replace_count = 0

        def fail_second_replace(staged_path, final_path):
            nonlocal replace_count
            replace_count += 1
            if replace_count == 2:
                raise OSError("simulated source failure")
            real_replace(staged_path, final_path)

        with mock.patch.object(storage, "replace_staged_file", side_effect=fail_second_replace):
            with self.assertRaises(OSError):
                operations.move_job("default", "job-1", "new-profile")

        self.assertEqual(source_path.read_bytes(), source_before)
        self.assertFalse(target_path.exists())

    def test_final_file_is_validated_after_atomic_replace(self):
        path = self.write_jobs("default", [{"id": "initial"}])
        validated = []
        real_validate = storage.validate_jobs_path

        def record_validation(candidate):
            validated.append(candidate)
            return real_validate(candidate)

        with mock.patch.object(storage, "validate_jobs_path", side_effect=record_validation):
            storage.write_jobs_data("default", {"jobs": [{"id": "changed"}]})

        self.assertIn(path, validated)
        self.assertEqual(self.read_jobs("default")[0]["id"], "changed")

    def test_backup_retention_keeps_only_configured_limit(self):
        self.write_jobs("default", [{"id": "initial"}])
        settings.BACKUP_RETENTION_LIMIT = 2

        for number in range(4):
            storage.write_jobs_data("default", {"jobs": [{"id": str(number)}]})

        backups = list((self.path_for("default").parent / "backups").glob("jobs-*.json"))
        self.assertEqual(len(backups), 2)

    def test_safe_backup_path_accepts_legacy_and_unique_names(self):
        backups_dir = self.path_for("default").parent / "backups"
        backups_dir.mkdir(parents=True, exist_ok=True)
        names = [
            "jobs-20260714-120000.json",
            "jobs-20260714-120000-123456-abcdef123456.json",
        ]
        for name in names:
            (backups_dir / name).write_text('{"jobs": []}\n', encoding="utf-8")
            self.assertEqual(storage.safe_backup_path("default", name), backups_dir / name)


class KanbanBatchContractTest(unittest.TestCase):
    def test_batch_preserves_failures_and_identifies_each_result(self):
        source = (Path(server.__file__).parent / "static" / "dashboard.js").read_text(encoding="utf-8")
        match = re.search(
            r"async function commitKanbanEdits\(\) \{(?P<body>.*?)\n\}\n\nfunction renderKanban",
            source,
            re.S,
        )
        self.assertIsNotNone(match)
        body = match.group("body")
        self.assertIn("pendingKanbanEdits.delete(jobId)", body)
        self.assertNotIn("pendingKanbanEdits.clear()", body)
        # Os rótulos são traduzidos; o contrato é identificar cada resultado.
        self.assertIn("t('eapp')", body)
        self.assertIn("t('enapp')", body)
        self.assertIn("failed.push", body)


if __name__ == "__main__":
    unittest.main()
