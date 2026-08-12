"""Testes do Item 6: visão operacional de falhas.

Cobrem a classificação de saúde por job, o agregado exposto ao dashboard e a
segurança das mensagens de erro que chegam ao frontend.
"""

import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

import server
import domain
import settings
import storage


def job(**overrides):
    base = {
        "id": "job-1",
        "name": "Job 1",
        "enabled": True,
        "state": "scheduled",
        "last_run_at": "2026-07-14T10:00:00-03:00",
        "last_status": "ok",
        "next_run_at": "2026-07-14T11:00:00-03:00",
    }
    base.update(overrides)
    return base


class JobHealthTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime.fromisoformat("2026-07-14T10:30:00-03:00")

    def test_healthy_job_has_no_flags(self):
        health = domain.job_health(job(), self.now)

        self.assertEqual(health["severity"], "ok")
        self.assertFalse(health["needs_attention"])
        self.assertEqual(health["flags"], [])
        self.assertEqual(health["errors"], [])

    def test_run_error_is_reported_with_message_and_timestamp(self):
        health = domain.job_health(
            job(last_status="error", last_error="Script exited with code 1"),
            self.now,
        )

        self.assertEqual(health["severity"], "error")
        self.assertTrue(health["needs_attention"])
        self.assertIn("run_error", health["flags"])
        self.assertEqual(len(health["errors"]), 1)
        error = health["errors"][0]
        self.assertEqual(error["source"], "run")
        self.assertEqual(error["message"], "Script exited with code 1")
        self.assertEqual(error["at"], "2026-07-14T10:00:00-03:00")
        self.assertFalse(error["truncated"])

    def test_error_status_without_message_still_reports_a_readable_error(self):
        health = domain.job_health(job(last_status="error"), self.now)

        self.assertIn("run_error", health["flags"])
        self.assertEqual(len(health["errors"]), 1)
        self.assertTrue(health["errors"][0]["message"])

    def test_delivery_error_is_separate_from_run_error(self):
        health = domain.job_health(
            job(last_status="ok", last_delivery_error="telegram: 401 unauthorized"),
            self.now,
        )

        self.assertEqual(health["severity"], "error")
        self.assertIn("delivery_error", health["flags"])
        self.assertNotIn("run_error", health["flags"])
        self.assertEqual(health["errors"][0]["source"], "delivery")

    def test_long_error_is_truncated_and_flagged(self):
        health = domain.job_health(job(last_error="x" * 5000), self.now)

        error = health["errors"][0]
        self.assertEqual(len(error["message"]), settings.ERROR_MESSAGE_LIMIT)
        self.assertTrue(error["truncated"])
        self.assertEqual(error["length"], 5000)

    def test_overdue_job_reports_delay_in_seconds(self):
        past = (self.now - timedelta(hours=2)).isoformat()
        health = domain.job_health(job(next_run_at=past), self.now)

        self.assertEqual(health["severity"], "warning")
        self.assertTrue(health["needs_attention"])
        self.assertIn("overdue", health["flags"])
        self.assertAlmostEqual(health["overdue_seconds"], 7200, delta=2)

    def test_recent_schedule_inside_grace_window_is_not_overdue(self):
        recent = (self.now - timedelta(seconds=settings.OVERDUE_GRACE_SECONDS - 10)).isoformat()
        health = domain.job_health(job(next_run_at=recent), self.now)

        self.assertNotIn("overdue", health["flags"])
        self.assertEqual(health["severity"], "ok")

    def test_active_job_without_next_run_needs_attention(self):
        health = domain.job_health(job(next_run_at=None), self.now)

        self.assertEqual(health["severity"], "warning")
        self.assertIn("no_next_run", health["flags"])

    def test_paused_job_is_not_overdue_or_missing_next_run(self):
        past = (self.now - timedelta(days=3)).isoformat()
        health = domain.job_health(
            job(enabled=False, state="paused", next_run_at=past),
            self.now,
        )

        self.assertNotIn("overdue", health["flags"])
        self.assertNotIn("no_next_run", health["flags"])
        self.assertFalse(health["needs_attention"])

    def test_paused_job_keeps_reporting_last_run_error(self):
        health = domain.job_health(
            job(enabled=False, state="paused", last_status="error", last_error="boom"),
            self.now,
        )

        self.assertEqual(health["severity"], "error")
        self.assertTrue(health["needs_attention"])

    def test_never_ran_is_informative_and_does_not_demand_attention(self):
        health = domain.job_health(job(last_run_at=None, last_status=None), self.now)

        self.assertIn("never_ran", health["flags"])
        self.assertFalse(health["needs_attention"])
        self.assertEqual(health["severity"], "ok")

    def test_invalid_next_run_does_not_raise_and_counts_as_missing(self):
        health = domain.job_health(job(next_run_at="não é uma data"), self.now)

        self.assertIn("no_next_run", health["flags"])

    def test_naive_timestamp_is_interpreted_in_local_time(self):
        naive = (self.now - timedelta(hours=5)).replace(tzinfo=None).isoformat()
        parsed = domain.parse_iso_datetime(naive)

        self.assertIsNotNone(parsed)
        self.assertIsNotNone(parsed.tzinfo)


class HealthSummaryTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.home = Path(self.temp_dir.name)
        self.original_home = settings.HERMES_HOME
        self.original_profiles = settings.PROFILES_DIR
        settings.HERMES_HOME = self.home
        settings.PROFILES_DIR = self.home / "profiles"

    def tearDown(self):
        settings.HERMES_HOME = self.original_home
        settings.PROFILES_DIR = self.original_profiles
        self.temp_dir.cleanup()

    def write_jobs(self, profile, jobs):
        if profile == "default":
            path = self.home / "cron" / "jobs.json"
        else:
            path = self.home / "profiles" / profile / "cron" / "jobs.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"jobs": jobs}), encoding="utf-8")

    def test_report_exposes_health_per_job_and_aggregate(self):
        far_future = (datetime.now().astimezone() + timedelta(days=1)).isoformat()
        long_past = (datetime.now().astimezone() - timedelta(days=1)).isoformat()
        self.write_jobs("default", [
            job(id="ok-1", next_run_at=far_future),
            job(id="failing", last_status="error", last_error="boom", next_run_at=far_future),
        ])
        self.write_jobs("other", [
            job(id="late", next_run_at=long_past),
        ])

        report = storage.get_all_jobs_report()
        by_id = {item["id"]: item["_health"] for item in report["jobs"]}

        self.assertEqual(by_id["ok-1"]["severity"], "ok")
        self.assertEqual(by_id["failing"]["severity"], "error")
        self.assertEqual(by_id["late"]["severity"], "warning")

        summary = report["health"]
        self.assertEqual(summary["total"], 3)
        self.assertEqual(summary["needs_attention"], 2)
        self.assertEqual(summary["error"], 1)
        self.assertEqual(summary["warning"], 1)
        self.assertEqual(summary["ok"], 1)
        self.assertEqual(summary["run_error"], 1)
        self.assertEqual(summary["overdue"], 1)

    def test_invalid_profile_does_not_break_the_health_aggregate(self):
        self.write_jobs("default", [job(id="ok-1")])
        broken = self.home / "profiles" / "broken" / "cron" / "jobs.json"
        broken.parent.mkdir(parents=True, exist_ok=True)
        broken.write_text("{invalid", encoding="utf-8")

        report = storage.get_all_jobs_report()

        self.assertTrue(report["partial"])
        self.assertEqual(report["health"]["total"], 1)

    def test_public_job_copy_carries_health(self):
        item = domain.job_public_copy(job(last_status="error", last_error="boom"), "default")

        self.assertEqual(item["_health"]["severity"], "error")
        self.assertEqual(item["_profile"], "default")


if __name__ == "__main__":
    unittest.main()
