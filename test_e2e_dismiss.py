"""Testes E2E do fluxo de dispensar job via dashboard (Playwright).

Estes testes sobem o servidor HTTP real do cronobs em uma porta efêmera, abrem
o dashboard em um navegador headless (Chromium via Playwright) e exercitam o
fluxo completo de dismiss: renderização do botão, POST para o endpoint,
remoção do card em sucesso, mensagem de erro visível, acessibilidade e bloqueio
de dupla submissão.

Determinismo:
- Cada teste cria seus próprios jobs.json em um TemporaryDirectory isolado.
- runner.run_hermes é mockado para evitar execução real do Hermes.
- Esperas são baseadas em condições (Playwright auto-waiting), nunca sleeps.
- O servidor e o navegador são reiniciados a cada TestCase para isolamento total.
"""

import json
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

def _attention_job(job_id, **overrides):
    """Job que aparece no painel de atenção (last_status='error' → needs_attention)."""
    base = {
        "id": job_id,
        "name": f"Job {job_id}",
        "enabled": True,
        "state": "scheduled",
        "last_run_at": "2026-08-12T10:00:00-03:00",
        "last_status": "error",
        "last_error": "Script exited with code 1",
        "next_run_at": "2026-08-12T11:00:00-03:00",
    }
    base.update(overrides)
    return base


def _write_jobs(path, jobs):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"jobs": jobs}) + "\n", encoding="utf-8")


def _read_jobs(path):
    return json.loads(path.read_text(encoding="utf-8"))["jobs"]


# ── SUÍTE E2E ────────────────────────────────────────────────────────────────

class DismissE2ETest(unittest.TestCase):
    """Testes end-to-end do fluxo de dispensar job no dashboard."""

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

        cls.jobs_path = storage.profile_jobs_path("default")
        _write_jobs(cls.jobs_path, [
            _attention_job("err-001", name="Erro Critico API"),
            _attention_job("err-002", name="Falha Cron Backup"),
        ])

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
        # Cada teste restaura os jobs para o estado inicial.
        _write_jobs(self.jobs_path, [
            _attention_job("err-001", name="Erro Critico API"),
            _attention_job("err-002", name="Falha Cron Backup"),
        ])
        self._playwright = sync_playwright().start()
        self._browser = self._playwright.chromium.launch()

    def tearDown(self):
        self._browser.close()
        self._playwright.stop()

    def _new_context(self):
        """Contexto com Origin matching Host para passar validação same-origin."""
        return self._browser.new_context()

    def _open_dashboard(self, page):
        """Navega para o dashboard e espera o painel de atenção aparecer."""
        page.goto(self.base_url, wait_until="networkidle")
        # Espera determinística: o painel fica visível quando há jobs em atenção.
        page.wait_for_selector("#attention-panel.visible", timeout=10000)
        # Espera os items de atenção serem renderizados.
        page.wait_for_selector(".attention-item", timeout=10000)
        return page

    # ── TESTES: HAPPY PATH ───────────────────────────────────────────────────

    def test_dismiss_button_visible_in_attention_card(self):
        """O botão Dispensar deve estar visível no card de cada job em atenção."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            btn = page.locator("#dismiss-default-err-001")
            self.assertTrue(btn.is_visible(), "Botão Dispensar deve estar visível")
            self.assertEqual(btn.get_attribute("type"), "button")

    def test_click_dismiss_posts_to_api_and_removes_card(self):
        """Clicar Dispensar envia POST /api/jobs/{id}/dismiss e remove o card."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            # Capturar a requisição POST para validar o endpoint.
            dismiss_requests = []
            page.on("request", lambda req: dismiss_requests.append(req) if "/dismiss" in req.url else None)

            btn = page.locator("#dismiss-default-err-001")
            btn.click()

            # Espera determinística: o card é removido do DOM.
            page.wait_for_selector("#attention-item-default-err-001", state="detached", timeout=10000)

            # Validar que a requisição foi feita.
            dismiss_urls = [r.url for r in dismiss_requests if r.method == "POST"]
            self.assertTrue(
                any("/api/jobs/err-001/dismiss" in u for u in dismiss_urls),
                f"POST /api/jobs/err-001/dismiss não foi feito. Requests: {dismiss_urls}",
            )

            # Validar persistência: job fica state=dismissed.
            jobs = _read_jobs(self.jobs_path)
            dismissed = next(j for j in jobs if j["id"] == "err-001")
            self.assertEqual(dismissed["state"], "dismissed")
            self.assertFalse(dismissed["enabled"])
            self.assertIsNone(dismissed["next_run_at"])
            self.assertIsNotNone(dismissed["dismissed_at"])

    def test_dismiss_shows_success_toast(self):
        """Após dismiss bem-sucedido, um toast de sucesso deve aparecer."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            page.locator("#dismiss-default-err-001").click()

            # Espera determinística: toast fica visível com conteúdo.
            page.wait_for_function(
                "() => { const t = document.getElementById('toast'); "
                "return t && t.classList.contains('open') && t.textContent.trim().length > 0; }",
                timeout=10000,
            )
            toast_text = page.locator("#toast").inner_text()
            # A chave de i18n 'dsok' em pt-BR: "Job dispensado do painel de atenção."
            self.assertIn("dispensado", toast_text.lower())

    def test_dismiss_one_job_keeps_other_cards(self):
        """Dispensar um job não remove os outros cards do painel."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            page.locator("#dismiss-default-err-001").click()
            page.wait_for_selector("#attention-item-default-err-001", state="detached", timeout=10000)

            # O segundo job deve continuar visível.
            self.assertTrue(
                page.locator("#attention-item-default-err-002").is_visible(),
                "O card do segundo job deve permanecer após dispensar o primeiro.",
            )

    # ── TESTES: CENÁRIO DE ERRO ──────────────────────────────────────────────

    def test_dismiss_error_keeps_card_and_shows_error_message(self):
        """Quando o POST falha, o card permanece e uma mensagem de erro é visível."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            # Interceptar a chamada de dismiss e retornar erro 500.
            def handle_route(route):
                if "/dismiss" in route.request.url:
                    route.fulfill(status=500, content_type="application/json",
                                  body=json.dumps({"ok": False, "error": "Internal Server Error"}))
                else:
                    route.continue_()

            page.route("**/api/jobs/**", handle_route)

            btn = page.locator("#dismiss-default-err-001")
            btn.click()

            # Espera determinística: toast de erro aparece.
            page.wait_for_function(
                "() => { const t = document.getElementById('toast'); "
                "return t && t.classList.contains('open') && t.textContent.trim().length > 0; }",
                timeout=10000,
            )
            # A chave 'dser' em pt-BR: "Não foi possível dispensar o job."
            toast_text = page.locator("#toast").inner_text().lower()
            self.assertTrue(
                "dispensar" in toast_text or "não foi possível" in toast_text,
                f"Toast deveria mostrar mensagem de erro. Texto: {toast_text}",
            )

            # O card deve permanecer no DOM.
            self.assertTrue(
                page.locator("#attention-item-default-err-001").is_visible(),
                "O card deve permanecer visível após erro de dismiss.",
            )

            # O botão deve ser reabilitado após erro.
            btn_after = page.locator("#dismiss-default-err-001")
            self.assertFalse(
                btn_after.is_disabled(),
                "O botão deve ser reabilitado após erro.",
            )

            # O job NÃO deve ter sido persistido como dismissed.
            jobs = _read_jobs(self.jobs_path)
            job = next(j for j in jobs if j["id"] == "err-001")
            self.assertNotEqual(job["state"], "dismissed")

    # ── TESTES: ACESSIBILIDADE ───────────────────────────────────────────────

    def test_dismiss_button_has_accessible_name_with_job_name(self):
        """O aria-label do botão deve incluir o nome do job."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            btn = page.locator("#dismiss-default-err-001")
            aria_label = btn.get_attribute("aria-label") or ""
            self.assertTrue(aria_label, "Botão deve ter aria-label")
            self.assertIn("Erro Critico API", aria_label,
                          "aria-label deve conter o nome do job")
            # A chave 'dsp' em pt-BR é "Dispensar".
            self.assertIn("Dispensar", aria_label,
                          "aria-label deve conter o verbo de ação")

    def test_dismiss_button_is_keyboard_accessible(self):
        """O botão Dispensar deve ser alcançável e ativável por teclado (Enter)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            btn = page.locator("#dismiss-default-err-001")

            # Focar diretamente o botão e verificar foco.
            btn.focus()
            self.assertTrue(btn.evaluate("el => el === document.activeElement"),
                            "O botão deve receber foco")

            # Ativar com Enter.
            btn.press("Enter")

            # Espera determinística: card removido.
            page.wait_for_selector("#attention-item-default-err-001", state="detached", timeout=10000)

            # Validar persistência.
            jobs = _read_jobs(self.jobs_path)
            dismissed = next(j for j in jobs if j["id"] == "err-001")
            self.assertEqual(dismissed["state"], "dismissed")

    def test_dismiss_button_is_native_button_element(self):
        """O elemento deve ser um <button> nativo (semântica correta para a11y)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            btn = page.locator("#dismiss-default-err-001")
            tag = btn.evaluate("el => el.tagName.toLowerCase()")
            self.assertEqual(tag, "button", "O elemento deve ser um <button> nativo")

    # ── TESTES: DUPLA SUBMISSÃO ──────────────────────────────────────────────

    def test_double_submission_is_blocked(self):
        """Cliques repetidos não devem disparar múltiplos POSTs para o endpoint.

        A guarda de dupla submissão é um Set no JS (dismissingJobs). O botão é
        disabled no primeiro clique, mas o teste precisa validar a guarda no
        nível do handler JS — não apenas o atributo disabled, que é defesa em
        profundidade. Para isso, chamamos dismissJob() diretamente via JS,
        simulando cliques rápidos antes do disabled fazer efeito.
        """
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            # Rastrear todas as requisições de dismiss que chegam ao servidor.
            dismiss_count = 0

            def count_dismiss(route):
                nonlocal dismiss_count
                if "/dismiss" in route.request.url:
                    dismiss_count += 1
                route.continue_()

            page.route("**/api/jobs/**", count_dismiss)

            # Disparar dismissJob 3x em sucessão imediata via JS.
            # O segundo e terceiro devem ser bloqueados pelo Set.
            page.evaluate("""() => {
                dismissJob(null, 'default', 'err-001');
                dismissJob(null, 'default', 'err-001');
                dismissJob(null, 'default', 'err-001');
            }""")

            # Esperar o card ser removido (sucesso do primeiro clique).
            page.wait_for_selector("#attention-item-default-err-001", state="detached", timeout=10000)

            # Aguardar qualquer requisição pendente resolver.
            page.wait_for_timeout(500)

            self.assertEqual(
                dismiss_count, 1,
                f"Deveria ter exatamente 1 POST de dismiss, mas houve {dismiss_count}. "
                "Dupla submissão não está sendo bloqueada.",
            )

    # ── TESTE: LOADING STATE ─────────────────────────────────────────────────

    def test_dismiss_button_shows_loading_state(self):
        """Durante o POST, o botão deve mostrar estado de carregamento (disabled + texto)."""
        with self._new_context() as ctx:
            page = ctx.new_page()
            self._open_dashboard(page)

            # Interceptar para capturar o estado do botão durante a requisição.
            dismiss_states = []

            def capture_state(route):
                if "/dismiss" in route.request.url:
                    btn = page.locator("#dismiss-default-err-001")
                    dismiss_states.append({
                        "disabled": btn.is_disabled(),
                        "text": btn.inner_text(),
                        "aria_busy": btn.get_attribute("aria-busy"),
                    })
                route.continue_()

            page.route("**/api/jobs/**", capture_state)

            page.locator("#dismiss-default-err-001").click()

            # Esperar o card ser removido (sucesso).
            page.wait_for_selector("#attention-item-default-err-001", state="detached", timeout=10000)

            # Validar que o botão estava em estado de carregamento quando a req foi feita.
            self.assertTrue(dismiss_states, "Deveria ter capturado o estado do botão durante a requisição")
            state = dismiss_states[0]
            self.assertTrue(state["disabled"], "Botão deve estar disabled durante a requisição")
            self.assertEqual(state["aria_busy"], "true", "Botão deve ter aria-busy='true'")
            # A chave 'dsps' em pt-BR: "Dispensando..." — CSS aplica text-transform: uppercase.
            self.assertIn("dispensando", state["text"].lower(),
                          f"Texto do botão durante loading deveria ser 'Dispensando...'. Foi: {state['text']}")


if __name__ == "__main__":
    unittest.main()
