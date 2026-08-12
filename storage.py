"""Persistência do Cronobs.

Leitura, escrita transacional e backups dos `jobs.json` de cada profile, além dos
locks por profile que serializam alterações concorrentes. Nada aqui executa o
Hermes: sincronizar o scheduler é responsabilidade de `operations`.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime

import domain
import settings

PROFILE_LOCKS = {}
PROFILE_LOCKS_GUARD = threading.Lock()


def get_profile_lock(profile):
    profile = profile or "default"
    with PROFILE_LOCKS_GUARD:
        return PROFILE_LOCKS.setdefault(profile, threading.RLock())


@contextmanager
def profile_locks(*profiles):
    """Serializa operações por profile e evita deadlock com ordem estável."""
    names = sorted({profile or "default" for profile in profiles})
    locks = [get_profile_lock(name) for name in names]
    for lock in locks:
        lock.acquire()
    try:
        yield
    finally:
        for lock in reversed(locks):
            lock.release()


def read_profile_jobs(profile, path):
    """Lê um jobs.json e retorna jobs e erros estruturados sem ocultar falhas."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("raiz do jobs.json precisa ser um objeto")
        jobs = data.get("jobs")
        if not isinstance(jobs, list):
            raise ValueError("campo jobs precisa ser uma lista")

        result = []
        errors = []
        now = datetime.now().astimezone()
        for index, job in enumerate(jobs):
            if not isinstance(job, dict):
                errors.append(domain.jobs_file_error(profile, path, ValueError(f"job no índice {index} precisa ser um objeto")))
                continue
            item = dict(job)
            item["_profile"] = profile
            item["_health"] = domain.job_health(item, now)
            result.append(item)
        return result, errors
    except Exception as error:
        return [], [domain.jobs_file_error(profile, path, error)]


def get_all_jobs_report():
    """Lê todos os profiles e preserva dados saudáveis junto dos erros encontrados."""
    jobs = []
    errors = []
    candidates = [("default", settings.HERMES_HOME / "cron" / "jobs.json")]

    if settings.PROFILES_DIR.exists():
        candidates.extend(
            (profile_dir.name, profile_dir / "cron" / "jobs.json")
            for profile_dir in sorted(settings.PROFILES_DIR.iterdir())
            if profile_dir.is_dir()
        )

    for profile, path in candidates:
        if not path.exists():
            continue
        profile_jobs, profile_errors = read_profile_jobs(profile, path)
        jobs.extend(profile_jobs)
        errors.extend(profile_errors)

    return {
        "jobs": jobs,
        "errors": errors,
        "partial": bool(errors),
        "health": domain.health_summary(jobs),
    }


def get_all_jobs():
    """Compatibilidade para consumidores que precisam somente da lista de jobs."""
    return get_all_jobs_report()["jobs"]


def profile_jobs_path(profile):
    profile = profile or "default"
    if profile == "default":
        return settings.HERMES_HOME / "cron" / "jobs.json"
    return settings.HERMES_HOME / "profiles" / profile / "cron" / "jobs.json"


def load_jobs_data(profile):
    path = profile_jobs_path(profile)
    if not path.exists():
        raise FileNotFoundError(f"jobs.json não encontrado para profile {profile}: {path}")
    return json.loads(path.read_text(encoding="utf-8")), path


def load_or_empty_jobs_data(profile):
    path = profile_jobs_path(profile)
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8")), path
    return {"jobs": [], "created_at": domain.now_iso()}, path


def validate_jobs_path(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    return domain.validate_jobs_document(data, str(path))


def unique_backup_path(path):
    backups_dir = path.parent / "backups"
    backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    return backups_dir / f"jobs-{stamp}-{uuid.uuid4().hex[:12]}.json"


def create_jobs_backup(path):
    if not path.exists():
        return None
    backup_path = unique_backup_path(path)
    shutil.copy2(path, backup_path)
    validate_jobs_path(backup_path)
    return backup_path


def prune_jobs_backups(path, limit=None):
    limit = settings.BACKUP_RETENTION_LIMIT if limit is None else max(1, int(limit))
    backups_dir = path.parent / "backups"
    if not backups_dir.exists():
        return []
    backups = sorted(
        (item for item in backups_dir.glob("jobs-*.json") if item.is_file()),
        key=lambda item: (item.stat().st_mtime_ns, item.name),
        reverse=True,
    )
    removed = []
    for old_backup in backups[limit:]:
        old_backup.unlink()
        removed.append(str(old_backup))
    return removed


def stage_jobs_write(path, body, transaction_id):
    path.parent.mkdir(parents=True, exist_ok=True)
    staged_path = path.with_name(f".{path.name}.{transaction_id}.tmp")
    try:
        staged_path.write_text(body, encoding="utf-8")
        validate_jobs_path(staged_path)
        return staged_path
    except Exception:
        if staged_path.exists():
            staged_path.unlink()
        raise


def replace_staged_file(staged_path, final_path):
    os.replace(staged_path, final_path)


def restore_original_file(path, original_body):
    if original_body is None:
        if path.exists():
            path.unlink()
        return
    rollback_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.rollback")
    try:
        rollback_path.write_bytes(original_body)
        os.replace(rollback_path, path)
        if path.read_bytes() != original_body:
            raise OSError(f"rollback não preservou o conteúdo original de {path}")
    finally:
        if rollback_path.exists():
            rollback_path.unlink()


def write_jobs_transaction(profile_data):
    """Grava um ou mais profiles e restaura todos os originais em caso de falha."""
    entries = [(profile or "default", data) for profile, data in profile_data]
    if not entries:
        return {}
    names = [profile for profile, _ in entries]
    if len(names) != len(set(names)):
        raise ValueError("uma transação não pode repetir o mesmo profile")

    with profile_locks(*names):
        transaction_id = uuid.uuid4().hex
        prepared = []
        backups = {}
        replaced = []
        try:
            for profile, data in entries:
                domain.validate_jobs_document(data, f"jobs.json do profile {profile}")
                data["updated_at"] = domain.now_iso()
                path = profile_jobs_path(profile)
                original_body = path.read_bytes() if path.exists() else None
                backup_path = create_jobs_backup(path)
                backups[profile] = str(backup_path) if backup_path else None
                body = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
                staged_path = stage_jobs_write(path, body, transaction_id)
                prepared.append((profile, path, original_body, staged_path))

            # A ordem recebida é intencional. Em movimentos, o destino vem
            # primeiro para nunca existir um instante em que o job só foi removido.
            for profile, path, original_body, staged_path in prepared:
                replace_staged_file(staged_path, path)
                replaced.append((path, original_body))
                validate_jobs_path(path)
        except Exception as error:
            rollback_errors = []
            for path, original_body in reversed(replaced):
                try:
                    restore_original_file(path, original_body)
                except Exception as rollback_error:
                    rollback_errors.append(f"{path}: {rollback_error}")
            if rollback_errors:
                raise RuntimeError(
                    f"falha na gravação ({error}); rollback incompleto: {'; '.join(rollback_errors)}"
                ) from error
            raise
        finally:
            for _, path, _, staged_path in prepared:
                if staged_path.exists():
                    staged_path.unlink()
                prune_jobs_backups(path)

        return backups


def write_jobs_data(profile, data):
    profile = profile or "default"
    return write_jobs_transaction([(profile, data)])[profile]


def list_profiles():
    profiles = ["default"]
    if settings.PROFILES_DIR.exists():
        for profile_dir in sorted(settings.PROFILES_DIR.iterdir()):
            if profile_dir.is_dir():
                profiles.append(profile_dir.name)
    return profiles


def profile_root(profile):
    """Raiz do diretório do profile (~/.hermes para default)."""
    profile = profile or "default"
    if profile == "default":
        return settings.HERMES_HOME
    return settings.PROFILES_DIR / profile


def _read_profile_description(profile_dir):
    """Lê ``description`` de ``<profile_dir>/profile.yaml``.

    Nunca levanta — um profile.yaml corrompido em um profile não pode derrubar
    a listagem inteira. Retorna "" quando ausente/ilegível.
    """
    path = profile_dir / "profile.yaml"
    if not path.is_file():
        return ""
    try:
        import yaml
        with open(path, "r", encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}
    except Exception:
        return ""
    if not isinstance(data, dict):
        return ""
    return str(data.get("description") or "").strip()


def _read_profile_model(profile_dir):
    """Lê ``model`` de ``<profile_dir>/config.yaml``. Retorna None se ausente."""
    path = profile_dir / "config.yaml"
    if not path.exists():
        return None
    try:
        import yaml
        with open(path, "r", encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    model_cfg = data.get("model")
    if isinstance(model_cfg, str):
        return model_cfg
    if isinstance(model_cfg, dict):
        return model_cfg.get("default") or model_cfg.get("model")
    return None


def _is_gateway_running(profile_dir):
    """Verificação leve de liveness do gateway via gateway.pid.

    Sinal primário usado por ``hermes_cli.profiles._check_gateway_running``:
    se o PID em gateway.pid corresponde a um processo vivo, o gateway está up.
    Nunca levanta; retorna False em qualquer dúvida. Independente de imports
    do hermes-agent (cronobs é standalone).
    """
    pid_file = profile_dir / "gateway.pid"
    if not pid_file.is_file():
        return False
    try:
        pid = int(pid_file.read_text(encoding="utf-8").strip())
    except (ValueError, OSError):
        return False
    try:
        os.kill(pid, 0)
        return True
    except (OSError, ProcessLookupError):
        return False


def public_profiles():
    """Lista todos os profiles com metadados completos para o dropdown.

    Contrato: cada item inclui id, name, description, path (obrigatórios) e
    is_default, model, gateway_running, job_count, has_jobs_file, jobs_path
    (opcionais/extras). Leitura sob demanda a cada chamada — sem cache — para
    refletir criação/remoção de profiles imediatamente. default vem primeiro,
    demais em ordem alfabética.
    """
    result = []
    for profile in list_profiles():
        root = profile_root(profile)
        jobs_path = profile_jobs_path(profile)
        count = 0
        if jobs_path.exists():
            try:
                count = len(json.loads(jobs_path.read_text(encoding="utf-8")).get("jobs", []))
            except Exception:
                count = 0
        result.append({
            "id": profile,
            "name": profile,
            "description": _read_profile_description(root),
            "path": str(root),
            "is_default": profile == "default",
            "model": _read_profile_model(root),
            "gateway_running": _is_gateway_running(root),
            # Campos legados (compatibilidade com consumidores existentes)
            "jobs_path": str(jobs_path),
            "job_count": count,
            "has_jobs_file": jobs_path.exists(),
        })
    return result


def all_job_ids():
    ids = set()
    for profile in list_profiles():
        path = profile_jobs_path(profile)
        if not path.exists():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            ids.update(job.get("id") for job in data.get("jobs", []) if job.get("id"))
        except Exception:
            pass
    return ids


def backup_public_item(profile, path):
    stat = path.stat()
    return {"profile": profile, "name": path.name, "path": str(path), "size": stat.st_size,
            "modified_at": datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat()}


def list_backups(profile=None, limit=30):
    profiles = [profile or "default"] if profile else list_profiles()
    items = []
    for prof in profiles:
        backups_dir = profile_jobs_path(prof).parent / "backups"
        if not backups_dir.exists():
            continue
        for path in backups_dir.glob("jobs-*.json"):
            if path.is_file():
                items.append(backup_public_item(prof, path))
    items.sort(key=lambda item: item["modified_at"], reverse=True)
    return items[:max(1, min(int(limit or 30), 200))]


def safe_backup_path(profile, backup_name):
    profile = profile or "default"
    legacy_or_unique = r"^jobs-\d{8}-\d{6}(?:-\d{6}-[0-9a-f]{12})?\.json$"
    if not re.match(legacy_or_unique, backup_name or ""):
        raise ValueError("nome de backup inválido")
    path = profile_jobs_path(profile).parent / "backups" / backup_name
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"backup não encontrado: {backup_name}")
    return path
