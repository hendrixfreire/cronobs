# Como usar o Cronobs

## Overview
Guia visual do dashboard administrativo local para cron jobs do Hermes: iniciar, localizar, acompanhar, operar e recuperar jobs.

## Learning Objectives
The viewer will understand:
1. como iniciar, verificar e encerrar o Cronobs;
2. como acompanhar jobs de todos os profiles;
3. como executar alterações com backup e rollback.

---

## Section 1: Abra o Cronobs

**Key Concept**: Inicie o dashboard local e acesse sua interface no navegador.

**Content**:
- `hermes cronobs start`
- `hermes cronobs` sem subcomando inicia o dashboard.
- O servidor local usa, por padrão, `127.0.0.1` e a porta `8700`.

**Visual Element**:
- Type: terminal + browser
- Subject: comando no terminal levando para um dashboard local
- Treatment: seta simples do terminal para a URL local

**Text Labels**:
- Headline: "1. Abra"
- Action: "hermes cronobs start"
- Labels: "127.0.0.1", "porta 8700", "dashboard local"

---

## Section 2: Confira o estado

**Key Concept**: Use o comando de status para confirmar que o serviço está disponível.

**Content**:
- `hermes cronobs status`
- O slash command `/cronobs` mostra o status do Cron Observatory.
- `hermes cronobs stop`

**Visual Element**:
- Type: status indicator
- Subject: sinal verde de servidor em execução, com opções status e stop
- Treatment: pequeno painel de controle

**Text Labels**:
- Headline: "2. Confira"
- Labels: "status", "/cronobs", "stop"

---

## Section 3: Encontre os jobs

**Key Concept**: O Cronobs reúne jobs do profile `default` e dos profiles em `~/.hermes/profiles`.

**Content**:
- O Cronobs carrega jobs do profile `default` e dos profiles em `~/.hermes/profiles`.
- A tela oferece as visualizações “Cards”, “Kanban” e “Lista”.
- A tela permite filtrar jobs por “Todos”, “Ativos”, “Pausados” e profile.

**Visual Element**:
- Type: dashboard filter + three view cards
- Subject: seletor de profile e abas Cards, Kanban, Lista
- Treatment: módulos organizados e legíveis

**Text Labels**:
- Headline: "3. Encontre"
- Labels: "Todos", "Ativos", "Pausados", "Cards", "Kanban", "Lista"

---

## Section 4: Olhe a saúde

**Key Concept**: Use os sinais operacionais para priorizar jobs que requerem atenção.

**Content**:
- A saúde de um job pode indicar: falha de execução, falha de entrega, atraso, ausência de próxima execução e nunca executado.
- “Nunca executado” é informativo.

**Visual Element**:
- Type: health status panel
- Subject: alertas vermelho, amarelo e verde em cards de job
- Treatment: ícones diretos, sem poluição visual

**Text Labels**:
- Headline: "4. Olhe a saúde"
- Labels: "falha de execução", "falha de entrega", "atraso", "sem próxima execução", "nunca executado"

---

## Section 5: Edite ou opere

**Key Concept**: Edite a configuração e use as ações do job quando necessário.

**Content**:
- O formulário de edição inclui: nome, schedule, prompt, entrega, script, skills, toolsets, modelo, provider, Base URL e contexto de outros jobs.
- Ao editar, o Cronobs mostra “Preview diff”.
- O schedule aceita expressão cron de 5 campos, por exemplo `0 8 * * 1-5`, ou intervalo, por exemplo `every 2h` e `30m`.
- O dashboard visualiza, edita, pausa, executa, duplica, move e restaura jobs.

**Visual Element**:
- Type: edit form + diff + action buttons
- Subject: painel de edição com um diff lado a lado e ações de job
- Treatment: destaque para schedule e Preview diff

**Text Labels**:
- Headline: "5. Edite ou opere"
- Labels: "Preview diff", "0 8 * * 1-5", "every 2h", "30m", "Pausar", "Rodar", "Duplicar", "Mover"

---

## Section 6: Rode com consciência

**Key Concept**: Executar um job agora pode ter efeitos externos.

**Content**:
- Rodar um job agora pode consumir créditos/tokens e enviar mensagem no canal configurado.
- Uma cópia é criada pausada e com histórico zerado.

**Visual Element**:
- Type: warning callout
- Subject: botão Rodar com ícones de créditos/tokens e canal de mensagem; cópia pausada ao lado
- Treatment: aviso amarelo, ação explícita

**Text Labels**:
- Headline: "6. Rode com consciência"
- Labels: "pode consumir créditos/tokens", "pode enviar mensagem", "cópia pausada", "histórico zerado"

---

## Section 7: Use backups e rollback

**Key Concept**: Alterações e recuperação têm proteção por backup e confirmação.

**Content**:
- Antes de salvar alterações, excluir ou restaurar, o Cronobs cria backup.
- Mover um job cria backups nos dois profiles.
- Restaurar restaura o `jobs.json` inteiro de um profile; o `jobs.json` atual é salvo como backup antes.
- O rollback exige digitar `RESTAURAR` para confirmar.

**Visual Element**:
- Type: backup vault + rollback arrow
- Subject: arquivo `jobs.json`, cópia de segurança e confirmação textual
- Treatment: módulo final com escudo, pasta de backup e seta de restauração

**Text Labels**:
- Headline: "7. Recupere com segurança"
- Labels: "backup", "jobs.json", "dois profiles", "RESTAURAR"

---

## Data Points (Verbatim)

### Statistics
- Não há estatísticas na fonte.

### Quotes
- Não há citações atribuídas na fonte.

### Key Terms
- **Cronobs**: “dashboard administrativo de cron jobs do Hermes”.
- **Preview diff**: preview disponível ao editar.
- **Rollback**: restauração do `jobs.json` inteiro de um profile.

---

## Design Instructions

### Style Preferences
- Guia amigável para iniciantes.
- Sem instruções de cor fornecidas.

### Layout Preferences
- Nenhuma preferência explícita além de “infográfico”.

### Other Requirements
- Idioma: pt-BR.
- Conteúdo ensinando como usar o Cronobs.
