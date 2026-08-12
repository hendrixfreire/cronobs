# Cronobs — Contrato da API

O cronobs expõe uma API JSON sobre `http.server`, protegida por token
administrativo e validação de Host/Origin. Não há especificação OpenAPI formal;
este documento serve como contrato canônico para frontend e testes.

## Autenticação e segurança

Todos os endpoints POST exigem:
- Header `Host` em `ALLOWED_REQUEST_HOSTS` (loopback por padrão) — senão `421`.
- Header `Origin` igual à origem do servidor (ou ausente, para clientes não-browser) — senão `403`.
- Header `X-Cronobs-Token` com o token administrativo da sessão — senão `403`.

Endpoints GET não exigem token. OPTIONS (preflight) valida Host/Origin mas não token.

## Endpoints

### POST /api/jobs/{jobId}/dismiss

Dispensa (descarta) um job do card de revisão. Idempotente.

Path params:
- `jobId` — id do job a dispensar.

Body (JSON, opcional):
- `profile` (string, default `"default"`) — profile do job.

Resposta de sucesso (200):
```json
{
  "ok": true,
  "action": "dismiss",
  "profile": "default",
  "job_id": "abc123",
  "idempotent": false,
  "backup": "/path/to/backup.json",
  "tick": {"ok": true},
  "partial": false,
  "warnings": [],
  "job": { "id": "abc123", "state": "dismissed", "enabled": false, "dismissed_at": "...", "...": "..." }
}
```

Comportamento:
- Define `state="dismissed"`, `enabled=false`, limpa `next_run_at`.
- Registra `dismissed_at` e `dismissed_reason="dismissed via cronobs dashboard"`.
- Sincroniza o scheduler via `hermes cron tick` (campo `tick` na resposta).
- Se o scheduler falhar, `partial=true` e `warnings` contém o detalhe; o job
  já foi persistido com sucesso.

Idempotência:
- Dispensar um job já dispensado retorna `200` com `idempotent=true`,
  `backup=null` e sem `tick`. Nenhuma escrita em disco, nenhuma chamada ao
  scheduler. O `dismissed_at` original é preservado.

Erros:
- `400` — job não encontrado (`{"ok": false, "error": "job não encontrado: {id}"}`).
- `403` — token ausente/inválido ou Origin não permitida.
- `421` — Host não permitido.

### Demais endpoints (não-afetados)

- `GET /api/jobs` — lista todos os jobs de todos os profiles com health.
- `GET /api/profiles` — lista profiles disponíveis com metadados completos (`id`, `name`, `description`, `path`, `is_default`, `model`, `gateway_running`, `job_count`, `has_jobs_file`, `jobs_path`). Leitura sob demanda a cada chamada; reflete criação/remoção de profiles imediatamente, sem reinício.
- `GET /api/skills?profile=` — skills disponíveis.
- `GET /api/backups?profile=&limit=` — backups disponíveis.
- `GET /api/operations/{id}` — status de operação assíncrona.
- `POST /api/job/preview` — preview de edição (dry-run).
- `POST /api/job/update` — aplica edição ao job.
- `POST /api/job/status` — pausa/resume job (action: pause|resume).
- `POST /api/job/run` — executa job manualmente (202 + operation).
- `POST /api/job/duplicate` — duplica job.
- `POST /api/job/move` — move job entre profiles.
- `POST /api/job/delete` — remove job.
- `POST /api/backup/restore` — restaura backup.

## Formato de erro padrão

Todas as respostas de erro seguem:
```json
{"ok": false, "error": "mensagem legível"}
```
Status HTTP reflete a classe do erro (400, 403, 404, 421, 500).
