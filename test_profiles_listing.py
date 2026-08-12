"""Testes da listagem dinâmica de profiles (task t_f5328138).

Cobre o contrato definido em CONTRATO-SELETOR-PROFILES.md:
- Campos obrigatórios (id, name, description, path) presentes.
- default sempre primeiro; demais em ordem alfabética.
- Leitura sob demanda: criar/remover profile reflete imediatamente.
- profile.yaml corrompido não derruba a listagem.
- Resposta vazia válida (apenas default).
- Campos extras (is_default, model, gateway_running, job_count, has_jobs_file).
"""
import json
import tempfile
import unittest
from pathlib import Path

import settings
import storage


class ProfilesListingTest(unittest.TestCase):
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

    # ---- helpers ----------------------------------------------------------

    def _create_profile(self, name, description=None, model=None, jobs=None):
        """Cria um profile nomeado com metadados opcionais."""
        pdir = settings.PROFILES_DIR / name
        pdir.mkdir(parents=True, exist_ok=True)
        if description is not None:
            (pdir / "profile.yaml").write_text(
                f"description: {description}\n", encoding="utf-8")
        if model is not None:
            (pdir / "config.yaml").write_text(
                f"model:\n  default: {model}\n", encoding="utf-8")
        if jobs is not None:
            jpath = pdir / "cron" / "jobs.json"
            jpath.parent.mkdir(parents=True, exist_ok=True)
            jpath.write_text(json.dumps({"jobs": jobs}), encoding="utf-8")
        return pdir

    # ---- contrato ---------------------------------------------------------

    def test_required_fields_present(self):
        """Cada item deve conter id, name, description, path."""
        profiles = storage.public_profiles()
        self.assertGreaterEqual(len(profiles), 1)
        for item in profiles:
            for field in ("id", "name", "description", "path"):
                self.assertIn(field, item, f"campo obrigatório ausente: {field}")

    def test_default_always_first(self):
        """default deve ser sempre o primeiro item, mesmo com outros profiles."""
        self._create_profile("zebra")
        self._create_profile("alpha")
        profiles = storage.public_profiles()
        self.assertEqual(profiles[0]["id"], "default")
        self.assertTrue(profiles[0]["is_default"])
        # Demais em ordem alfabética
        self.assertEqual([p["id"] for p in profiles[1:]], ["alpha", "zebra"])

    def test_default_path_is_hermes_home(self):
        profiles = storage.public_profiles()
        default = next(p for p in profiles if p["id"] == "default")
        self.assertEqual(default["path"], str(settings.HERMES_HOME))

    def test_named_profile_path_is_profiles_dir(self):
        self._create_profile("engenheiro", description="Backend engineer")
        profiles = storage.public_profiles()
        eng = next(p for p in profiles if p["id"] == "engenheiro")
        self.assertEqual(eng["path"], str(settings.PROFILES_DIR / "engenheiro"))
        self.assertEqual(eng["description"], "Backend engineer")
        self.assertFalse(eng["is_default"])

    def test_description_read_from_profile_yaml(self):
        self._create_profile("alpha", description="Perfil de testes")
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertEqual(alpha["description"], "Perfil de testes")

    def test_description_empty_when_no_profile_yaml(self):
        self._create_profile("alpha")  # sem profile.yaml
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertEqual(alpha["description"], "")

    def test_model_read_from_config_yaml(self):
        self._create_profile("alpha", model="glm-5.2")
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertEqual(alpha["model"], "glm-5.2")

    def test_model_none_when_no_config_yaml(self):
        self._create_profile("alpha")
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertIsNone(alpha["model"])

    def test_corrupted_profile_yaml_does_not_break_listing(self):
        """profile.yaml corrompido deve resultar em description="", não em erro."""
        pdir = self._create_profile("alpha")
        (pdir / "profile.yaml").write_text(
            "{{{{not valid yaml::::", encoding="utf-8")
        # Não deve levantar
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertEqual(alpha["description"], "")

    def test_job_count_reflected(self):
        self._create_profile("alpha", jobs=[{"id": "j1"}, {"id": "j2"}])
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertEqual(alpha["job_count"], 2)
        self.assertTrue(alpha["has_jobs_file"])

    # ---- leitura sob demanda (critério de aceite) ------------------------

    def test_create_profile_reflects_immediately(self):
        """Criar um profile deve aparecer na próxima chamada, sem reinício."""
        profiles_before = storage.public_profiles()
        ids_before = {p["id"] for p in profiles_before}
        self.assertNotIn("xpto", ids_before)

        self._create_profile("xpto", description="Novo profile")

        profiles_after = storage.public_profiles()
        ids_after = {p["id"] for p in profiles_after}
        self.assertIn("xpto", ids_after)

    def test_remove_profile_reflects_immediately(self):
        """Remover um profile deve desaparecer na próxima chamada."""
        pdir = self._create_profile("temp-profile")
        self.assertIn("temp-profile",
                      {p["id"] for p in storage.public_profiles()})

        # Remove o diretório (simula hermes profile delete)
        import shutil
        shutil.rmtree(pdir)

        self.assertNotIn("temp-profile",
                         {p["id"] for p in storage.public_profiles()})

    def test_empty_profiles_dir_returns_only_default(self):
        """Diretório de profiles vazio → apenas default."""
        profiles = storage.public_profiles()
        self.assertEqual(len(profiles), 1)
        self.assertEqual(profiles[0]["id"], "default")

    # ---- gateway_running --------------------------------------------------

    def test_gateway_running_false_without_pid_file(self):
        self._create_profile("alpha")
        profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertFalse(alpha["gateway_running"])

    def test_gateway_running_false_with_dead_pid(self):
        from unittest import mock
        pdir = self._create_profile("alpha")
        (pdir / "gateway.pid").write_text("999999", encoding="utf-8")
        # Mock os.kill para simular PID morto
        with mock.patch.object(storage.os, "kill", side_effect=ProcessLookupError):
            profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertFalse(alpha["gateway_running"])

    def test_gateway_running_true_with_live_pid(self):
        from unittest import mock
        pdir = self._create_profile("alpha")
        (pdir / "gateway.pid").write_text("12345", encoding="utf-8")
        # Mock os.kill para simular PID vivo (signal 0 não levanta)
        with mock.patch.object(storage.os, "kill", return_value=None):
            profiles = storage.public_profiles()
        alpha = next(p for p in profiles if p["id"] == "alpha")
        self.assertTrue(alpha["gateway_running"])


if __name__ == "__main__":
    unittest.main()
