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
| 5 | Corrigir a semântica e o fluxo do Kanban | Alta | Concluído |
| 6 | Criar visão operacional de falhas | Alta | Concluído |
| 7 | Adicionar busca global e filtros úteis | Alta | Concluído |
| 8 | Melhorar o banner da próxima execução | Média | Concluído |
| 9 | Simplificar ações e formulários | Média | Concluído |
| 10 | Melhorar acessibilidade | Alta | Concluído |
| 11 | Revisar responsividade e densidade visual | Média | Concluído |
| 12 | Consolidar internacionalização e configuração | Média | Concluído |
| 13 | Separar frontend, estilos e backend | Baixa | Concluído |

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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

**Estado:** Concluído  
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

### 2026-07-24 — Item 13: Separar frontend, estilos e backend

**Estado:** Concluído

Objetivo desta etapa:

- Tirar o dashboard de dentro de uma string Python e separar o backend por responsabilidade, sem introduzir cadeia de build.

Plano:

- Extrair HTML, CSS e JavaScript para arquivos próprios servidos como estáticos.
- Separar configuração, domínio, persistência, execução e orquestração em módulos.
- Manter `server.py` como camada HTTP fina.
- Preservar a suíte existente como contrato de regressão.

Decisões:

- Nada de bundler ou transpilador: o HTML referencia CSS e JS por caminho e o servidor entrega os arquivos.
- Os estáticos são lidos do disco a cada requisição, de modo que editar layout não exige reiniciar o servidor.
- `settings` é a fonte única dos caminhos e limites, lidos em tempo de chamada; assim trocar `HERMES_HOME` em um teste afeta todos os módulos de uma vez.
- `storage` não executa o Hermes e `runner` não escreve arquivos; quem combina os dois é `operations`, o que elimina o ciclo de importação.

Implementado:

- `static/dashboard.html`, `static/dashboard.css` e `static/dashboard.js` com o frontend completo.
- Rota `/static/` com Content-Type por extensão e recusa de caminhos fora do diretório.
- `settings.py` com caminhos, limites, token, fuso e leitura da configuração do usuário.
- `domain.py` com as regras puras: saúde, schedule, edições, diffs e validação de documento.
- `storage.py` com locks por profile, leitura, escrita transacional, backups e retenção.
- `runner.py` com execução do Hermes, ciclo das operações assíncronas e cache de skills.
- `operations.py` com duplicar, mover, excluir, restaurar, atualizar e alternar status.
- `server.py` reduzido à camada HTTP, com reexports para o CLI e para consumidores existentes.
- Testes de contrato do frontend apontados para os arquivos estáticos.
- Testes de backend apontados para os módulos correspondentes.

Correções encontradas durante a implementação:

- O cache de skills tinha ficado em `operations` enquanto quem o usava era `runner`.
- `runner.py` usava `os` e `json` sem importar, o que só aparecia ao listar skills.
- O parâmetro `runner` de `start_background_operation` sombreava o módulo de mesmo nome.

Arquivos alterados:

- `server.py`: reduzido de 6109 para 313 linhas, apenas HTTP e reexports.
- `settings.py`, `domain.py`, `storage.py`, `runner.py`, `operations.py`: criados.
- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: criados.
- `test_server_*.py`: apontados para os novos módulos e para os estáticos.
- `IMPROVEMENTS.md`: progresso e histórico do Item 13.

Verificação:

- `python3 -m py_compile` em todos os módulos: concluído sem erros.
- `node --check static/dashboard.js`: concluído sem erros.
- Suíte completa com sete módulos: 65 testes aprovados.
- Comparação por AST entre o monólito e os módulos novos: nenhuma função ou constante perdida.
- Varredura de nomes livres por módulo: nenhum símbolo não resolvido.
- `GET /`, `/static/dashboard.css`, `/static/dashboard.js`, `/api/jobs`, `/api/profiles`, `/api/backups` e `/api/skills` responderam `200`.
- `GET /static/../server.py` e a variante percent-encoded responderam `404`.
- Ciclo administrativo completo contra um `HERMES_HOME` temporário: update, status, duplicate, move, delete e restore concluíram com `ok`.
- Verificação no navegador: 17 jobs, painel de atenção, busca, filtros, três visualizações e preferências funcionando com os arquivos externos.

Limitações ou próximos passos:

- O JavaScript continua em um arquivo único de cerca de 3000 linhas; dividi-lo em módulos ES exigiria decidir sobre suporte a navegadores antigos e não era necessário para os critérios deste item.
- Os estáticos são lidos a cada requisição, o que é adequado para um dashboard local mas não para servir muitos clientes.

### 2026-07-24 — Item 12: Consolidar internacionalização e configuração

**Estado:** Concluído

Objetivo desta etapa:

- Eliminar traduções parciais e retirar do frontend qualquer valor específico do ambiente.

Plano:

- Cobrir todas as chaves nos sete idiomas e traduzir os textos ainda fixos em português.
- Mover rótulos de canal e fuso para um arquivo de configuração do ambiente.
- Adicionar fallback de fontes do sistema.
- Criar testes que impeçam regressão de tradução e de identificadores.

Decisões:

- Os sete idiomas existentes serão mantidos, porque o custo de manutenção agora é verificado por teste automatizado em vez de revisão manual.
- Tempo relativo passa a usar `Intl.RelativeTimeFormat` em vez de prefixos traduzidos à mão, o que elimina uma classe inteira de tradução incorreta.
- A configuração fica em `~/.hermes/cronobs.json`, fora do diretório do plugin, porque carrega identificadores pessoais.
- Fuso vazio significa "usar o fuso do navegador", que é o correto para um dashboard local.

Implementado:

- Cobertura completa das chaves nos sete idiomas, verificada por teste.
- Tradução de mensagens que estavam fixas em português: erros de rede, falhas administrativas, lote parcial, conflitos do Kanban, backups e skills.
- Datas, horas e tempo relativo usando o locale do idioma selecionado.
- Fuso de exibição configurável por `CRONOBS_TIMEZONE` ou pelo arquivo de configuração.
- Rótulos de canal de entrega lidos da configuração, com validação e descarte de entradas inválidas.
- Remoção dos identificadores de Telegram e Discord do código, migrados para `~/.hermes/cronobs.json`.
- Destino sem rótulo configurado passa a exibir apenas o final do identificador.
- Intervalo de atualização configurável por `CRONOBS_REFRESH_SECONDS`.
- Pilhas de fontes com alternativas do sistema, para o dashboard continuar legível sem internet.
- Configuração entregue ao frontend por meta tag, escapada antes de entrar no atributo.

Arquivos alterados:

- `server.py`: configuração do frontend, leitura do arquivo do usuário e escape de atributo.
- `static/dashboard.js`, `static/dashboard.html`, `static/dashboard.css`: traduções, locale, fuso e fontes.
- `test_server_i18n.py`: contratos automatizados do Item 12.
- `IMPROVEMENTS.md`: progresso e histórico do Item 12.

Verificação:

- `python3 -m unittest test_server_i18n`: 13 testes aprovados.
- Os testes confirmam que nenhum idioma tem chave faltando ou sobrando em relação ao português.
- Os testes confirmam que toda chave usada por `t()` existe.
- Os testes confirmam ausência de identificadores de canal e de fuso fixo no código.
- Verificação no navegador: ao trocar para russo, nenhum texto visível permaneceu em português.
- Verificação no navegador: os doze rótulos de canal vieram da configuração e um destino desconhecido caiu no formato abreviado.

Limitações ou próximos passos:

- As fontes continuam sendo buscadas no Google Fonts quando há rede; sem rede, o dashboard usa as alternativas do sistema. Empacotar as fontes localmente exigiria distribuir os arquivos junto do plugin.
- O arquivo de configuração não tem interface no dashboard; é editado à mão.

### 2026-07-24 — Item 11: Revisar responsividade e densidade visual

**Estado:** Concluído

Objetivo desta etapa:

- Tornar o dashboard utilizável em notebooks estreitos, iframe e telas pequenas, inclusive com fonte ampliada.

Plano:

- Reorganizar a barra de controles em faixas com função definida.
- Recolher os filtros em uma gaveta abaixo de uma largura limite.
- Agrupar idioma, tema e fonte em um menu de preferências.
- Adotar cards compactos por padrão no mobile.
- Conter o scroll horizontal da tabela no próprio contêiner.

Decisões:

- Os indicadores passam a usar contagem fixa de colunas por faixa de largura; `auto-fit` media o conteúdo e produzia linhas desiguais quando um rótulo era mais largo que os outros.
- A densidade compacta no mobile é apenas o padrão inicial: a escolha explícita do usuário continua tendo precedência.

Implementado:

- Controles divididos em três faixas: busca e visualização, filtros, opções da visualização atual.
- Cada filtro agrupado com o próprio rótulo, para não se separar ao quebrar a linha.
- Gaveta de filtros abaixo de 900px, com contador de filtros ativos.
- Menu de preferências reunindo idioma, tema e escala de fonte.
- Banner superior com quebra controlada e bloco do próximo job ocupando a linha inteira em telas pequenas.
- Indicadores em seis, três ou duas colunas conforme a largura.
- Densidade compacta como padrão inicial abaixo de 768px.
- Tabela da visão em lista com rolagem horizontal no próprio contêiner.
- Rótulos de opção que somem junto com o controle quando não se aplicam à visualização.

Arquivos alterados:

- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: estrutura, faixas, gaveta e preferências.
- `IMPROVEMENTS.md`: progresso e histórico do Item 11.

Verificação:

- Verificação programática de sobreposição entre os elementos do banner e dos controles, em 1280px, 859px e 375px, com escalas de fonte de 100%, 140% e 180%: nenhuma sobreposição.
- Verificação de que o documento não rola horizontalmente nas mesmas combinações.
- Verificação de que a tabela rola dentro do contêiner enquanto o corpo da página permanece sem rolagem horizontal.
- Verificação da gaveta de filtros: oculta por padrão abaixo de 900px, abre e fecha pelo botão.

Limitações ou próximos passos:

- O Kanban continua com rolagem horizontal por natureza da visualização; em telas muito estreitas ele é utilizável, mas a visão em cards é mais confortável.

### 2026-07-24 — Item 10: Melhorar acessibilidade

**Estado:** Concluído

Objetivo desta etapa:

- Permitir operar o dashboard por teclado e leitor de tela, com contraste suficiente nos dois temas.

Plano:

- Dar semântica de diálogo aos modais e gerenciar foco de forma centralizada.
- Anunciar feedbacks assíncronos.
- Tornar tooltips e menus acessíveis por teclado.
- Revisar contraste, tamanhos mínimos e dependência de cor.

Decisões:

- Os modais passam a ser controlados por uma pilha única, e não por classes manipuladas em cada função; isso é o que torna foco, `Escape` e backdrop consistentes entre diálogos empilhados.
- Status deixa de depender apenas de cor: cada estado ganha um marcador textual antes do rótulo.
- Nenhum texto abaixo de 10px permanece na interface.

Implementado:

- `role="dialog"`, `aria-modal` e título associado nos quatro diálogos.
- Pilha de modais com foco inicial, focus trap nos dois sentidos, retorno do foco a quem abriu e fechamento por `Escape`.
- `aria-live` no toast, no banner de erro, no painel de atenção, na contagem de jobs e no contador do banner.
- Ícone de prompt convertido em botão, acessível por teclado, toque e leitor de tela, com posicionamento próprio quando não há coordenada de mouse.
- Nome acessível em todos os botões de ícone, verificado por varredura.
- `aria-expanded` e `aria-haspopup` nos menus de idioma, preferências e ações do job.
- Foco visível global e respeito a `prefers-reduced-motion`.
- Marcadores de forma nos badges de status e nos chips de saúde.
- Alvos de clique com altura mínima de 28px e tamanho mínimo de texto de 10px.
- Ajuste de `--text-secondary`, `--text-disabled` e `--warning`, e nova cor `--danger-text` para texto vermelho sobre fundo escuro.
- Cores de profile por tema, já que o tom legível no escuro falha no claro.

Arquivos alterados:

- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: semântica, foco, anúncios, contraste e tamanhos.
- `IMPROVEMENTS.md`: progresso e histórico do Item 10.

Verificação:

- Varredura automatizada de contraste sobre todos os elementos com texto visível, compondo transparências sobre a pilha de fundos, nos dois temas: nenhuma falha em relação ao mínimo WCAG AA de 4.5:1, ou 3:1 para texto grande.
- Verificação do focus trap nos dois sentidos e da recuperação do foco quando ele escapa do diálogo.
- Verificação do retorno de foco ao elemento que abriu o modal.
- Verificação de que nenhum botão visível fica sem nome acessível.
- Verificação dos marcadores de forma nos badges de status e chips de saúde.

Limitações ou próximos passos:

- A verificação foi automatizada, não substituindo um teste com leitor de tela real.
- O arraste do Kanban continua sem alternativa por teclado; mover um job por teclado é possível pela ação `Mover`, mas não pela mesma interação do mouse.

### 2026-07-24 — Item 9: Simplificar ações e formulários

**Estado:** Concluído

Objetivo desta etapa:

- Reduzir o ruído das ações e remover os diálogos nativos do navegador dos fluxos administrativos.

Plano:

- Separar ações principais das estruturais.
- Substituir `window.prompt()` por um modal com campos e validação.
- Bloquear ações em andamento e mostrar o que está acontecendo.

Decisões:

- O modal de confirmação passa a aceitar campos declarados pelo chamador, com validação que reporta o erro junto do campo responsável; isso substitui os quatro usos de `prompt()` sem criar um modal para cada operação.
- `helpText` continua sendo tratado como texto; markup só entra por `helpHtml`, usado apenas pela revisão do Kanban, que escapa cada campo antes de montar a lista.

Implementado:

- Editar, Pausar/Ativar e Rodar como ações visíveis; Duplicar, Mover e Excluir em um menu secundário com semântica de menu.
- Modal de confirmação com campos de texto e seleção, ajuda por campo e validação junto ao campo.
- Substituição dos quatro `window.prompt()` por fluxos com validação.
- Seleção de profile de destino por lista, em vez de digitação livre.
- Confirmação de rollback por digitação da palavra inteira, agora validada no próprio modal.
- Botões desabilitados durante o envio, com rótulo indicando a ação em andamento.
- Bloqueio de duplo disparo na confirmação.

Arquivos alterados:

- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: modal com campos, menu de ações e estados de envio.
- `IMPROVEMENTS.md`: progresso e histórico do Item 9.

Verificação:

- Nenhuma ocorrência de `window.prompt()` permanece no frontend.
- Verificação no navegador do fluxo `Mover`: modal com lista de profiles, foco dentro do diálogo e erro exibido junto do campo, sem fechar o modal.
- Verificação do menu de ações: oculto por padrão, `aria-expanded` correto, foco no primeiro item e fechamento por `Escape` e por clique fora.

Limitações ou próximos passos:

- O editor de schedule continua sendo um campo de texto com validação no servidor; um construtor visual de expressões cron não fazia parte dos critérios deste item.

### 2026-07-24 — Item 8: Melhorar o banner da próxima execução

**Estado:** Concluído

Objetivo desta etapa:

- Tornar o banner confiável em todos os estados do scheduler, sem dados residuais.

Plano:

- Derivar o banner de uma função única de estado.
- Distinguir agendado, atrasado, executando e sem agendamento.
- Exibir horário exato e fuso, e permitir abrir o job.

Decisões:

- O tick de um segundo e a atualização de dados passam a chamar a mesma função de renderização; antes eram dois caminhos que podiam mostrar informações de origens diferentes.
- Sem job agendado, todos os campos são limpos: manter o último job seria mostrar dado obsoleto como se fosse atual.

Implementado:

- Estado único do banner com quatro casos: `scheduled`, `overdue`, `running` e `none`.
- Rótulo, contagem e barra coerentes com o estado, sinalizados também por cor e por texto.
- Limpeza completa dos campos quando não há job ativo agendado.
- Horário exato com data, hora, segundos e fuso, e o fuso exibido separadamente.
- Nome do job como botão que abre o editor.
- Rótulo de atualização e intervalo derivados da configuração.

Arquivos alterados:

- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: estado, renderização e semântica do banner.
- `server.py`: configuração de fuso e intervalo entregue ao frontend.
- `IMPROVEMENTS.md`: progresso e histórico do Item 8.

Verificação:

- Verificação no navegador dos quatro estados, incluindo os que não existem nos dados reais, simulados a partir do estado carregado.
- Verificação de que o estado sem agendamento limpa nome, schedule, entrega, horário exato, fuso e tag de profile.
- Verificação de que o banner volta ao estado correto quando os dados originais são restaurados.

Limitações ou próximos passos:

- A timeline das próximas 24 horas foi avaliada e não implementada: com o painel de atenção e a busca, ela acrescentaria densidade sem responder uma pergunta que o dashboard ainda não responda.

### 2026-07-24 — Item 7: Adicionar busca global e filtros úteis

**Estado:** Concluído

Objetivo desta etapa:

- Localizar jobs rapidamente e preservar a combinação de filtros entre sessões.

Plano:

- Buscar em todos os campos relevantes do job.
- Combinar busca com os filtros existentes e refletir a contagem.
- Persistir filtros e busca, com ação de limpar.

Decisões:

- A busca ignora acentuação e caixa, e exige todos os termos em qualquer ordem; isso evita que uma consulta com dois termos dependa da ordem em que os campos foram concatenados.
- O texto de busca é indexado uma vez por job em propriedade não enumerável, para não afetar as cópias serializadas do estado.

Implementado:

- Busca por nome, ID, profile, prompt, script, skill, entrega, plataforma, canal, modelo, provider, workdir, origem, schedule, toolsets e contexto encadeado.
- Normalização sem acento e sem caixa, com todos os termos exigidos.
- Atalho `/` para focar a busca, sem sequestrar a tecla quando o foco está em um campo de texto.
- `Escape` limpa a busca quando o foco está nela.
- Filtro combinado com status, saúde e profile, com contagem de recorte sobre o total.
- Persistência de busca, status, saúde e profiles selecionados, restaurada na abertura.
- Ação de limpar filtros, visível apenas quando algo está fora do padrão.

Arquivos alterados:

- `static/dashboard.html`, `static/dashboard.css`, `static/dashboard.js`: campo de busca, filtros persistidos e contagem.
- `IMPROVEMENTS.md`: progresso e histórico do Item 7.

Verificação:

- Verificação no navegador da busca por nome, por termo presente apenas no prompt, sem acentuação e com dois termos.
- Verificação da contagem correta nas três visualizações.
- Verificação da combinação entre busca e filtro de saúde.
- Verificação do atalho `/`: foca a busca quando o foco está fora de um campo, não intercepta quando o foco está em um campo e não intercepta com `Ctrl`.
- Verificação da persistência e da restauração dos filtros, e do retorno ao padrão pela ação de limpar.

Limitações ou próximos passos:

- Não há filtros salvos com nome; o que persiste é o último estado usado.

### 2026-07-24 — Item 6: Criar visão operacional de falhas

**Estado:** Concluído

Objetivo desta etapa:

- Permitir que o usuário identifique em segundos quais cron jobs exigem intervenção, com a mensagem, a origem e a data de cada falha acessíveis a partir do dashboard.

Plano:

- Classificar a saúde de cada job no backend, com fonte única e testável.
- Expor a classificação por job e um agregado no contrato de `/api/jobs`.
- Criar uma área `Requer atenção` acima das visualizações.
- Adicionar um indicador de saúde ao lado dos indicadores de inventário.
- Adicionar filtros de erro, atraso, ausência de próxima execução e nunca executado.
- Exibir `last_error` e `last_delivery_error` escapados, com data e origem.
- Traduzir toda a superfície nova nos sete idiomas já suportados.

Decisões:

- A classificação vive no backend porque as três visualizações e os indicadores precisam concordar entre si; o frontend apenas consome `_health`.
- `never_ran` é informativo e não entra em `needs_attention`: um job recém-criado ainda não rodou e isso não é uma falha.
- Um job pausado não é considerado atrasado nem sem próxima execução, mas continua reportando o erro da última execução, porque o erro permanece pendente de correção.
- Atraso usa uma tolerância configurável de 300 segundos, já que o `cron tick` não roda no instante exato do agendamento.
- Mensagens de erro são truncadas em 2000 caracteres no servidor, com o tamanho original preservado, para que um traceback longo não domine a resposta da API.

Implementado:

- `job_health()` classificando cada job em `error`, `warning` ou `ok`, com as flags `run_error`, `delivery_error`, `overdue`, `no_next_run` e `never_ran`.
- `health_summary()` agregando severidades e flags para os indicadores.
- Campo `_health` em cada job de `/api/jobs` e em `job_public_copy`, mantendo as ações administrativas coerentes com a listagem.
- Campo `health` no relatório de `/api/jobs`, preservado mesmo quando um profile está inválido.
- `parse_iso_datetime()` tolerante a sufixo `Z`, a offsets e a timestamps sem fuso, sem levantar exceção em valor inválido.
- Tolerância de atraso configurável por `CRONOBS_OVERDUE_GRACE`, entre 0 e 86400 segundos.
- Área `Requer atenção` acima das visualizações, com contagem, colapso persistido e ordenação por severidade.
- Cada item do painel com nome, profile, chips de estado, data da última execução, atalho para o job e a mensagem de erro recolhida em `details`.
- Resumo do erro exibindo a primeira linha da mensagem, com o texto completo a um clique.
- Indicador `Requer atenção` na linha de estatísticas, clicável, com detalhamento de falhas e atrasos.
- Grupo de filtros `Saúde` com `Todos`, `Requer atenção`, `Com erro`, `Atrasados` e `Nunca rodou`, combinável com os filtros de status e profile.
- Chips de saúde nos cards, no Kanban e em uma nova coluna `Saúde` na lista, ordenável da maior para a menor severidade.
- Borda lateral por severidade nos cards e mensagem de erro dentro do card.
- Chip de atraso exibindo a duração real em vez do rótulo genérico.
- Estado vazio diferenciando ausência de jobs de ausência de resultados para o filtro atual.
- Traduções das dezoito chaves novas em português, inglês, espanhol, francês, chinês, japonês e russo.

Correções encontradas durante a implementação:

- Os rótulos `Profile` e `Visual` eram resolvidos por heurística de texto e o rótulo de profile era sobrescrito por `Visual` a cada troca de idioma; ambos passaram a ter id próprio.
- Os rótulos das estatísticas `ativos`, `pausados`, `execuções` e `profiles` não possuíam os ids que `updateUITexts()` já procurava, então nunca eram traduzidos.
- Os botões `Editar`, `Pausar`, `Ativar` e `Rodar` da visualização em lista estavam fixos em português.
- O estado vazio não possuía título, e `updateUITexts()` sobrescrevia a descrição com o texto do título.
- `fetchJobs()` reexibia o grid depois de `render()`, o que mostrava um grid vazio junto do estado vazio quando um filtro não retornava resultados.

Arquivos alterados:

- `server.py`: classificação de saúde, agregado, contrato da API, painel, indicadores, filtros, chips, coluna da lista, traduções e correções de i18n.
- `test_server_health.py`: contratos automatizados do Item 6.
- `test_server_errors.py`: atualização do teste de relatório vazio para o contrato com `health`.
- `IMPROVEMENTS.md`: progresso e histórico do Item 6.

Verificação:

- `python3 -m py_compile server.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest test_server_health`: 16 testes aprovados.
- Suíte completa com seis módulos: 52 testes aprovados.
- Verificação no navegador local com os dados reais: 17 jobs, 5 classificados como falha de execução, painel e indicador coerentes com o agregado da API.
- Verificação no navegador dos estados ausentes nos dados reais, com jobs sintéticos para atraso, ausência de próxima execução e falha de entrega.
- Verificação da troca de idioma: filtros, rótulos, indicador, painel e chips traduzidos, incluindo os rótulos `Profile` e `Visual` corrigidos.
- Verificação de escape: nome de job e mensagem de erro com HTML malicioso renderizaram como texto, sem nós injetados.
- Verificação de teclado e semântica: indicador como `button`, painel com `aria-labelledby`, alternância com `aria-expanded` e mensagens de erro em `summary` focável.
- Verificação nos temas claro e escuro.

Limitações ou próximos passos:

- A saúde é derivada do estado atual do `jobs.json`; não há histórico de execuções, então taxa de sucesso, duração, tokens e custo continuam fora do escopo até existir uma fonte desses dados.
- O atraso depende de `next_run_at` estar atualizado pelo scheduler; um scheduler parado aparece como um conjunto de jobs atrasados, o que é o comportamento desejado, mas não distingue a causa raiz.
- A busca global e os filtros salvos permanecem no Item 7.
- A revisão completa de acessibilidade e de responsividade permanece nos Itens 10 e 11.

### 2026-07-14 — Item 5: Corrigir a semântica e o fluxo do Kanban

**Estado:** Concluído

Objetivo desta etapa:

- Tornar o arraste previsível, revisável e reversível antes da gravação, sem transformar agrupamentos temporais em alterações de schedule.

Plano:

- Transformar `Próxima janela` em uma visão somente leitura com o horário exato de `next_run_at`.
- Manter arraste somente em `Profile`, `Status`, `Entrega` e `Agente`.
- Tornar toda alteração por arraste pendente, inclusive movimentos entre profiles.
- Persistir alterações pendentes no navegador e reaplicá-las somente quando o estado-base continuar válido.
- Detectar conflitos entre o estado salvo no servidor e a base usada pela edição pendente.
- Adicionar revisão detalhada, descarte e confirmação antes do salvamento.
- Preservar falhas individuais no lote e retirar somente itens aplicados.

Decisões:

- A visão temporal não usará faixas aproximadas: cada coluna representará a data e hora exatas, com segundos e fuso horário.
- Um mesmo job terá no máximo uma dimensão pendente por vez; isso evita sequências ambíguas entre update, status e movimento.
- Edições conflitantes permanecerão visíveis, mas não poderão ser salvas até serem descartadas e refeitas sobre o estado atual.

Implementado:

- Substituição das faixas `< 1h`, `1–4h`, `Hoje`, `Esta semana` e `Depois` pelo valor real de `next_run_at`.
- Cabeçalhos temporais com data, hora, segundos e fuso, como `14/07/2026 · 16:30:00 BRT`.
- Cards e colunas da visão `Próxima janela` sem `draggable` e sem handlers de drop.
- Remoção completa do mapeamento que transformava uma coluna temporal em um novo schedule.
- Arraste editável restrito a `Profile`, `Status`, `Entrega` e `Agente`.
- Movimento entre profiles incluído na mesma fila pendente das demais dimensões.
- Preview local da alteração sem chamada administrativa durante o drop.
- Persistência das alterações pendentes em `localStorage`, com restauração após recarregar a página.
- Snapshot separado do estado recebido do servidor para evitar que o preview esconda a origem real dos dados.
- Comparação entre valor-base e valor atual depois de cada atualização da API.
- Banner persistente e badge no card quando uma edição entra em conflito.
- Bloqueio do salvamento de conflitos até descarte e recriação da edição.
- Barra pendente com ações `Revisar`, `Descartar` e `Salvar edição`.
- Modal de revisão com job, dimensão, valor anterior, valor novo e conflito, quando existir.
- Descarte integral com restauração imediata do último snapshot do servidor.
- Salvamento parcial mantendo somente falhas na fila.
- Ações administrativas de um card movido em preview continuam usando o profile real até o movimento ser salvo.
- Traduções dos novos botões nos sete idiomas já suportados pelo dashboard.

Arquivos alterados:

- `server.py`: semântica temporal, fila pendente, persistência, conflitos, revisão, descarte e feedback visual.
- `test_server_kanban.py`: contratos automatizados do Item 5.
- `test_server_persistence.py`: atualização do teste de sucesso parcial para o novo executor do lote.
- `IMPROVEMENTS.md`: progresso e histórico do Item 5.

Verificação:

- `python3 -m py_compile server.py cli.py __init__.py test_server_security.py test_server_errors.py test_server_concurrency.py test_server_persistence.py test_server_kanban.py`: concluído sem erros.
- Extração do JavaScript embutido seguida de `node --check`: concluída sem erros.
- `python3 -m unittest -v test_server_kanban.py test_server_persistence.py`: 13 testes aprovados.
- Suíte completa com cinco módulos: 36 testes aprovados.
- Verificação no navegador local confirmou quatro colunas temporais com segundos e `BRT`.
- A verificação no navegador confirmou `draggable=false`, classe somente leitura e ausência de handler de drop em todos os cards e colunas temporais.

Limitações ou próximos passos:

- A fila aceita uma dimensão pendente por job; para mudar outra dimensão do mesmo job, é necessário salvar ou descartar a primeira.
- O estado pendente é local ao navegador e não é compartilhado entre dispositivos ou sessões de navegador diferentes.
- O salvamento em lote continua sequencial e com sucesso parcial explícito, conforme definido no Item 4.
- Indicadores de saúde e falhas operacionais permanecem no Item 6.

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
