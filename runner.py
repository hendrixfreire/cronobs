"""Execução do Hermes e operações assíncronas.

Isola as chamadas de subprocesso e o ciclo de vida das execuções manuais, para
que o restante do dashboard não dependa de processos externos.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import uuid

import domain
import settings
import storage

OPERATIONS = {}
OPERATIONS_GUARD = threading.Lock()
# Skills mudam pouco e listar custa um subprocesso por profile.
SKILLS_CACHE = {}


def public_operation(operation):
    return json.loads(json.dumps(operation, ensure_ascii=False))


def _prune_operations_locked():
    if len(OPERATIONS) <= settings.MAX_OPERATIONS:
        return
    finished = [
        operation for operation in OPERATIONS.values()
        if operation.get("status") in ("completed", "failed")
    ]
    finished.sort(key=lambda operation: operation.get("finished_at") or operation.get("created_at") or "")
    for operation in finished[:max(0, len(OPERATIONS) - settings.MAX_OPERATIONS)]:
        OPERATIONS.pop(operation["id"], None)


def get_operation(operation_id):
    with OPERATIONS_GUARD:
        operation = OPERATIONS.get(operation_id)
        if not operation:
            raise KeyError(f"operação não encontrada: {operation_id}")
        return public_operation(operation)


def start_background_operation(kind, profile, job_id, task):
    operation_id = uuid.uuid4().hex[:16]
    operation = {
        "id": operation_id,
        "kind": kind,
        "profile": profile or "default",
        "job_id": job_id,
        "status": "queued",
        "created_at": domain.now_iso(),
        "started_at": None,
        "finished_at": None,
        "result": None,
        "error": None,
    }
    with OPERATIONS_GUARD:
        OPERATIONS[operation_id] = operation
        _prune_operations_locked()

    def execute():
        with OPERATIONS_GUARD:
            current = OPERATIONS[operation_id]
            current["status"] = "running"
            current["started_at"] = domain.now_iso()
        try:
            result = task()
            succeeded = bool(result.get("ok")) if isinstance(result, dict) else True
            with OPERATIONS_GUARD:
                current = OPERATIONS[operation_id]
                current["status"] = "completed" if succeeded else "failed"
                current["result"] = result
                current["error"] = None if succeeded else (result.get("stderr") or "operação falhou")
                current["finished_at"] = domain.now_iso()
        except Exception as error:
            with OPERATIONS_GUARD:
                current = OPERATIONS[operation_id]
                current["status"] = "failed"
                current["error"] = str(error)
                current["finished_at"] = domain.now_iso()

    thread = threading.Thread(target=execute, name=f"cronobs-{kind}-{operation_id}", daemon=True)
    thread.start()
    return get_operation(operation_id)


def start_job_run(profile, job_id):
    profile = profile or "default"
    return start_background_operation(
        "job_run",
        profile,
        job_id,
        lambda: run_hermes(profile, "cron", "run", job_id),
    )


def hermes_cmd(profile, *args):
    hermes = shutil.which("hermes") or str(settings.HERMES_HOME / "hermes-agent" / "venv" / "bin" / "hermes")
    cmd = [hermes]
    if profile and profile != "default":
        cmd += ["-p", profile]
    cmd += list(args)
    return cmd


def run_hermes(profile, *args, timeout=45):
    cmd = hermes_cmd(profile, *args)
    try:
        res = subprocess.run(cmd, text=True, capture_output=True, timeout=timeout)
        return {
            "ok": res.returncode == 0,
            "cmd": " ".join(cmd),
            "stdout": res.stdout[-4000:],
            "stderr": res.stderr[-4000:],
            "returncode": res.returncode,
        }
    except Exception as e:
        return {"ok": False, "cmd": " ".join(cmd), "stderr": str(e), "returncode": -1}


def parse_skills_table(output):
    """Extrai skills da tabela Rich do `hermes skills list --enabled-only`."""
    skills = []
    seen = set()
    for line in (output or "").splitlines():
        if "│" not in line:
            continue
        cols = [col.strip() for col in line.split("│")[1:-1]]
        if len(cols) < 5:
            continue
        name, category, source, trust, status = cols[:5]
        if not name or name == "Name" or status != "enabled":
            continue
        if any(ch in name for ch in "┏┡└━"):
            continue
        if name in seen:
            continue
        seen.add(name)
        skills.append({"name": name, "category": category, "source": source, "trust": trust, "status": status})
    skills.sort(key=lambda item: (item.get("category") or "", item.get("name") or ""))
    return skills


def available_skills(profile):
    """Lista skills habilitadas no profile responsável pelo job."""
    profile = profile or "default"
    cache_key = profile
    if cache_key in SKILLS_CACHE:
        return SKILLS_CACHE[cache_key]
    cmd = hermes_cmd(profile, "skills", "list", "--enabled-only")
    env = os.environ.copy()
    env["COLUMNS"] = "240"
    try:
        res = subprocess.run(cmd, text=True, capture_output=True, timeout=40, env=env)
        skills = parse_skills_table(res.stdout)
        payload = {"ok": res.returncode == 0, "profile": profile, "skills": skills,
                   "cmd": " ".join(cmd), "stderr": res.stderr[-1200:], "count": len(skills)}
    except Exception as e:
        payload = {"ok": False, "profile": profile, "skills": [], "error": str(e), "count": 0}
    SKILLS_CACHE[cache_key] = payload
    return payload
