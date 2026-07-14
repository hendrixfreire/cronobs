# Plano de melhorias do Cronobs

Este documento é o registro central da evolução do Cronobs. Ele reúne o backlog priorizado, a ordem de implementação, os critérios de aceite e o histórico das mudanças realizadas.

## Como trabalhar com este documento

- Implementar somente um item por vez.
- Antes de começar, mudar o item de `Pendente` para `Em andamento`.
- Não iniciar o item seguinte enquanto o atual não estiver implementado e verificado.
- Ao concluir, registrar arquivos alterados, verificações executadas, decisões e limitações conhecidas.
- Mudanças de escopo devem ser registradas no histórico, sem apagar decisões anteriores.
- O histórico é append-only: entradas antigas não devem ser reescritas para parecer que uma decisão sempre existiu.

## Estados

- `Pendente`: ainda não iniciado.
- `Em andamento`: item atual, com trabalho ativo.
- `Bloqueado`: depende de decisão, permissão ou mudança externa.
- `Concluído`: implementado e verificado conforme os critérios de aceite.
- `Cancelado`: removido do escopo, com justificativa registrada.

## Resumo do progresso

| Ordem | Item | Prioridade | Estado |
|---:|---|---|---|
| 1 | Proteger a API local | Crítica | Concluído |
| 2 | Tratar erros de leitura e comunicação | Crítica | Concluído |
| 3 | Evitar bloqueio do servidor | Crítica | Concluído |
| 4 | Garantir consistência das escritas e backups | Crítica | Concluído |
| 5 | Corrigir a semântica e o fluxo do Kanban | Alta | Pendente |
| 6 | Criar visão operacional de falhas | Alta | Pendente |
| 7 | Adicionar busca global e filtros úteis | Alta | Pendente |
| 8 | Melhorar o banner da próxima execução | Média | Pendente |
| 9 | Simplificar ações e formulários | Média | Pendente |
| 10 | Melhorar acessibilidade | Alta | Pendente |
| 11 | Revisar responsividade e densidade visual | Média | Pendente |
| 12 | Consolidar internacionalização e configuração | Média | Pendente |
| 13 | Separar frontend, estilos e backend | Baixa | Pendente |

## Ordem de implementação

### 1. Proteger a API local

**Estado:** Concluído  
**Objetivo:** impedir que páginas externas chamem a API local do Cronobs para ler ou alterar cron jobs.

Escopo:

- Remover `Access-Control-Allow-Origin: *` quando ele não for necessário.
- Validar `Origin` e `Host` nas requisições mutáveis.
- Gerar um token temporário na inicialização do servidor.
- Exigir o token em todas as requisições `POST`.
- Manter a integração do iframe com a API funcionando.
- Retornar erros claros para requisições rejeitadas.

Critérios de aceite:

- A interface continua listando e alterando jobs normalmente.
- Um `POST` sem token válido é rejeitado.
- Uma origem externa não consegue executar ações administrativas.
- As proteções possuem testes automatizados ou uma verificação reproduzível documentada.

### 2. Tratar erros de leitura e comunicação

**Estado:** Concluído  
**Objetivo:** evitar que falhas reais pareçam listas vazias ou operações bem-sucedidas.

Escopo:

- Fazer `get_all_jobs()` reportar profiles e arquivos inválidos.
- Verificar `res.ok` e o campo `ok` em todas as chamadas do frontend.
- Criar estado de erro persistente com opção de tentar novamente.
- Diferenciar falha de gravação, falha de `cron tick` e falha de execução.
- Não apresentar sucesso quando o arquivo foi salvo, mas o scheduler não recarregou.
- Limpar corretamente o estado de carregamento após uma falha.

Critérios de aceite:

- Um `jobs.json` inválido aparece como erro identificável no dashboard.
- Uma resposta HTTP com erro nunca é renderizada como lista vazia.
- Falhas de `cron tick` são exibidas como sucesso parcial ou erro, conforme o caso.

### 3. Evitar bloqueio do servidor

**Estado:** Concluído  
**Objetivo:** manter dashboard e API responsivos durante operações demoradas.

Escopo:

- Avaliar a troca de `HTTPServer` por `ThreadingHTTPServer`.
- Executar jobs e comandos demorados em background.
- Retornar um identificador de operação e estado inicial para execuções assíncronas.
- Mostrar estados como `na fila`, `executando`, `concluído` e `falhou`.
- Definir timeouts explícitos e mensagens de recuperação.
- Preparar locks por profile antes de permitir escritas concorrentes.

Critérios de aceite:

- Carregar jobs e navegar no dashboard continua funcionando durante `cron run` e carregamento de skills.
- Duas operações concorrentes no mesmo profile não corrompem o arquivo.
- O frontend exibe o estado real da operação em andamento.

### 4. Garantir consistência das escritas e backups

**Estado:** Concluído  
**Objetivo:** impedir perda de dados, colisões de backup e alterações parciais silenciosas.

Escopo:

- Tornar os nomes de backup únicos usando microssegundos ou UUID.
- Adicionar lock de escrita por profile.
- Tratar movimento entre profiles como operação transacional ou com rollback seguro.
- Definir comportamento para falha parcial em operações em lote.
- Validar o arquivo final depois da substituição atômica.
- Revisar retenção e limite de backups.

Critérios de aceite:

- Duas alterações no mesmo segundo geram backups diferentes.
- Uma falha ao mover um job não o remove da origem sem criá-lo no destino.
- Operações em lote informam quais itens foram ou não aplicados.

### 5. Corrigir a semântica e o fluxo do Kanban

**Estado:** Pendente  
**Objetivo:** tornar o arraste previsível e impedir mudanças inesperadas de schedule.

Escopo:

- Tornar a visão `Próxima janela` somente leitura.
- Limitar edição por arraste a dimensões com correspondência direta e compreensível.
- Padronizar quando uma alteração é imediata e quando fica pendente.
- Adicionar ação `Descartar alterações`.
- Mostrar resumo das alterações antes de salvar.
- Preservar alterações pendentes após um refresh sem mascarar o estado real do servidor.
- Tratar sucesso parcial no salvamento em lote.

Critérios de aceite:

- Arrastar um card em uma visualização temporal não altera sua periodicidade.
- O usuário consegue revisar e descartar mudanças pendentes.
- Nenhum movimento entre profiles é salvo acidentalmente sem feedback adequado.

### 6. Criar visão operacional de falhas

**Estado:** Pendente  
**Objetivo:** transformar o dashboard em uma ferramenta de observabilidade dos cron jobs.

Escopo:

- Exibir jobs com erro na última execução.
- Exibir falhas de entrega separadamente.
- Identificar jobs atrasados, sem próxima execução ou que nunca rodaram.
- Exibir `last_error` e `last_delivery_error` de forma segura.
- Adicionar indicadores mais úteis que o total histórico de execuções.
- Avaliar métricas de taxa de sucesso, duração, tokens e custo quando os dados existirem.
- Criar uma área `Requer atenção`.

Critérios de aceite:

- O usuário consegue identificar rapidamente todos os jobs que exigem intervenção.
- Erros possuem data, origem e mensagem acessível.
- Os indicadores diferenciam inventário de saúde operacional.

### 7. Adicionar busca global e filtros úteis

**Estado:** Pendente  
**Objetivo:** localizar jobs rapidamente em instalações com muitos profiles e automações.

Escopo:

- Buscar por nome, ID, prompt, skill, script, toolset e entrega.
- Adicionar atalho `/` para focar a busca.
- Permitir combinar busca com filtros existentes.
- Considerar filtros de erro, atrasado e nunca executado.
- Avaliar filtros salvos no `localStorage`.

Critérios de aceite:

- A busca funciona nas três visualizações.
- Busca e filtros combinados apresentam contagem correta.
- O estado vazio diferencia ausência de jobs de ausência de resultados.

### 8. Melhorar o banner da próxima execução

**Estado:** Pendente  
**Objetivo:** tornar o banner confiável em todos os estados do scheduler.

Escopo:

- Exibir estado claro quando não houver job agendado.
- Remover dados antigos quando a lista ativa ficar vazia.
- Diferenciar job atrasado, executando e agendado.
- Exibir timezone explicitamente e torná-lo configurável.
- Permitir abrir ou localizar o job pelo banner.
- Avaliar uma timeline das próximas 24 horas.

Critérios de aceite:

- O banner nunca fica preso em `carregando` sem explicação.
- Mudanças de estado são refletidas sem dados residuais.
- Horário e timezone são inequívocos.

### 9. Simplificar ações e formulários

**Estado:** Pendente  
**Objetivo:** reduzir ruído visual e substituir prompts nativos por fluxos consistentes.

Escopo:

- Manter `Editar`, `Rodar` e `Pausar/Ativar` como ações principais.
- Mover `Duplicar`, `Mover` e `Excluir` para ações secundárias.
- Substituir `window.prompt()` por modais com validação.
- Adicionar estados de carregamento e desabilitar ações durante o envio.
- Melhorar o editor de schedule e indicar timezone.
- Avaliar select ou autocomplete para entrega, modelo, provider e toolsets.

Critérios de aceite:

- Não há fluxo administrativo dependente de `window.prompt()`.
- Ações em andamento não podem ser disparadas repetidamente.
- Formulários mostram validação junto ao campo responsável.

### 10. Melhorar acessibilidade

**Estado:** Pendente  
**Objetivo:** permitir uso eficiente por teclado, leitores de tela e diferentes capacidades visuais.

Escopo:

- Adicionar semântica de diálogo, títulos associados e `aria-modal`.
- Implementar foco inicial, focus trap, retorno do foco e fechamento por `Escape`.
- Adicionar `aria-live` aos feedbacks assíncronos.
- Tornar tooltips acessíveis por teclado e toque.
- Adicionar nomes acessíveis a botões de ícone.
- Aumentar tamanhos mínimos de texto e áreas clicáveis.
- Revisar contraste nos temas claro e escuro.
- Não depender apenas de cor para comunicar status.

Critérios de aceite:

- Todos os fluxos principais funcionam apenas com teclado.
- Modais mantêm e devolvem foco corretamente.
- Status, erros e toasts são anunciados por tecnologia assistiva.

### 11. Revisar responsividade e densidade visual

**Estado:** Pendente  
**Objetivo:** melhorar uso em notebooks estreitos, iframe e dispositivos móveis.

Escopo:

- Reorganizar o banner superior em larguras reduzidas.
- Agrupar idioma, tema e fonte em preferências.
- Avaliar drawer de filtros em telas pequenas.
- Usar cards compactos por padrão no mobile.
- Tratar conscientemente o scroll horizontal da tabela.
- Revisar o grid com escalas de fonte maiores.
- Testar viewports representativas dentro e fora do iframe.

Critérios de aceite:

- Não há sobreposição ou controle inacessível nas viewports definidas para teste.
- Escala de fonte de até 180% não impede operações principais.
- Cards, Kanban e lista possuem comportamento responsivo documentado.

### 12. Consolidar internacionalização e configuração

**Estado:** Pendente  
**Objetivo:** eliminar traduções parciais e valores específicos do ambiente dentro do frontend.

Escopo:

- Corrigir IDs ausentes nos indicadores traduzíveis.
- Adicionar chaves ausentes, como o estado sem próxima execução.
- Remover textos dinâmicos hardcoded.
- Corrigir título e descrição do estado vazio.
- Decidir quais idiomas serão realmente mantidos.
- Retirar IDs e nomes de canais do JavaScript.
- Tornar timezone, canais conhecidos e outros rótulos configuráveis.
- Avaliar fontes locais ou system fonts para funcionamento offline.

Critérios de aceite:

- Trocar o idioma atualiza toda a interface visível.
- Nenhum identificador pessoal de canal fica hardcoded no frontend.
- Configurações específicas do ambiente possuem fonte única e documentada.

### 13. Separar frontend, estilos e backend

**Estado:** Pendente  
**Objetivo:** reduzir o tamanho e o acoplamento do `server.py` sem introduzir uma cadeia de build desnecessária.

Escopo:

- Extrair HTML para um template ou arquivo estático.
- Extrair CSS e JavaScript para arquivos próprios.
- Preservar o funcionamento sem build, se possível.
- Separar funções de domínio, persistência, execução do Hermes e API HTTP.
- Criar testes unitários para operações sobre jobs e backups.

Critérios de aceite:

- Alterações de layout não exigem editar uma string Python extensa.
- Regras de negócio podem ser testadas sem iniciar o servidor HTTP.
- A instalação e inicialização do plugin continuam simples.

## Itens transversais

Estes cuidados devem acompanhar cada implementação aplicável:

- Escapar todo conteúdo vindo de `jobs.json` antes de inseri-lo em HTML.
- Preservar backups e substituição atômica de arquivos.
- Não esconder erros com `except Exception: pass`.
- Manter compatibilidade com o profile `default` e profiles adicionais.
- Verificar tema claro, tema escuro e escala de fonte.
- Verificar cards, Kanban e lista quando o item afetar renderização.
- Não registrar prompts, tokens ou dados sensíveis em logs desnecessários.

## Modelo para iniciar um item

Ao iniciar uma implementação, adicionar uma subseção no histórico usando este formato:

```markdown
### AAAA-MM-DD — Item N: nome

**Estado:** Concluído

Objetivo desta etapa:

- Descrição curta do recorte que será implementado.

Plano:

- Passo verificável.
- Passo verificável.

Decisões:

- Decisão e justificativa.
```

## Modelo para concluir um item

Atualizar a mesma entrada com:

```markdown
**Estado:** Concluído

Implementado:

- Mudança realizada.

Arquivos alterados:

- `arquivo`: motivo.

Verificação:

- Comando ou teste executado e resultado.

Limitações ou próximos passos:

- Limitação conhecida, ou `Nenhuma conhecida`.
```

## Histórico

### 2026-07-14 — Item 4: Garantir consistência das escritas e backups

**Estado:** Concluído

Objetivo desta etapa:

- Eliminar colisões entre backups, impedir movimentos parcialmente aplicados e tornar falhas em lote identificáveis por job.

Plano:

- Gerar backups com nome único e limitar sua retenção por profile.
- Preparar e validar todas as escritas antes de substituir arquivos reais.
- Restaurar o estado original de todos os profiles se uma substituição falhar durante um movimento.
- Validar também os arquivos finais depois de cada substituição atômica.
- Preservar edições em lote que falharem e informar separadamente os itens aplicados e não aplicados.
- Adicionar testes de regressão para backup, rollback, retenção e contrato visual do lote.

Decisões:

- O movimento entre profiles priorizará nunca perder um job: o destino será substituído antes da origem e qualquer falha acionará rollback dos dois arquivos.
- Backups antigos com nome em precisão de segundos continuarão aceitos para restauração.
- A retenção padrão será de 100 backups por profile, configurável por `CRONOBS_BACKUP_LIMIT`, com mínimo de 1 e máximo de 1000.

Implementado:

- Nomes de backup com microssegundos e sufixo aleatório, eliminando colisões mesmo com timestamp idêntico.
- Validação estrutural do documento de jobs no backup, no arquivo temporário e no arquivo final depois de `os.replace`.
- Escrita transacional para múltiplos profiles: todos os arquivos são preparados antes das substituições.
- Movimento com gravação do destino antes da origem e rollback em ordem reversa se qualquer troca ou validação falhar.
- Restauração byte a byte dos arquivos anteriores; destinos criados pela transação são removidos durante o rollback.
- Limpeza dos temporários da transação em sucesso ou falha.
- Retenção automática dos backups mais recentes por profile.
- Compatibilidade de restauração com o formato antigo e o novo formato de nome de backup.
- Salvamento em lote do Kanban com continuidade após erros individuais.
- Remoção apenas das edições aplicadas; edições que falham permanecem pendentes.
- Banner do lote com identificação de cada job aplicado e não aplicado.

Arquivos alterados:

- `server.py`: persistência validada, backups únicos, retenção, transação com rollback e relatório de lote.
- `test_server_persistence.py`: testes de unicidade, validação final, rollback, retenção, compatibilidade e contrato do lote.
- `IMPROVEMENTS.md`: progresso e histórico do Item 4.

Verificação:

- `python3 -m py_compile server.py test_server_persistence.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest -v test_server_persistence.py`: 7 testes aprovados.
- `python3 -m unittest -v test_server_security.py test_server_errors.py test_server_concurrency.py test_server_persistence.py`: 30 testes aprovados.
- O teste de colisão fixa o mesmo timestamp, incluindo microssegundos, nas duas gravações e confirma nomes diferentes.
- Os testes de rollback simulam falha após a gravação do destino, tanto para destino existente quanto ainda inexistente.
- O teste de lote confirma que somente sucessos são removidos da fila e que ambos os resultados são identificados.

Limitações ou próximos passos:

- A transação garante rollback seguro dentro do processo, mas não oferece atomicidade física entre dois arquivos em caso de encerramento abrupto do sistema entre substituições.
- O fluxo de lote continua sequencial e não desfaz itens já aplicados; seu contrato agora é de sucesso parcial explícito e repetição apenas dos itens que falharam.
- A revisão mais ampla da semântica de arraste, descarte e resumo prévio do Kanban permanece no Item 5.

### 2026-07-14 — Item 3: Evitar bloqueio do servidor

**Estado:** Concluído

Objetivo desta etapa:

- Manter dashboard e API responsivos durante comandos demorados e impedir que escritas concorrentes no mesmo profile se sobreponham.

Plano:

- Trocar o servidor sequencial por uma variante com threads daemon.
- Criar locks reentrantes por profile, com aquisição ordenada para operações entre profiles.
- Executar `cron run` em background e devolver um ID de operação imediatamente.
- Expor consulta de estado para operações em fila, execução, conclusão e falha.
- Refletir o estado da execução nos cards e em feedback persistente.
- Adicionar testes determinísticos para concorrência e ciclo de vida das operações.

Decisões:

- Comandos de sincronização `cron tick` continuarão associados à requisição que alterou o arquivo, mas não bloquearão as demais requisições porque o servidor será concorrente.
- A execução manual será a primeira operação movida para background por ser a mais longa e possuir estado claramente observável pelo usuário.

Implementado:

- Substituição do servidor sequencial por `ThreadingHTTPServer` com threads daemon.
- Locks reentrantes por profile, protegidos por um registro central.
- Aquisição ordenada de múltiplos locks para evitar deadlock em movimentos entre profiles.
- Proteção do ciclo completo de leitura, alteração e escrita em update, status, duplicação, movimento, exclusão e restauração.
- Execução manual de jobs em thread daemon, sem manter a requisição HTTP bloqueada.
- Registro em memória das operações com ID, tipo, profile, job, timestamps, resultado e erro.
- Estados `queued`, `running`, `completed` e `failed`.
- Endpoint `GET /api/operations/{id}` para acompanhar a execução.
- Resposta `202 Accepted` ao iniciar uma execução manual.
- Limite do histórico em memória para evitar crescimento ilimitado do registro.
- Polling do frontend para acompanhar a operação até um estado terminal.
- Badge de execução nos cards e bloqueio do botão `Rodar` enquanto o job está em fila ou executando.
- Feedback equivalente na visualização de lista.
- Erros finais ou de acompanhamento integrados ao banner persistente do Item 2.

Arquivos alterados:

- `server.py`: servidor concorrente, locks, operações assíncronas, endpoint de status e feedback visual.
- `test_server_concurrency.py`: testes de locks, concorrência entre profiles e ciclo de vida das operações.
- `test_server_security.py`: testes HTTP do contrato `202` e da consulta de operação usando o servidor concorrente.
- `IMPROVEMENTS.md`: progresso e histórico do Item 3.

Verificação:

- `python3 -m py_compile server.py cli.py __init__.py test_server_security.py test_server_errors.py test_server_concurrency.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest -v test_server_security.py test_server_errors.py test_server_concurrency.py`: 23 testes aprovados.
- Os testes confirmam serialização no mesmo profile e progresso concorrente entre profiles diferentes.
- Os testes confirmam sucesso, falha de comando, exceção e timestamps do ciclo de vida assíncrono.
- Os testes HTTP confirmam resposta `202` e consulta posterior do estado da operação.

Limitações ou próximos passos:

- O registro de operações é mantido somente em memória e reinicia junto com o processo.
- Um refresh completo da página ainda não redescobre automaticamente operações iniciadas antes do refresh.
- Consistência transacional e retenção dos backups continuam no escopo do Item 4.

### 2026-07-14 — Item 2: Tratar erros de leitura e comunicação

**Estado:** Concluído

Objetivo desta etapa:

- Tornar falhas de leitura, HTTP e recarga do scheduler visíveis sem esconder dados saudáveis nem apresentar falso sucesso.

Plano:

- Retornar erros estruturados por profile ao carregar os arquivos de jobs.
- Verificar status HTTP e payload em todas as leituras do frontend.
- Criar um banner persistente com detalhes e ação de tentar novamente.
- Diferenciar sucesso completo, sucesso parcial e falha nas operações administrativas.
- Cobrir os novos comportamentos com testes sem alterar jobs reais.

Decisões:

- Um profile inválido não impedirá a exibição dos profiles que foram carregados corretamente.
- Erros parciais de leitura permanecerão visíveis até um refresh bem-sucedido confirmar que foram resolvidos.

Implementado:

- Leitura estruturada de cada `jobs.json`, com validação da raiz, do campo `jobs` e de cada item da lista.
- Resposta de `/api/jobs` com `jobs`, `errors` e indicador `partial`.
- Preservação dos jobs válidos quando outro profile ou item contém JSON ou estrutura inválida.
- Função única no frontend para validar status HTTP, payload JSON e `ok=false`.
- Verificação das respostas de jobs, profiles, skills, backups e ações administrativas.
- Banner persistente com detalhes, ação de tentar novamente e opção de fechar.
- Separação dos alertas de conexão, arquivos inválidos, profiles e operações administrativas.
- Classificação de gravação seguida de falha no `cron tick` como sucesso parcial.
- Exibição persistente de falhas de execução e sincronização do scheduler.
- Limpeza seletiva de cada alerta somente quando a fonte correspondente volta a funcionar.
- Finalização correta do estado de carregamento quando a primeira atualização falha.

Arquivos alterados:

- `server.py`: relatório de leitura, respostas parciais, validação HTTP no frontend e interface persistente de erro.
- `test_server_errors.py`: testes para arquivos inválidos, preservação de dados saudáveis e sucesso parcial.
- `IMPROVEMENTS.md`: progresso e histórico do Item 2.

Verificação:

- `python3 -m py_compile server.py cli.py __init__.py test_server_security.py test_server_errors.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest -v test_server_security.py test_server_errors.py`: 15 testes aprovados.
- Os testes do Item 2 cobrem JSON inválido, raiz inválida, item inválido, resultado vazio válido e sucesso parcial do scheduler.

Limitações ou próximos passos:

- A execução de comandos ainda bloqueia o servidor atual; isso será tratado no Item 3.
- Erros antigos continuam disponíveis apenas enquanto a página estiver aberta; persistência histórica faz parte da futura visão operacional.
- Operações em lote ainda precisam de tratamento transacional, previsto nos Itens 4 e 5.

### 2026-07-14 — Item 1: Proteger a API local

**Estado:** Em andamento

Objetivo desta etapa:

- Restringir a API ao uso local esperado pelo dashboard e exigir uma credencial temporária nas ações administrativas.

Plano:

- Validar o header `Host` em todas as requisições.
- Validar o header `Origin` em requisições mutáveis.
- Gerar um token temporário por processo e injetá-lo no HTML servido.
- Enviar e validar o token em todas as requisições `POST`.
- Remover o CORS aberto e adicionar testes de regressão para as proteções.

Decisões:

- O iframe não depende de CORS para chamar a API, pois o documento carregado na porta do Cronobs executa requisições para sua própria origem.
- Requisições sem `Origin` continuarão permitidas quando apresentarem o token correto, preservando clientes locais não executados em navegador.

Implementado:

- Validação de `Host` para aceitar somente `127.0.0.1`, `localhost` e `::1`.
- Validação de `Origin` nas requisições `POST` e `OPTIONS`.
- Token administrativo aleatório gerado a cada inicialização do processo.
- Injeção do token no HTML sem persistência em disco.
- Envio automático do token pelo frontend no header `X-Cronobs-Token`.
- Comparação do token com `hmac.compare_digest`.
- Remoção completa dos headers permissivos de CORS.
- Headers `Cache-Control: no-store` e `X-Content-Type-Options: nosniff` nas respostas.
- Respostas explícitas para Host, Origin ou token rejeitados.

Arquivos alterados:

- `server.py`: proteções HTTP, token temporário e integração do frontend.
- `test_server_security.py`: testes unitários e de integração das barreiras de segurança.
- `IMPROVEMENTS.md`: atualização do progresso e deste histórico.

Verificação:

- `python3 -m py_compile server.py cli.py __init__.py test_server_security.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest -v test_server_security.py`: 9 testes aprovados.
- Os testes confirmam rejeição de Host externo, Origin externa, preflight externo e `POST` sem token.
- Os testes confirmam aceitação de um `POST` com mesma origem e token válido, sem executar nenhuma operação sobre jobs reais.

Limitações ou próximos passos:

- O token muda quando o processo reinicia; uma página antiga precisa ser recarregada antes de executar novas ações.
- A API administrativa passa a ser intencionalmente restrita a nomes de host loopback.
- Autenticação multiusuário e acesso remoto não fazem parte do escopo do Cronobs local.

### 2026-07-14 — Criação do plano de melhorias

**Estado:** Concluído

Registrado:

- Backlog inicial com 13 etapas ordenadas.
- Critérios de aceite para cada etapa.
- Regras para manter o documento como histórico permanente da evolução.
- Separação entre prioridades críticas, melhorias de produto, acessibilidade, responsividade e manutenção estrutural.

Arquivos alterados:

- `IMPROVEMENTS.md`: criação deste plano e histórico.

Verificação:

- Revisão manual da estrutura, ordem e critérios de aceite.

Limitações ou próximos passos:

- Nenhuma melhoria de código foi implementada nesta etapa.
- O próximo passo planejado é o Item 1, `Proteger a API local`.
