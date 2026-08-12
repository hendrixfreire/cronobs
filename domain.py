"""Regras de domínio do Cronobs.

Funções puras sobre jobs: classificação de saúde, validação de schedule,
aplicação de edições e diffs. Nada aqui toca disco, rede ou processos, de modo
que as regras de negócio podem ser testadas sem iniciar o servidor HTTP.
"""

from __future__ import annotations

import difflib
import json
import re
import uuid
from datetime import datetime

import settings


def jobs_file_error(profile, path, error):
    return {
        "profile": profile,
        "path": str(path),
        "error": str(error),
        "error_type": type(error).__name__,
    }


def parse_iso_datetime(value):
    """Converte um timestamp do jobs.json em datetime aware, ou None se inválido."""
    if not value or not isinstance(value, str):
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        # Timestamps sem offset vêm do mesmo host do scheduler; assumir o fuso local
        # é mais correto do que descartar o dado e esconder um atraso real.
        return parsed.astimezone()
    return parsed


def error_detail(message, occurred_at, source):
    """Normaliza uma mensagem de erro para exibição segura no dashboard."""
    text = str(message).strip()
    if not text:
        return None
    return {
        "message": text[:settings.ERROR_MESSAGE_LIMIT],
        "truncated": len(text) > settings.ERROR_MESSAGE_LIMIT,
        "length": len(text),
        "at": occurred_at or None,
        "source": source,
    }


def job_health(job, now=None):
    """Classifica a saúde operacional de um job sem alterar o job original.

    `needs_attention` cobre somente estados acionáveis. `never_ran` é informativo:
    um job recém-criado ainda não rodou e isso não é uma falha.
    """
    now = now or datetime.now().astimezone()
    flags = []
    errors = []

    last_run_at = job.get("last_run_at")
    last_status = job.get("last_status")
    last_error = job.get("last_error")
    last_delivery_error = job.get("last_delivery_error")
    next_run = parse_iso_datetime(job.get("next_run_at"))
    is_active = bool(job.get("enabled")) and job.get("state") == "scheduled"

    if last_status == "error" or last_error:
        flags.append("run_error")
        detail = error_detail(last_error or "execução falhou sem mensagem registrada", last_run_at, "run")
        if detail:
            errors.append(detail)

    if last_delivery_error:
        flags.append("delivery_error")
        detail = error_detail(last_delivery_error, last_run_at, "delivery")
        if detail:
            errors.append(detail)

    overdue_seconds = None
    if is_active:
        if next_run is None:
            flags.append("no_next_run")
        else:
            delay = (now - next_run).total_seconds()
            if delay > settings.OVERDUE_GRACE_SECONDS:
                flags.append("overdue")
                overdue_seconds = int(delay)

    if not last_run_at:
        flags.append("never_ran")

    actionable = {"run_error", "delivery_error", "overdue", "no_next_run"}
    needs_attention = any(flag in actionable for flag in flags)
    if "run_error" in flags or "delivery_error" in flags:
        severity = "error"
    elif needs_attention:
        severity = "warning"
    else:
        severity = "ok"

    return {
        "severity": severity,
        "needs_attention": needs_attention,
        "flags": flags,
        "errors": errors,
        "overdue_seconds": overdue_seconds,
        "last_run_at": last_run_at or None,
        "last_status": last_status or None,
    }


def health_summary(jobs):
    """Agrega contagens de saúde para os indicadores do dashboard."""
    counts = {
        "total": len(jobs),
        "needs_attention": 0,
        "error": 0,
        "warning": 0,
        "ok": 0,
        "run_error": 0,
        "delivery_error": 0,
        "overdue": 0,
        "no_next_run": 0,
        "never_ran": 0,
    }
    for job in jobs:
        health = job.get("_health") or job_health(job)
        counts[health["severity"]] += 1
        if health["needs_attention"]:
            counts["needs_attention"] += 1
        for flag in health["flags"]:
            if flag in counts:
                counts[flag] += 1
    return counts


def now_iso():
    return datetime.now().astimezone().isoformat()


def find_job(data, job_id):
    for idx, job in enumerate(data.get("jobs", [])):
        if job.get("id") == job_id:
            return idx, job
    raise KeyError(f"job não encontrado: {job_id}")


def parse_schedule_text(text):
    text = (text or "").strip()
    if not text:
        raise ValueError("schedule vazio")

    interval = re.match(r"^(?:every\s+)?(\d+)\s*([mh])$", text, re.I)
    if interval:
        n = int(interval.group(1))
        unit = interval.group(2).lower()
        minutes = n * 60 if unit == "h" else n
        if minutes <= 0:
            raise ValueError("intervalo precisa ser maior que zero")
        display = f"every {minutes}m"
        return {"kind": "interval", "minutes": minutes, "display": display}, display

    parts = text.split()
    if len(parts) == 5:
        # Validação mínima: campos cron sem espaços internos, sem caracteres absurdos.
        allowed = re.compile(r"^[\d\*/,\-]+$")
        if not all(allowed.match(part) for part in parts):
            raise ValueError("cron expression contém caracteres inválidos")
        return {"kind": "cron", "expr": text, "display": text}, text

    raise ValueError("schedule inválido. Use cron de 5 campos (ex: 0 8 * * 1-5) ou intervalo (ex: every 2h, 30m)")


def job_public_copy(job, profile):
    item = dict(job)
    item["_profile"] = profile or "default"
    item["_health"] = job_health(item)
    return item


def split_csv_lines(value):
    if value is None:
        return []
    if isinstance(value, list):
        parts = value
    else:
        parts = re.split(r"[,\n]", str(value))
    return [str(item).strip() for item in parts if str(item).strip()]


def is_empty_value(value):
    return value is None or value == "" or value == [] or value == {}


def set_or_delete(job, key, value, *, empty_deletes=True):
    if empty_deletes and is_empty_value(value):
        # Não transformar `null`/vazio existente em deleção ruidosa só porque o
        # campo veio vazio do formulário. Se o usuário quiser limpar algo real,
        # removemos; se já está vazio, mantemos estável.
        if key in job and not is_empty_value(job.get(key)):
            del job[key]
            return True
        return False
    if job.get(key) != value:
        job[key] = value
        return True
    return False


def apply_job_updates(job, payload):
    changed = False
    if "name" in payload:
        name = (payload.get("name") or "").strip()
        if not name:
            raise ValueError("nome do job não pode ficar vazio")
        if job.get("name", "") != name:
            job["name"] = name
            changed = True

    if "prompt" in payload:
        prompt = payload.get("prompt") or ""
        if job.get("prompt", "") != prompt:
            job["prompt"] = prompt
            changed = True

    if "schedule_text" in payload:
        schedule_text = payload.get("schedule_text") or ""
        schedule, display = parse_schedule_text(schedule_text)
        if job.get("schedule") != schedule or job.get("schedule_display") != display:
            job["schedule"] = schedule
            job["schedule_display"] = display
            # O scheduler recalcula no tick; limpar evita mostrar próximo horário obsoleto.
            job["next_run_at"] = None
            changed = True

    if "deliver" in payload:
        deliver = (payload.get("deliver") or "").strip()
        changed = set_or_delete(job, "deliver", deliver) or changed

    if "skills_text" in payload:
        changed = set_or_delete(job, "skills", split_csv_lines(payload.get("skills_text"))) or changed

    if "toolsets_text" in payload:
        changed = set_or_delete(job, "enabled_toolsets", split_csv_lines(payload.get("toolsets_text"))) or changed

    if "no_agent" in payload:
        no_agent = bool(payload.get("no_agent"))
        if job.get("no_agent", False) != no_agent:
            job["no_agent"] = no_agent
            changed = True

    if "script" in payload:
        script = (payload.get("script") or "").strip()
        changed = set_or_delete(job, "script", script) or changed

    if "context_from_text" in payload:
        changed = set_or_delete(job, "context_from", split_csv_lines(payload.get("context_from_text"))) or changed

    if "model_provider" in payload or "model_name" in payload:
        provider = (payload.get("model_provider") or "").strip()
        model_name = (payload.get("model_name") or "").strip()
        current_model = job.get("model")
        if model_name:
            # Compatibilidade: jobs antigos podem ter `model` como string + `base_url`.
            # Sem provider explícito, preservamos o formato string para não quebrar job legado.
            if provider:
                model = {"model": model_name, "provider": provider}
            elif isinstance(current_model, str):
                model = model_name
            else:
                model = {"model": model_name}
            changed = set_or_delete(job, "model", model, empty_deletes=False) or changed
        else:
            changed = set_or_delete(job, "model", {}) or changed

    if "base_url" in payload:
        base_url = (payload.get("base_url") or "").strip()
        changed = set_or_delete(job, "base_url", base_url) or changed

    if job.get("no_agent") and not job.get("script"):
        raise ValueError("no-agent=True exige um script. Sem script, o scheduler não tem o que executar.")

    return changed


def diff_jobs(old_job, new_job):
    old = json.dumps(old_job, ensure_ascii=False, indent=2, sort_keys=True).splitlines()
    new = json.dumps(new_job, ensure_ascii=False, indent=2, sort_keys=True).splitlines()
    return "\n".join(difflib.unified_diff(old, new, fromfile="antes", tofile="depois", lineterm=""))


def validate_jobs_document(data, label="jobs.json"):
    if not isinstance(data, dict):
        raise ValueError(f"raiz de {label} precisa ser um objeto JSON")
    if not isinstance(data.get("jobs"), list):
        raise ValueError(f"campo jobs de {label} precisa ser uma lista")
    return data


def new_job_id(existing_ids):
    while True:
        candidate = uuid.uuid4().hex[:12]
        if candidate not in existing_ids:
            return candidate


def reset_runtime_fields(job):
    job["repeat"] = {"times": job.get("repeat", {}).get("times"), "completed": 0}
    job["last_run_at"] = None
    job["last_status"] = None
    job["last_error"] = None
    job["last_delivery_error"] = None
    job["next_run_at"] = None
    job["paused_at"] = now_iso()
    job["paused_reason"] = "duplicated via cronobs dashboard"
    job["enabled"] = False
    job["state"] = "paused"
    return job


def html_escape_attr(value):
    """Escapa um valor para uso dentro de um atributo HTML com aspas duplas."""
    return (str(value)
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace('"', "&quot;"))
