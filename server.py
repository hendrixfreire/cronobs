#!/usr/bin/env python3
"""
cronobs — Hermes Cron Observatory

Camada HTTP do dashboard. As regras vivem em módulos próprios:

- `settings`: caminhos, limites e configuração do ambiente
- `domain`:   regras puras sobre jobs (saúde, schedule, edições, diffs)
- `storage`:  leitura, escrita transacional e backups dos `jobs.json`
- `runner`:   execução do Hermes e operações assíncronas
- `operations`: alterações administrativas que combinam storage e runner

O frontend está em `static/` e é servido como arquivo, não como string Python.
"""

import hmac
import http.server
import json
import os
import subprocess
import threading
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

import domain
import operations
import runner
import settings
import storage

# Reexportado para uso pelo CLI, por testes e por consumidores existentes.
PLUGIN_DIR = settings.PLUGIN_DIR
STATIC_DIR = settings.STATIC_DIR
HERMES_HOME = settings.HERMES_HOME
PROFILES_DIR = settings.PROFILES_DIR
PORT = settings.PORT
HOST = settings.HOST
API_TOKEN = settings.API_TOKEN
API_TOKEN_PLACEHOLDER = settings.API_TOKEN_PLACEHOLDER
API_TOKEN_HEADER = settings.API_TOKEN_HEADER
CONFIG_PLACEHOLDER = settings.CONFIG_PLACEHOLDER
ALLOWED_REQUEST_HOSTS = settings.ALLOWED_REQUEST_HOSTS

frontend_config = settings.frontend_config
load_user_config = settings.load_user_config
deliver_labels = settings.deliver_labels


def parse_host_header(value):
    """Retorna (hostname, port) para um header Host válido."""
    if not value:
        return None, None
    try:
        parsed = urlsplit(f"//{value}", allow_fragments=False)
        if parsed.username or parsed.password or parsed.path:
            return None, None
        return parsed.hostname, parsed.port
    except (TypeError, ValueError):
        return None, None


def request_host_allowed(host_header):
    hostname, _ = parse_host_header(host_header)
    return hostname in settings.ALLOWED_REQUEST_HOSTS


def request_origin_allowed(origin, host_header):
    """Aceita clientes não-browser ou uma origem HTTP exatamente igual ao Host."""
    if not origin:
        return True
    if origin == "null":
        return False

    request_hostname, request_port = parse_host_header(host_header)
    try:
        parsed = urlsplit(origin)
        origin_port = parsed.port
    except (TypeError, ValueError):
        return False

    if parsed.scheme != "http" or not parsed.hostname:
        return False
    if parsed.username or parsed.password or parsed.path not in ("", "/"):
        return False

    request_port = request_port or 80
    origin_port = origin_port or 80
    return parsed.hostname == request_hostname and origin_port == request_port


settings.STATIC_DIR = PLUGIN_DIR / "static"
STATIC_TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8"}


def read_static(name):
    """Lê um arquivo estático do dashboard.

    A leitura acontece a cada requisição para que editar HTML, CSS ou JS não
    exija reiniciar o servidor durante o desenvolvimento.
    """
    path = (settings.STATIC_DIR / name).resolve()
    if settings.STATIC_DIR.resolve() not in path.parents or not path.is_file():
        raise FileNotFoundError(f"arquivo estático inválido: {name}")
    return path.read_text(encoding="utf-8")


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if not self._validate_request():
            return
        if self.path in ("/", "/index.html"):
            self._html()
        elif self.path.startswith("/static/"):
            self._static()
        elif self.path == "/api/jobs":
            self._jobs()
        elif self.path == "/api/profiles":
            self._profiles()
        elif self.path.startswith("/api/skills"):
            self._skills()
        elif self.path.startswith("/api/backups"):
            self._backups()
        elif self.path.startswith("/api/operations/"):
            self._operation()
        else:
            self._json({"ok": False, "error": "not found"}, status=404)

    def do_OPTIONS(self):
        if not self._validate_request(check_origin=True):
            return
        self.send_response(204)
        self.send_header("Allow", "GET, POST, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def do_POST(self):
        if not self._validate_request(check_origin=True, require_token=True):
            return
        try:
            payload = self._read_json()

            # Rota RESTful: POST /api/jobs/{jobId}/dismiss
            clean_path = self.path.split("?", 1)[0]
            if clean_path.startswith("/api/jobs/") and clean_path.endswith("/dismiss"):
                parts = clean_path.strip("/").split("/")
                # ["api", "jobs", "{jobId}", "dismiss"]
                if len(parts) == 4 and parts[0] == "api" and parts[1] == "jobs" and parts[3] == "dismiss":
                    profile = payload.get("profile") or "default"
                    self._json(operations.dismiss_job(profile, parts[2]))
                    return
                self._json({"ok": False, "error": "rota inválida"}, status=404)
                return

            profile = payload.get("profile") or "default"
            job_id = payload.get("id") or payload.get("job_id")
            job_paths = ("/api/job/preview", "/api/job/update", "/api/job/status", "/api/job/run", "/api/job/duplicate", "/api/job/move", "/api/job/delete")
            if self.path in job_paths and not job_id:
                raise ValueError("id do job é obrigatório")

            if self.path == "/api/job/preview":
                self._json(operations.update_job_payload(profile, job_id, payload, commit=False))
            elif self.path == "/api/job/update":
                self._json(operations.update_job_payload(profile, job_id, payload, commit=True))
            elif self.path == "/api/job/status":
                self._json(operations.set_job_status(profile, job_id, payload.get("action")))
            elif self.path == "/api/job/run":
                operation = runner.start_job_run(profile, job_id)
                self._json({"ok": True, "operation": operation}, status=202)
            elif self.path == "/api/job/duplicate":
                self._json(operations.duplicate_job(profile, job_id, payload.get("target_profile"), payload.get("name")))
            elif self.path == "/api/job/move":
                self._json(operations.move_job(profile, job_id, payload.get("target_profile")))
            elif self.path == "/api/job/delete":
                self._json(operations.delete_job(profile, job_id))
            elif self.path == "/api/backup/restore":
                self._json(operations.restore_backup(profile, payload.get("backup") or payload.get("backup_name")))
            else:
                self._json({"ok": False, "error": "not found"}, status=404)
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, status=400)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length) if length else b"{}"
        return json.loads(raw.decode("utf-8") or "{}")

    def _validate_request(self, *, check_origin=False, require_token=False):
        host_header = self.headers.get("Host")
        if not request_host_allowed(host_header):
            self._json({"ok": False, "error": "Host não permitido"}, status=421)
            return False

        if check_origin and not request_origin_allowed(self.headers.get("Origin"), host_header):
            self._json({"ok": False, "error": "Origin não permitida"}, status=403)
            return False

        if require_token:
            supplied_token = self.headers.get(settings.API_TOKEN_HEADER, "")
            if not supplied_token or not hmac.compare_digest(supplied_token, settings.API_TOKEN):
                self._json({"ok": False, "error": "Token administrativo inválido"}, status=403)
                return False

        return True

    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _static(self):
        name = self.path[len("/static/"):].split("?", 1)[0]
        try:
            body = read_static(name).encode("utf-8")
        except (FileNotFoundError, OSError):
            return self._json({"ok": False, "error": "not found"}, status=404)
        self.send_response(200)
        self.send_header("Content-Type", STATIC_TYPES.get(Path(name).suffix, "application/octet-stream"))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _html(self):
        page = read_static("dashboard.html").replace(settings.API_TOKEN_PLACEHOLDER, settings.API_TOKEN)
        page = page.replace(settings.CONFIG_PLACEHOLDER, domain.html_escape_attr(json.dumps(settings.frontend_config(), ensure_ascii=False)))
        body = page.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _jobs(self):
        try:
            report = storage.get_all_jobs_report()
            self._json({"ok": True, **report})
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, status=500)

    def _profiles(self):
        try:
            self._json({"profiles": storage.public_profiles()})
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, status=500)

    def _skills(self):
        try:
            from urllib.parse import parse_qs, urlparse
            qs = parse_qs(urlparse(self.path).query)
            profile = (qs.get("profile") or ["default"])[0]
            self._json(runner.available_skills(profile))
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, status=500)

    def _backups(self):
        try:
            from urllib.parse import parse_qs, urlparse
            qs = parse_qs(urlparse(self.path).query)
            profile = (qs.get("profile") or [None])[0]
            limit = int((qs.get("limit") or [30])[0])
            self._json({"backups": storage.list_backups(profile, limit)})
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, status=500)

    def _operation(self):
        operation_id = self.path.split("/api/operations/", 1)[1].split("?", 1)[0]
        try:
            self._json({"ok": True, "operation": runner.get_operation(operation_id)})
        except KeyError as e:
            self._json({"ok": False, "error": str(e)}, status=404)

    def log_message(self, format, *args): pass  # noqa: silence request logs


class CronobsHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _kill_port(port):
    """Mata processo que esteja escutando na porta, se houver."""
    import subprocess
    try:
        out = subprocess.check_output(["lsof", "-ti", f":{port}"], text=True).strip()
        if out:
            for pid in out.splitlines():
                pid = pid.strip()
                if pid:
                    subprocess.run(["kill", pid], capture_output=True)
            print(f"Processo anterior na porta {port} morto.")
    except subprocess.CalledProcessError:
        pass  # porta livre, nada pra matar


if __name__ == "__main__":
    _kill_port(settings.PORT)
    url = f"http://{settings.HOST}:{settings.PORT}"

    # Write PID file for plugin lifecycle management
    pid_file = Path(__file__).resolve().parent / "cronobs.pid"
    pid_file.write_text(str(os.getpid()))

    print(f"cronobs ● {url}")
    print("Ctrl+C para encerrar\n")

    # Open browser unless suppressed via env var
    if not os.environ.get("CRONOBS_NO_BROWSER"):
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    server = CronobsHTTPServer((settings.HOST, settings.PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\ncronobs encerrado.")
    finally:
        pid_file.unlink(missing_ok=True)
