Create a professional infographic following these specifications:

## Image Specifications

- **Type**: Infographic
- **Layout**: bento-grid — a modular bento grid of rectangular cells with mixed cell sizes; a hero cell for the main point and supporting cells around it. Clear boundaries, consistent padding, visual hierarchy through size. Main title at top; short cell titles and minimal text.
- **Style**: craft-handmade — friendly hand-drawn and paper-craft aesthetic. Light cream paper background (#FFF8F0), warm pastels and soft saturated construction-paper accents, organic slightly imperfect shapes, simple cartoon icons, layered cut-paper shadows, ample whitespace. Strictly illustrated: no realistic or photographic elements. Clear readable casual typography; keywords highlighted.
- **Aspect Ratio**: 16:9
- **Language**: pt-BR

## Core Principles

- Clean canvas, ample whitespace, no complex background textures.
- Use simple cartoon elements and icons only.
- Keep every Portuguese label highly legible and exact.
- Make the command strings visually distinct in monospaced pills.
- Do not include credentials, tokens, secrets, URLs other than `127.0.0.1`.
- Do not invent features, commands, numbers, or UI labels.

## Information Architecture

Title at top: **Como usar o Cronobs**
Subtitle: **Dashboard local para administrar cron jobs do Hermes**

Use a large hero cell: terminal command `hermes cronobs start` with an arrow into a friendly local dashboard browser window. Include `127.0.0.1` and `porta 8700`.

Arrange six smaller supporting bento cells around the hero in an intuitive reading order, each with a large numbered title, concise exact labels, and a hand-drawn icon:

1. **Confira** — command pills `hermes cronobs status`, `/cronobs`, `hermes cronobs stop`; green server-status dot.
2. **Encontre jobs** — profile selector and three view tabs: `Cards`, `Kanban`, `Lista`; filter chips: `Todos`, `Ativos`, `Pausados`.
3. **Olhe a saúde** — compact job cards with clear health badges: `falha de execução`, `falha de entrega`, `atraso`, `sem próxima execução`, `nunca executado`.
4. **Edite ou opere** — small edit panel, `Preview diff`, schedule pills `0 8 * * 1-5`, `every 2h`, `30m`; action chips `Pausar`, `Rodar`, `Duplicar`, `Mover`.
5. **Rode com consciência** — yellow warning card: `pode consumir créditos/tokens`, `pode enviar mensagem`, plus a paused copy card: `cópia pausada`, `histórico zerado`.
6. **Recupere com segurança** — vault/shield and backup folder: `backup`, `jobs.json`, `dois profiles`, large confirmation pill `RESTAURAR`.

Footer, small but legible: **Alterações, exclusões e restaurações criam backup.**

## Text Requirements

All text must be in pt-BR. Preserve the following text exactly:
- `hermes cronobs start`
- `hermes cronobs status`
- `hermes cronobs stop`
- `/cronobs`
- `127.0.0.1`
- `porta 8700`
- `Cards`
- `Kanban`
- `Lista`
- `Todos`
- `Ativos`
- `Pausados`
- `Preview diff`
- `0 8 * * 1-5`
- `every 2h`
- `30m`
- `RESTAURAR`

Prioritize title and command legibility. If space becomes constrained, keep the core labels and use visual icons rather than reducing text to unreadable size.
