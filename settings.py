"""Configuração de ambiente do Cronobs.

Fonte única dos caminhos e limites usados pelos demais módulos. Os valores são
lidos como atributos deste módulo em tempo de chamada, e não copiados, para que
trocar o diretório do Hermes em um teste afete todo o sistema de uma vez.
"""

from __future__ import annotations

import json
import os
import secrets
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parent
STATIC_DIR = PLUGIN_DIR / "static"

HERMES_HOME = Path.home() / ".hermes"
PROFILES_DIR = HERMES_HOME / "profiles"

PORT = int(os.environ.get("CRONOBS_PORT", "8700"))
HOST = os.environ.get("CRONOBS_HOST", "127.0.0.1")

API_TOKEN = secrets.token_urlsafe(32)
API_TOKEN_PLACEHOLDER = "__CRONOBS_API_TOKEN__"
API_TOKEN_HEADER = "X-Cronobs-Token"
CONFIG_PLACEHOLDER = "__CRONOBS_CONFIG__"

# Hosts permitidos no header Host (CSRF / bind protection).
# Sempre inclui os locais; hosts extras via env (separados por vírgula)
# permitem expor o dashboard em outras interfaces, ex.: Tailscale.
_extra_hosts = os.environ.get("CRONOBS_ALLOWED_HOSTS", "")
ALLOWED_REQUEST_HOSTS = {"127.0.0.1", "localhost", "::1"}
for _h in _extra_hosts.split(","):
    _h = _h.strip()
    if _h:
        ALLOWED_REQUEST_HOSTS.add(_h)

# Fuso usado para exibir horários. Vazio significa "usar o fuso do navegador",
# que é o comportamento correto para um dashboard local.
DISPLAY_TIMEZONE = os.environ.get("CRONOBS_TIMEZONE", "").strip()

# Configuração do ambiente (fuso, rótulos de canal). Fica fora do repositório
# porque carrega identificadores pessoais.
CONFIG_PATH = Path(os.environ.get("CRONOBS_CONFIG", str(Path.home() / ".hermes" / "cronobs.json")))


def _bounded_int(name, default, minimum, maximum):
    try:
        return max(minimum, min(int(os.environ.get(name, str(default))), maximum))
    except ValueError:
        return default


BACKUP_RETENTION_LIMIT = _bounded_int("CRONOBS_BACKUP_LIMIT", 100, 1, 1000)
# Tolerância antes de considerar um job atrasado. O `cron tick` não roda no
# instante exato do agendamento, então uma janela curta evita falso positivo.
OVERDUE_GRACE_SECONDS = _bounded_int("CRONOBS_OVERDUE_GRACE", 300, 0, 86400)
REFRESH_SECONDS = _bounded_int("CRONOBS_REFRESH_SECONDS", 30, 5, 3600)

# Mensagens de erro podem carregar traceback inteiro; o dashboard recebe um
# recorte legível e o tamanho original para sinalizar truncamento.
ERROR_MESSAGE_LIMIT = 2000

MAX_OPERATIONS = 200


def load_user_config():
    """Lê a configuração opcional do usuário.

    Rótulos de canal contêm IDs pessoais de Telegram e Discord; eles vivem em um
    arquivo do ambiente, nunca no código do dashboard.
    """
    if not CONFIG_PATH.exists():
        return {}
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception as error:
        print(f"cronobs: configuração inválida em {CONFIG_PATH}: {error}")
        return {}


def deliver_labels(user_config):
    """Mapa `destino -> {platform, channel}` validado."""
    raw = user_config.get("deliver_labels")
    if not isinstance(raw, dict):
        return {}
    labels = {}
    for key, value in raw.items():
        if not isinstance(value, dict):
            continue
        platform = str(value.get("platform", "")).strip()
        channel = str(value.get("channel", "")).strip()
        if platform or channel:
            labels[str(key)] = {"platform": platform or "—", "channel": channel or "—"}
    return labels


def frontend_config():
    """Configuração de ambiente entregue ao dashboard.

    Mantém fuso, rótulos e intervalos fora do JavaScript, para que trocar de
    ambiente não exija editar o frontend.
    """
    user_config = load_user_config()
    timezone = DISPLAY_TIMEZONE or str(user_config.get("timezone", "")).strip()
    return {
        "timezone": timezone,
        "overdue_grace_seconds": OVERDUE_GRACE_SECONDS,
        "refresh_seconds": REFRESH_SECONDS,
        "deliver_labels": deliver_labels(user_config),
        "config_path": str(CONFIG_PATH),
    }
