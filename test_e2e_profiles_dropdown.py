"""Testes E2E da sincronização do dropdown de profiles (task t_5e41eae7).

Valida a integração de ponta a ponta entre o <select> do dashboard
(static/dashboard.js) e o endpoint GET /api/profiles (storage.public_profiles):

- Carregamento inicial: o dropdown lista os profiles reais do diretório,
  inclusive profiles SEM jobs (o seletor antigo, derivado dos jobs, os excluía).
- Atualização ao adicionar/remover profiles: o refetch ao focar o dropdown
  reflete criação/remoção de diretórios sem refresh manual da página.
- Estados de erro e vazio: opções dedicadas, sem quebrar o restante da UI.
- Preservação da seleção: a escolha sobrevive ao refetch; cai para "all"
  quando o profile selecionado é removido.
- Fonte injetável: getProfiles é o ponto único de entrada do fetch — os
  call sites de refresh passam por ele (swap de mock em testes funciona).

Determinismo:
- Cada teste cria os profiles/jobs em um TemporaryDirectory isolado.
- runner.run_hermes é mockado para evitar execução real do Hermes.
- Esperas são baseadas em condições (Playwright auto-waiting), nunca sleeps.
- O servidor e o navegador são reiniciados a cada TestCase para isolamento total.
"""

import json
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import operations
import server
import settings
import storage
from playwright.sync_api import sync_playwright


# ── HELPERS DE DADOS ─────────────────────────────────────────────────────────

def _scheduled_job(job_id, **overrides):
    """Job comum (sem erro) para o dashboard renderizar normalmente."""
    base = {
        "id": job_id,
        "name": f"Job {job_id}",
        "enabled": True,
        "state": "scheduled",
        "last_run_at": "2026-08-12T10:00:00-03:00",
        "last_status": "ok",
        "next_run_at": "2026-08-12T11:00:00-03:00",
    }
    base.update(overrides)
    return base


def _write_jobs(path, jobs):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"jobs": jobs}) + "\n", encoding="utf-8")


def _create_profile(name, description=None):
    """Cria um diretório de profile (simula `hermes profile create`)."""
    pdir = settings.PROFILES_DIR / name
    pdir.mkdir(parents=True, exist_ok=True)
    if description is not None:
        (pdir / "profile.yaml").write_text(
            f"description: {description}\n", encoding="utf-8")
    return pdir


# ── SUÍTE E2E ────────────────────────────────────────────────────────────────

class ProfilesDropdownE2ETest(unittest.TestCase):
    """Testes end-to-end do dropdown de profiles no dashboard."""

    PROFILE_ALPHA = "alpha"
    PROFILE_ZEBRA = "zebra"

    @classmethod
    def setUpClass(cls):
        # --- Ambiente isolado ---
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.home = Path(cls.temp_dir.name)
        cls._orig_home = settings.HERMES_HOME
        cls._orig_profiles = settings.PROFILES_DIR
        settings.HERMES_HOME = cls.home
        settings.PROFILES_DIR = cls.home / "profiles"
        with storage.PROFILE_LOCKS_GUARD:
            storage.PROFILE_LOCKS.clear()

        # Jobs para o profile default renderizarem o dashboard.
        cls.jobs_path = storage.profile_jobs_path("default")
        _write_jobs(cls.jobs_path, [
            _scheduled_job("j-001", name="Job Normal A"),
            _scheduled_job("j-002", name="Job Normal B"),
        ])

        # Profiles reais no diretório (alpha com descrição, zebra SEM jobs).
        _create_profile(cls.PROFILE_ALPHA, description="Perfil de testes")
        _create_profile(cls.PROFILE_ZEBRA)

        # Mockar runner.run_hermes para evitar execução real do Hermes.
        cls._runner_patcher = mock.patch.object(
            operations.runner, "run_hermes",
            return_value={"ok": True},
        )
        cls._runner_patcher.start()

        # --- Servidor HTTP real ---
        cls.httpd = server.CronobsHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.server_thread = threading.Thread(
            target=cls.httpd.serve_forever, daemon=True
        )
        cls.server_thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.server_thread.join(timeout=5)
        cls._runner_patcher.stop()
        settings.HERMES_HOME = cls._orig_home
        settings.PROFILES_DIR = cls._orig_profiles
        cls.temp_dir.cleanup()

    def setUp(self):
        # Cada teste restaura o estado dos profiles (remove profiles criados
        # por testes anteriores que simulam criação/remoção).
        for name in ("xpto", "temp-profile"):
            pdir = settings.PROFILES_DIR / name
            if pdir.exists():
                shutil.rmtree(pdir)
        self._playwright = sync_playwright().start()
        self._browser = self._playwright.chromium.launch()

    def tearDown(self):
        self._browser.close()
        self._playwright.stop()

    def _new_context(self):
        """Contexto com Origin matching Host para passar validação same-origin."""
        return self._browser.new_context()

    def _open_dashboard(self, page, *, wait_for_profile=None):
        """Navega para o dashboard e espera o dropdown populado.

        O dropdown só ganha options após GET /api/profiles resolver (que roda
        dentro de fetchJobs no init), então esperar por uma option específica
        garante que o carregamento inicial terminou.
        """
        page.goto(self.base_url, wait_until="networkidle")
        target = wait_for_profile or self.PROFILE_ALPHA
        # Options de <select> fechado são "hidden" para o Playwright: esperar
        # por attached (existência no DOM), não por visible.
        page.wait_for_selector(
            f'#filter-profile option[value="{target}"]',
            state="attached", timeout=10000)
        return page

    def _refetch_on_focus(self, page):
        """Dispara o refetch ao focar o dropdown (mesmo caminho do clique)."""
        page.locator("#filter-profile").focus()
        page.locator("#filter-profile").blur()

    def _option_values(self, page):
        return page.eval_on_selector_all(
            "#filter-profile option",
            "opts => opts.map(o => o.value)",
        )

    def _option_texts(self, page):
        return page.eval_on_selector_all(
            "#filter-profile option",
            "opts => opts.map(o => o.textContent)",
        )

    # ── CARREGAMENTO INICIAL ────────────────────────────────────────────────

    def test_initial_loading_lists_all_real_profiles(self):
        """O dropdown lista 'all' + todos os profiles do diretório."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            values = self._option_values(page)
            self.assertEqual(
                set(values),
                {"all", "default", self.PROFILE_ALPHA, self.PROFILE_ZEBRA},
                f"Dropdown deveria listar all+default+alpha+zebra. Valores: {values}",
            )
            # Ordenação: all primeiro, default em seguida, demais alfabéticos.
            self.assertEqual(values[0], "all")
            self.assertEqual(values[1], "default")
            self.assertEqual(values[2:], ["alpha", "zebra"])

    def test_profile_without_jobs_appears(self):
        """Profile SEM jobs.json aparece no dropdown (fonte = diretório).

        Este é o critério central da integração: o seletor antigo derivava
        profiles dos jobs e excluía profiles vazios.
        """
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            self.assertTrue(
                page.locator(f'#filter-profile option[value="{self.PROFILE_ZEBRA}"]')
                .count() == 1,
                "Profile sem jobs deve aparecer no dropdown",
            )

    def test_enriched_contract_fields_render(self):
        """Description e path do contrato enriquecido aparecem na option."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            opt = page.locator(f'#filter-profile option[value="{self.PROFILE_ALPHA}"]')
            self.assertIn("Perfil de testes", opt.inner_text(),
                          "A description vinda do profile.yaml deve aparecer")
            title = opt.get_attribute("title") or ""
            self.assertIn("alpha", title,
                          "O path deve estar disponível como tooltip (title)")

    # ── ATUALIZAÇÃO AO ADICIONAR/REMOVER PROFILES ───────────────────────────

    def test_new_profile_appears_after_refetch_without_reload(self):
        """Criar um profile reflete no dropdown após refetch (sem refresh manual)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)
            self.assertNotIn("xpto", self._option_values(page))

            _create_profile("xpto", description="Novo profile")
            try:
                self._refetch_on_focus(page)
                page.wait_for_selector(
                    '#filter-profile option[value="xpto"]',
                    state="attached", timeout=10000)
                self.assertIn("xpto", self._option_values(page))
            finally:
                shutil.rmtree(settings.PROFILES_DIR / "xpto", ignore_errors=True)

    def test_removed_profile_disappears_after_refetch_without_reload(self):
        """Remover um profile reflete no dropdown após refetch (sem refresh manual)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)
            self.assertIn(self.PROFILE_ZEBRA, self._option_values(page))

            shutil.rmtree(settings.PROFILES_DIR / self.PROFILE_ZEBRA)
            try:
                self._refetch_on_focus(page)
                page.wait_for_function(
                    """() => {
                      const opts = Array.from(document.querySelectorAll('#filter-profile option'));
                      return !opts.some(o => o.value === 'zebra');
                    }""",
                    timeout=10000,
                )
                self.assertNotIn(self.PROFILE_ZEBRA, self._option_values(page))
            finally:
                _create_profile(self.PROFILE_ZEBRA)

    # ── ESTADOS DE ERRO E VAZIO ─────────────────────────────────────────────

    def test_error_state_shows_error_option_and_keeps_ui(self):
        """Falha no GET /api/profiles → opção de erro no dropdown, UI segue ok."""
        with self._new_context() as ctx:
            page = ctx.new_page()

            def fail_profiles(route):
                route.fulfill(status=500, content_type="application/json",
                              body=json.dumps({"ok": False, "error": "boom"}))

            page.route("**/api/profiles", fail_profiles)
            page.goto(self.base_url, wait_until="networkidle")
            # No estado de erro o dropdown mostra a option dedicada (que
            # substitui a lista) — esperar por ela é o sinal de fetch concluído.
            page.wait_for_selector(
                '#filter-profile option:has-text("Falha ao carregar profiles")',
                state="attached", timeout=10000)

            texts = self._option_texts(page)
            self.assertTrue(
                any("Falha ao carregar profiles" in t for t in texts),
                f"Dropdown deveria mostrar a opção de erro. Textos: {texts}",
            )
            # A UI dos jobs continua funcional (cards renderizados).
            self.assertTrue(page.locator("#grid").is_visible(),
                            "O grid de jobs deve continuar visível")

    def test_empty_state_shows_no_profiles_option(self):
        """Lista vazia de profiles → opção dedicada 'Nenhum profile encontrado'."""
        with self._new_context() as ctx:
            page = ctx.new_page()

            def empty_profiles(route):
                route.fulfill(status=200, content_type="application/json",
                              body=json.dumps({"profiles": []}))

            page.route("**/api/profiles", empty_profiles)
            page.goto(self.base_url, wait_until="networkidle")
            # Estado vazio → option dedicada "Nenhum profile encontrado".
            page.wait_for_selector(
                '#filter-profile option:has-text("Nenhum profile encontrado")',
                state="attached", timeout=10000)

            texts = self._option_texts(page)
            self.assertTrue(
                any("Nenhum profile encontrado" in t for t in texts),
                f"Dropdown deveria mostrar a opção de vazio. Textos: {texts}",
            )

    # ── PRESERVAÇÃO DA SELEÇÃO ──────────────────────────────────────────────

    def test_selection_preserved_across_refetch(self):
        """A seleção sobrevive ao refetch ao focar o dropdown."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            page.select_option("#filter-profile", self.PROFILE_ALPHA)
            page.wait_for_function(
                "() => document.getElementById('filter-profile').value === 'alpha'")

            self._refetch_on_focus(page)
            page.wait_for_function(
                "() => document.getElementById('filter-profile').value === 'alpha'",
                timeout=10000,
            )
            self.assertEqual(
                page.locator("#filter-profile").input_value(),
                self.PROFILE_ALPHA,
                "A seleção deve ser preservada após o refetch",
            )

    def test_selection_falls_back_to_all_when_profile_removed(self):
        """Profile selecionado removido → seleção cai para 'all' no refetch."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            page.select_option("#filter-profile", self.PROFILE_ZEBRA)
            page.wait_for_function(
                "() => document.getElementById('filter-profile').value === 'zebra'")

            shutil.rmtree(settings.PROFILES_DIR / self.PROFILE_ZEBRA)
            try:
                self._refetch_on_focus(page)
                page.wait_for_function(
                    "() => document.getElementById('filter-profile').value === 'all'",
                    timeout=10000,
                )
                self.assertEqual(
                    page.locator("#filter-profile").input_value(),
                    "all",
                    "Seleção deve cair para 'all' quando o profile some",
                )
            finally:
                _create_profile(self.PROFILE_ZEBRA)

    # ── FONTE INJETÁVEL ─────────────────────────────────────────────────────

    def test_getProfiles_injectable_is_used_for_refetch(self):
        """Os call sites de refresh passam por getProfiles (ponto de injeção)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            page.evaluate("""() => {
                window.__profileFetches = 0;
                const orig = getProfiles;
                getProfiles = async () => {
                    window.__profileFetches += 1;
                    await orig();
                };
            }""")

            self._refetch_on_focus(page)
            page.wait_for_function(
                "() => window.__profileFetches >= 1", timeout=10000)
            count_after_focus = page.evaluate("() => window.__profileFetches")
            self.assertGreaterEqual(
                count_after_focus, 1,
                "O refetch ao focar o dropdown deve passar por getProfiles",
            )

            # O caminho fetchJobs (polling de 30s / botão sync) também passa
            # pelo getProfiles — dispara via botão e confirma incremento.
            page.click("#sync-btn")
            page.wait_for_function(
                "() => window.__profileFetches >= 2", timeout=10000)
            count_after_sync = page.evaluate("() => window.__profileFetches")
            self.assertGreaterEqual(
                count_after_sync, 2,
                "fetchJobs (botão sync) deve passar por getProfiles",
            )


if __name__ == "__main__":
    unittest.main()
