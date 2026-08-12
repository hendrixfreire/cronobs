"""Operações administrativas sobre jobs.

Cada função aqui combina uma alteração persistida com a sincronização do
scheduler e reporta sucesso, sucesso parcial ou falha. É a camada que o HTTP
chama; ela conhece `storage` e `runner`, e nenhum dos dois conhece esta.
"""

from __future__ import annotations

import json

import domain
import runner
import settings
import storage


def duplicate_job(profile, job_id, target_profile=None, name=None):
    source_profile = profile or "default"
    target_profile = target_profile or source_profile
    with storage.profile_locks("__job_ids__", source_profile, target_profile):
        source_data, _ = storage.load_jobs_data(source_profile)
        _, source_job = domain.find_job(source_data, job_id)
        target_data, target_path = storage.load_or_empty_jobs_data(target_profile)
        job = json.loads(json.dumps(source_job, ensure_ascii=False))
        job["id"] = domain.new_job_id(storage.all_job_ids())
        job["name"] = (name or f"{source_job.get('name', job_id)} cópia").strip()
        job["created_at"] = domain.now_iso()
        domain.reset_runtime_fields(job)
        target_data.setdefault("jobs", []).append(job)
        backup = storage.write_jobs_data(target_profile, target_data)
    tick = runner.run_hermes(target_profile, "cron", "tick")
    result = {"ok": True, "action": "duplicate", "source_profile": source_profile, "target_profile": target_profile,
              "source_job_id": job_id, "new_job_id": job["id"], "backup": backup, "tick": tick,
              "job": domain.job_public_copy(job, target_profile), "path": str(target_path)}
    return operation_result_with_ticks(result, scheduler_tick=tick)


def move_job(profile, job_id, target_profile):
    source_profile = profile or "default"
    target_profile = target_profile or "default"
    if source_profile == target_profile:
        raise ValueError("profile de destino precisa ser diferente do profile atual")
    with storage.profile_locks(source_profile, target_profile):
        source_data, source_path = storage.load_jobs_data(source_profile)
        idx, job = domain.find_job(source_data, job_id)
        target_data, target_path = storage.load_or_empty_jobs_data(target_profile)
        if any(existing.get("id") == job_id for existing in target_data.get("jobs", [])):
            raise ValueError(f"já existe job com id {job_id} no profile {target_profile}")
        moved_job = json.loads(json.dumps(job, ensure_ascii=False))
        source_data["jobs"].pop(idx)
        target_data.setdefault("jobs", []).append(moved_job)
        backups = storage.write_jobs_transaction([
            (target_profile, target_data),
            (source_profile, source_data),
        ])
        source_backup = backups[source_profile]
        target_backup = backups[target_profile]
    source_tick = runner.run_hermes(source_profile, "cron", "tick")
    target_tick = runner.run_hermes(target_profile, "cron", "tick")
    result = {"ok": True, "action": "move", "source_profile": source_profile, "target_profile": target_profile,
              "job_id": job_id, "source_backup": source_backup, "target_backup": target_backup,
              "source_tick": source_tick, "target_tick": target_tick,
              "source_path": str(source_path), "target_path": str(target_path), "job": domain.job_public_copy(moved_job, target_profile)}
    return operation_result_with_ticks(result, source_scheduler_tick=source_tick, target_scheduler_tick=target_tick)


def delete_job(profile, job_id):
    profile = profile or "default"
    with storage.profile_locks(profile):
        data, path = storage.load_jobs_data(profile)
        idx, job = domain.find_job(data, job_id)
        removed = data["jobs"].pop(idx)
        backup = storage.write_jobs_data(profile, data)
    tick = runner.run_hermes(profile, "cron", "tick")
    result = {"ok": True, "action": "delete", "profile": profile, "job_id": job_id,
              "backup": backup, "tick": tick, "path": str(path), "removed_job": domain.job_public_copy(removed, profile)}
    return operation_result_with_ticks(result, scheduler_tick=tick)


def restore_backup(profile, backup_name):
    profile = profile or "default"
    with storage.profile_locks(profile):
        backup_path = storage.safe_backup_path(profile, backup_name)
        _, current_path = storage.load_jobs_data(profile)
        restore_data = json.loads(backup_path.read_text(encoding="utf-8"))
        if not isinstance(restore_data, dict) or not isinstance(restore_data.get("jobs"), list):
            raise ValueError("backup não parece ser um jobs.json válido")
        pre_restore_backup = storage.write_jobs_data(profile, restore_data)
    tick = runner.run_hermes(profile, "cron", "tick")
    result = {"ok": True, "action": "restore", "profile": profile, "restored_from": str(backup_path),
              "pre_restore_backup": pre_restore_backup, "tick": tick, "path": str(current_path)}
    return operation_result_with_ticks(result, scheduler_tick=tick)


def operation_result_with_ticks(result, **ticks):
    """Marca sucesso parcial quando o arquivo mudou, mas o scheduler não sincronizou."""
    warnings = []
    for name, tick in ticks.items():
        if tick and not tick.get("ok"):
            warnings.append({
                "code": "scheduler_sync_failed",
                "step": name,
                "message": tick.get("stderr") or f"Falha em {name}",
                "returncode": tick.get("returncode"),
            })
    result["partial"] = bool(warnings)
    result["warnings"] = warnings
    return result



def update_job_payload(profile, job_id, payload, commit=False):
    profile = profile or "default"
    with storage.profile_locks(profile):
        data, path = storage.load_jobs_data(profile)
        idx, job = domain.find_job(data, job_id)
        old_job = dict(job)
        new_job = json.loads(json.dumps(job, ensure_ascii=False))
        changed = domain.apply_job_updates(new_job, payload)
        diff = domain.diff_jobs(old_job, new_job) if changed else ""

        result = {
            "ok": True,
            "profile": profile,
            "job_id": job_id,
            "changed": changed,
            "diff": diff,
            "path": str(path),
            "job": domain.job_public_copy(new_job, profile),
        }

        if commit and changed:
            data["jobs"][idx] = new_job
            backup = storage.write_jobs_data(profile, data)
            result["backup"] = backup

    if commit and changed:
        tick = runner.run_hermes(profile, "cron", "tick")
        result["tick"] = tick
        operation_result_with_ticks(result, scheduler_tick=tick)
    else:
        result.update({"partial": False, "warnings": []})
    return result


def dismiss_job(profile, job_id):
    """Marca um job como dispensado no card de revisão.

    Idempotente: se o job já está dispensado, retorna sucesso sem regravar
    nem sincronizar o scheduler. Persiste ``state='dismissed'``,
    ``enabled=False``, registra ``dismissed_at``/``dismissed_reason`` e limpa
    ``next_run_at`` para que o scheduler não o agende novamente.
    """
    profile = profile or "default"
    with storage.profile_locks(profile):
        data, path = storage.load_jobs_data(profile)
        idx, job = domain.find_job(data, job_id)
        already_dismissed = job.get("state") == "dismissed"

        if not already_dismissed:
            job["enabled"] = False
            job["state"] = "dismissed"
            job["next_run_at"] = None
            job["dismissed_at"] = domain.now_iso()
            job["dismissed_reason"] = "dismissed via cronobs dashboard"
            data["jobs"][idx] = job
            backup = storage.write_jobs_data(profile, data)
        else:
            backup = None

    if already_dismissed:
        tick = None
    else:
        tick = runner.run_hermes(profile, "cron", "tick")

    result = {
        "ok": True,
        "action": "dismiss",
        "profile": profile,
        "job_id": job_id,
        "idempotent": already_dismissed,
        "backup": backup,
        "job": domain.job_public_copy(job, profile),
    }
    if tick is not None:
        result["tick"] = tick
        return operation_result_with_ticks(result, scheduler_tick=tick)
    result.update({"partial": False, "warnings": []})
    return result


def set_job_status(profile, job_id, action):
    profile = profile or "default"
    with storage.profile_locks(profile):
        data, path = storage.load_jobs_data(profile)
        idx, job = domain.find_job(data, job_id)
        active = action == "resume"
        if action not in ("pause", "resume"):
            raise ValueError("ação inválida")
        job["enabled"] = active
        job["state"] = "scheduled" if active else "paused"
        job["paused_at"] = None if active else domain.now_iso()
        job["paused_reason"] = None if active else "paused via cronobs dashboard"
        if not active:
            job["next_run_at"] = None
        data["jobs"][idx] = job
        backup = storage.write_jobs_data(profile, data)
    tick = runner.run_hermes(profile, "cron", "tick")
    result = {"ok": True, "profile": profile, "job_id": job_id, "action": action, "backup": backup,
              "tick": tick, "job": domain.job_public_copy(job, profile)}
    return operation_result_with_ticks(result, scheduler_tick=tick)
