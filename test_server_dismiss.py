"""Testes do endpoint POST /api/jobs/{jobId}/dismiss.

Cobre a operação de domínio (operations.dismiss_job) e o contrato HTTP:
autorização via token, idempotência, persistência do estado 'dismissed',
erros padrão da API e ausência de breaking changes nas rotas existentes.
"""

import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import operations
import server
import settings
import storage


def _job(job_id, **overrides):
    base = {"id": job_id, "name": f"Job {job_id}", "enabled": True, "state": "scheduled"}
    base.update(overrides)
    return base


class DismissOperationTest(unittest.TestCase):
    """Testes unitários da operação de domínio operations.dismiss_job."""

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.home = Path(self.temp_dir.name)
        self.original_home = settings.HERMES_HOME
        self.original_profiles = settings.PROFILES_DIR
        settings.HERMES_HOME = self.home
        settings.PROFILES_DIR = self.home / "profiles"
        with storage.PROFILE_LOCKS_GUARD:
            storage.PROFILE_LOCKS.clear()

    def tearDown(self):
        settings.HERMES_HOME = self.original_home
        settings.PROFILES_DIR = self.original_profiles
        self.temp_dir.cleanup()

    def write_jobs(self, profile, jobs):
        path = storage.profile_jobs_path(profile)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"jobs": jobs}) + "\n", encoding="utf-8")
        return path

    def read_jobs(self, profile):
        return json.loads(storage.profile_jobs_path(profile).read_text(encoding="utf-8"))["jobs"]

    def test_dismiss_sets_state_and_disables_job(self):
        self.write_jobs("default", [_job("j1")])

        with mock.patch.object(operations.runner, "run_hermes", return_value={"ok": True}):
            result = operations.dismiss_job("default", "j1")

        self.assertTrue(result["ok"])
        self.assertEqual(result["action"], "dismiss")
        self.assertFalse(result["idempotent"])
        job = self.read_jobs("default")[0]
        self.assertEqual(job["state"], "dismissed")
        self.assertFalse(job["enabled"])
        self.assertIsNone(job["next_run_at"])
        self.assertIsNotNone(job["dismissed_at"])
        self.assertIn("dashboard", job["dismissed_reason"])

    def test_dismiss_is_idempotent_on_already_dismissed_job(self):
        self.write_jobs("default", [_job("j1", state="dismissed", enabled=False, dismissed_at="2026-01-01T00:00:00+00:00")])

        run_calls = mock.Mock()
        with mock.patch.object(operations.runner, "run_hermes", run_calls):
            result = operations.dismiss_job("default", "j1")

        self.assertTrue(result["ok"])
        self.assertTrue(result["idempotent"])
        self.assertIsNone(result["backup"])
        self.assertNotIn("tick", result)
        run_calls.assert_not_called()
        # dismissed_at original preservado — não sobrescreve em chamada idempotente
        job = self.read_jobs("default")[0]
        self.assertEqual(job["dismissed_at"], "2026-01-01T00:00:00+00:00")

    def test_dismiss_raises_keyerror_for_missing_job(self):
        self.write_jobs("default", [_job("j1")])
        with self.assertRaises(KeyError):
            operations.dismiss_job("default", "nonexistent")


class DismissHTTPTest(unittest.TestCase):
    """Testes de integração do endpoint HTTP."""

    @classmethod
    def setUpClass(cls):
        cls.httpd = server.CronobsHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=2)

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.home = Path(self.temp_dir.name)
        self._orig_home = settings.HERMES_HOME
        self._orig_profiles = settings.PROFILES_DIR
        settings.HERMES_HOME = self.home
        settings.PROFILES_DIR = self.home / "profiles"
        with storage.PROFILE_LOCKS_GUARD:
            storage.PROFILE_LOCKS.clear()
        path = storage.profile_jobs_path("default")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"jobs": [_job("job-a"), _job("job-b", state="dismissed", enabled=False)]}) + "\n", encoding="utf-8")
        self._patcher = mock.patch.object(operations.runner, "run_hermes", return_value={"ok": True})
        self._patcher.start()

    def tearDown(self):
        self._patcher.stop()
        settings.HERMES_HOME = self._orig_home
        settings.PROFILES_DIR = self._orig_profiles
        self.temp_dir.cleanup()

    def request(self, method, path, *, headers=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        request_headers = dict(headers or {})
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode("utf-8")
            request_headers.setdefault("Content-Type", "application/json")
        conn.request(method, path, body=body, headers=request_headers)
        response = conn.getresponse()
        response_body = response.read()
        status = response.status
        result = status, dict(response.getheaders()), response_body
        conn.close()
        return result

    def auth_headers(self):
        return {
            "Host": f"127.0.0.1:{self.port}",
            "Origin": f"http://127.0.0.1:{self.port}",
            server.API_TOKEN_HEADER: server.API_TOKEN,
        }

    def test_dismiss_returns_200_and_persists_state(self):
        status, _, body = self.request("POST", "/api/jobs/job-a/dismiss", headers=self.auth_headers(), body={})

        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["action"], "dismiss")
        self.assertFalse(payload["idempotent"])
        self.assertEqual(payload["job"]["state"], "dismissed")

        jobs = json.loads(storage.profile_jobs_path("default").read_text(encoding="utf-8"))["jobs"]
        dismissed = next(j for j in jobs if j["id"] == "job-a")
        self.assertEqual(dismissed["state"], "dismissed")
        self.assertFalse(dismissed["enabled"])

    def test_dismiss_is_idempotent_over_http(self):
        # Segunda chamada no mesmo job deve ser idempotente
        self.request("POST", "/api/jobs/job-b/dismiss", headers=self.auth_headers(), body={})
        status, _, body = self.request("POST", "/api/jobs/job-b/dismiss", headers=self.auth_headers(), body={})

        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["idempotent"])
        self.assertIsNone(payload["backup"])

    def test_dismiss_requires_token(self):
        headers = self.auth_headers()
        del headers[server.API_TOKEN_HEADER]
        status, _, body = self.request("POST", "/api/jobs/job-a/dismiss", headers=headers, body={})

        self.assertEqual(status, 403)
        self.assertIn("Token administrativo", json.loads(body)["error"])

    def test_dismiss_rejects_external_origin(self):
        headers = self.auth_headers()
        headers["Origin"] = "http://evil.com"
        status, _, body = self.request("POST", "/api/jobs/job-a/dismiss", headers=headers, body={})

        self.assertEqual(status, 403)
        self.assertIn("Origin", json.loads(body)["error"])

    def test_dismiss_missing_job_returns_error(self):
        status, _, body = self.request("POST", "/api/jobs/ghost/dismiss", headers=self.auth_headers(), body={})

        self.assertEqual(status, 400)
        payload = json.loads(body)
        self.assertFalse(payload["ok"])
        self.assertIn("não encontrado", payload["error"])

    def test_existing_routes_not_broken(self):
        """As rotas /api/job/* existentes não devem ter sido quebradas."""
        status, _, body = self.request("POST", "/api/job/status", headers=self.auth_headers(),
                                       body={"profile": "default", "id": "job-a", "action": "pause"})
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)["ok"])

    def test_dismiss_with_query_string(self):
        status, _, body = self.request("POST", "/api/jobs/job-a/dismiss?foo=bar", headers=self.auth_headers(), body={})
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)["ok"])


if __name__ == "__main__":
    unittest.main()
