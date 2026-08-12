"""Testes do Item 12: internacionalização e configuração.

Garantem que nenhum idioma fique com traduções parciais, que identificadores de
ambiente não voltem para o JavaScript e que a configuração do usuário seja lida
e validada.
"""

import json
import re
import tempfile
import unittest
from pathlib import Path

import server
import domain
import settings


# O frontend vive em arquivos próprios desde o Item 13.
STATIC = Path(server.__file__).parent / "static"
SCRIPT = (STATIC / "dashboard.js").read_text(encoding="utf-8")
STYLES = (STATIC / "dashboard.css").read_text(encoding="utf-8")
MARKUP = (STATIC / "dashboard.html").read_text(encoding="utf-8")
SOURCE = SCRIPT + STYLES + MARKUP
LANGUAGES = ["pt", "en", "es", "fr", "zh", "ja", "ru"]


def language_blocks():
    """Extrai o dicionário de cada idioma do objeto `L` do frontend."""
    start = SOURCE.index("const L={")
    end = SOURCE.index("\n};", start)
    body = SOURCE[start + len("const L={"):end]
    blocks = {}
    for index, lang in enumerate(LANGUAGES):
        opening = body.index(f"{lang}:{{")
        closing = body.index("}", opening)
        blocks[lang] = body[opening + len(lang) + 2:closing]
    return blocks


def keys_of(block):
    return set(re.findall(r'(?:^|,|\n)\s*"?([a-z][a-z0-9_]*)"?\s*:', block))


class TranslationCoverageTest(unittest.TestCase):
    def setUp(self):
        self.blocks = language_blocks()

    def test_all_seven_languages_are_present(self):
        self.assertEqual(sorted(self.blocks), sorted(LANGUAGES))

    def test_no_language_is_missing_keys_from_portuguese(self):
        reference = keys_of(self.blocks["pt"])
        self.assertGreater(len(reference), 100)
        for lang in LANGUAGES:
            missing = reference - keys_of(self.blocks[lang])
            self.assertEqual(missing, set(), f"{lang} não traduz: {sorted(missing)}")

    def test_no_language_defines_unknown_keys(self):
        reference = keys_of(self.blocks["pt"])
        for lang in LANGUAGES:
            extra = keys_of(self.blocks[lang]) - reference
            self.assertEqual(extra, set(), f"{lang} tem chaves fora do português: {sorted(extra)}")

    def test_keys_used_in_the_frontend_exist(self):
        reference = keys_of(self.blocks["pt"])
        used = set(re.findall(r"\bt\('([a-z][a-z0-9_]*)'\)", SOURCE))
        self.assertTrue(used)
        self.assertEqual(used - reference, set())


class NoEnvironmentIdentifiersTest(unittest.TestCase):
    def test_no_personal_channel_identifiers_in_the_source(self):
        # IDs de Telegram/Discord são dados do ambiente e vivem no arquivo de
        # configuração, nunca no dashboard.
        self.assertNotRegex(SOURCE, r"discord:\d{6,}")
        self.assertNotRegex(SOURCE, r"telegram:-?\d{6,}")

    def test_display_timezone_is_not_hardcoded(self):
        self.assertNotIn("America/Sao_Paulo", SOURCE)

    def test_fonts_have_system_fallbacks(self):
        for family in ["'Space Mono'", "'Doto'", "'Space Grotesk'"]:
            for match in re.finditer(rf"font-family: {re.escape(family)}([^;]*);", SOURCE):
                self.assertIn(",", match.group(1), f"{family} sem fallback local")


class FrontendConfigTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_path = settings.CONFIG_PATH
        settings.CONFIG_PATH = Path(self.temp_dir.name) / "cronobs.json"

    def tearDown(self):
        settings.CONFIG_PATH = self.original_path
        self.temp_dir.cleanup()

    def write_config(self, payload):
        if isinstance(payload, str):
            settings.CONFIG_PATH.write_text(payload, encoding="utf-8")
        else:
            settings.CONFIG_PATH.write_text(json.dumps(payload), encoding="utf-8")

    def test_missing_config_yields_usable_defaults(self):
        config = settings.frontend_config()

        self.assertEqual(config["deliver_labels"], {})
        self.assertIn("refresh_seconds", config)
        self.assertIn("overdue_grace_seconds", config)

    def test_deliver_labels_are_read_from_the_user_config(self):
        self.write_config({"deliver_labels": {
            "discord:123": {"platform": "DISCORD", "channel": "#geral"},
        }})

        config = settings.frontend_config()

        self.assertEqual(config["deliver_labels"]["discord:123"]["channel"], "#geral")

    def test_invalid_entries_are_discarded_without_breaking_the_dashboard(self):
        self.write_config({"deliver_labels": {
            "ok": {"platform": "X", "channel": "Y"},
            "broken": "não é objeto",
            "empty": {"platform": "", "channel": ""},
        }})

        labels = settings.frontend_config()["deliver_labels"]

        self.assertIn("ok", labels)
        self.assertNotIn("broken", labels)
        self.assertNotIn("empty", labels)

    def test_invalid_json_does_not_raise(self):
        self.write_config("{ isto não é json")

        config = settings.frontend_config()

        self.assertEqual(config["deliver_labels"], {})

    def test_timezone_comes_from_config_when_env_is_empty(self):
        self.write_config({"timezone": "Europe/Lisbon"})
        original = settings.DISPLAY_TIMEZONE
        settings.DISPLAY_TIMEZONE = ""
        try:
            self.assertEqual(settings.frontend_config()["timezone"], "Europe/Lisbon")
        finally:
            settings.DISPLAY_TIMEZONE = original

    def test_config_is_escaped_before_entering_the_html_attribute(self):
        escaped = domain.html_escape_attr('{"channel": "<img src=x>"}')

        self.assertNotIn("<", escaped)
        self.assertNotIn('"', escaped.replace("&quot;", ""))


if __name__ == "__main__":
    unittest.main()
