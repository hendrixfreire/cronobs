import http.client
import json
import threading
import unittest

import server
import domain
import runner


class SecurityHelpersTest(unittest.TestCase):
    def test_allows_expected_loopback_hosts(self):
        self.assertTrue(server.request_host_allowed("127.0.0.1:8700"))
        self.assertTrue(server.request_host_allowed("localhost:8700"))
        self.assertTrue(server.request_host_allowed("[::1]:8700"))

    def test_rejects_non_loopback_or_malformed_hosts(self):
        self.assertFalse(server.request_host_allowed("example.com:8700"))
        self.assertFalse(server.request_host_allowed("user@127.0.0.1:8700"))
        self.assertFalse(server.request_host_allowed(""))

    def test_origin_must_match_request_host_and_port(self):
        host = "127.0.0.1:8700"
        self.assertTrue(server.request_origin_allowed("http://127.0.0.1:8700", host))
        self.assertTrue(server.request_origin_allowed(None, host))
        self.assertFalse(server.request_origin_allowed("http://127.0.0.1:9999", host))
        self.assertFalse(server.request_origin_allowed("https://127.0.0.1:8700", host))
        self.assertFalse(server.request_origin_allowed("http://example.com:8700", host))
        self.assertFalse(server.request_origin_allowed("null", host))


class SecurityHTTPTest(unittest.TestCase):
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

    def request(self, method, path, *, headers=None, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        request_headers = dict(headers or {})
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode("utf-8")
            request_headers.setdefault("Content-Type", "application/json")
        connection.request(method, path, body=body, headers=request_headers)
        response = connection.getresponse()
        response_body = response.read()
        result = response.status, dict(response.getheaders()), response_body
        connection.close()
        return result

    def same_origin_headers(self):
        return {
            "Host": f"127.0.0.1:{self.port}",
            "Origin": f"http://127.0.0.1:{self.port}",
        }

    def test_html_contains_process_token_and_disables_cache(self):
        status, headers, body = self.request("GET", "/")
        text = body.decode("utf-8")

        self.assertEqual(status, 200)
        self.assertIn(server.API_TOKEN, text)
        self.assertNotIn(server.API_TOKEN_PLACEHOLDER, text)
        self.assertEqual(headers.get("Cache-Control"), "no-store")
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_rejects_untrusted_host(self):
        status, _, body = self.request("GET", "/api/jobs", headers={"Host": "example.com"})

        self.assertEqual(status, 421)
        self.assertIn("Host não permitido", body.decode("utf-8"))

    def test_rejects_post_without_token(self):
        status, _, body = self.request(
            "POST", "/api/not-found", headers=self.same_origin_headers(), body={}
        )

        self.assertEqual(status, 403)
        self.assertIn("Token administrativo inválido", body.decode("utf-8"))

    def test_rejects_external_origin_even_with_token(self):
        headers = self.same_origin_headers()
        headers["Origin"] = "http://example.com"
        headers[server.API_TOKEN_HEADER] = server.API_TOKEN
        status, _, body = self.request("POST", "/api/not-found", headers=headers, body={})

        self.assertEqual(status, 403)
        self.assertIn("Origin não permitida", body.decode("utf-8"))

    def test_accepts_same_origin_post_with_token(self):
        headers = self.same_origin_headers()
        headers[server.API_TOKEN_HEADER] = server.API_TOKEN
        status, response_headers, _ = self.request(
            "POST", "/api/not-found", headers=headers, body={}
        )

        self.assertEqual(status, 404)
        self.assertNotIn("Access-Control-Allow-Origin", response_headers)

    def test_rejects_external_preflight(self):
        headers = self.same_origin_headers()
        headers["Origin"] = "http://example.com"
        status, response_headers, _ = self.request("OPTIONS", "/api/job/run", headers=headers)

        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", response_headers)

    def test_run_endpoint_returns_accepted_operation(self):
        original = runner.start_job_run
        runner.start_job_run = lambda profile, job_id: {
            "id": "operation-test",
            "kind": "job_run",
            "profile": profile,
            "job_id": job_id,
            "status": "queued",
        }
        try:
            headers = self.same_origin_headers()
            headers[server.API_TOKEN_HEADER] = server.API_TOKEN
            status, _, body = self.request(
                "POST", "/api/job/run", headers=headers, body={"profile": "default", "id": "job-1"}
            )
        finally:
            runner.start_job_run = original

        payload = json.loads(body)
        self.assertEqual(status, 202)
        self.assertEqual(payload["operation"]["status"], "queued")

    def test_operation_status_endpoint(self):
        operation = {
            "id": "status-test",
            "kind": "job_run",
            "profile": "default",
            "job_id": "job-1",
            "status": "running",
            "created_at": domain.now_iso(),
            "started_at": domain.now_iso(),
            "finished_at": None,
            "result": None,
            "error": None,
        }
        with runner.OPERATIONS_GUARD:
            runner.OPERATIONS[operation["id"]] = operation
        try:
            status, _, body = self.request("GET", f"/api/operations/{operation['id']}")
        finally:
            with runner.OPERATIONS_GUARD:
                runner.OPERATIONS.pop(operation["id"], None)

        payload = json.loads(body)
        self.assertEqual(status, 200)
        self.assertEqual(payload["operation"]["status"], "running")


if __name__ == "__main__":
    unittest.main()
