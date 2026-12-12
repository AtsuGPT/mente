# CHANGELOG do CPF

Toda mudança no framework (núcleo, hooks, scripts, skills, orçamentos) com o motivo. Mais recente em cima.

## 2026-12-12 — T-007, etapa 4: comparativo medido e roteador corrigido
- Comparativo real (3 tarefas de leitura/revisão, tokens do harness): só Opus 61–67 mil por tarefa; roteado 15–25 mil (Sonnet/Haiku), mesma qualidade. O classificador local (Ollama) escolheu sempre o mesmo agente que as regras e só acrescentou 0,7–20 s.
- Correção: pedidos de leitura com "localizar", "resumir", "explicar", "mostrar", "leia" iam para o cpf-implementador (pode editar); agora vão para o cpf-pesquisador. Motivo: menos permissão e modelo mais barato para tarefa só de leitura.

## 2026-12-10 — Classificador local (Ollama) passa a responder
- `config.json → routing.localClassifier`: modelo `qwen3` → `qwen3:8b` e espera 8 s → 20 s. `qwen3` vira `qwen3:latest` no Ollama, que não estava instalado no PC (404); a primeira chamada com o modelo frio leva ~10 s.
- `classifyLocal` envia `think: false`: o qwen3 raciocinava antes de responder (376 tokens, 39 s, sempre estourando o tempo). Sem isso: 2 tokens, 0,6 s, mesma resposta. Modelos sem raciocínio (gemma3) aceitam o parâmetro.
- Motivo: no PC, `cpf route --local` sempre caía nas regras.

## 2026-12-10 — T-007, módulo 7: documentação do roteamento
- README do CPF: seção "Roteamento de modelos e economia de tokens" (o que dá e o que não dá, tabela dos agentes, custo fixo da delegação, Ollama só como classificador, configuração e como desligar), comandos `route`/`usage`/`check`, hooks e mapa atualizados.
- Núcleo do projeto e núcleo global: 1 linha cada em §5 apontando `route`, `usage`, agentes `cpf-*` e `check`. `rules/coding.md`: atalho `cpf check`.
- A dica de delegação do hook passa a pedir que o Claude **ofereça** a delegação ao usuário, porque o núcleo §5 exige o pedido dele para subagente.

## 2026-12-10 — T-007, módulo 6: `cpf check` (checagens sem IA, com cache)
- `cpf check [nome...]` roda as checagens de `config.json → checks` (`run`, `paths`, `cwd`; sem config, usa `typecheck/test/lint` do `package.json`). A chave é o conteúdo dos caminhos da checagem (árvore no HEAD + diff + arquivos novos): sem mudança, devolve "passou" sem rodar; mudança fora dos caminhos não invalida. Na conversa entram só as últimas linhas (3 se passou, até 40 se falhou); o log inteiro fica em `.state/checks/`.
- Só "passou" é reaproveitado: uma falha pode ser do ambiente (ex.: container sem `node_modules`), que a chave não enxerga, então falha sempre roda de novo.
- Motivo: plano da T-007 — checagem repetida sem mudança gasta tempo e tokens de saída. Medido: `check cpf` 4,1 s → 0,09 s na segunda vez. Testes: 21.

## 2026-12-10 — T-007, módulo 5: `cpf usage` (consumo por modelo e agente) e correção da contagem do `audit`
- `cpf usage`: tabela por quem gastou (conversa principal e cada subagente, lido de `<sessão>/subagents/`) e por modelo — chamadas, entrada, cache lido/gravado, saída, duração e custo **estimado** (tabela de preços da config, gravação de cache de 1 h a 2× a entrada); total, "se tudo fosse Opus" e economia estimada. `--history` agrega por dia; `--save` guarda a sessão em `usage/history.json` (Git). O hook `Stop` grava o resumo local em `.state/usage/` a cada turno.
- Orçamento: com `routing.dailyBudgetUSD`, o hook `user-prompt` avisa 1 vez por sessão quando o gasto estimado do dia passa do limite.
- Correção: uma resposta da API ocupa várias linhas na transcrição (uma por bloco) com o mesmo `usage`; o `audit` somava todas e inflava os números (nesta sessão, 60 linhas para 30 respostas). Agora conta por `message.id`.
- Desvio do plano: sem hook `SubagentStop`; o `Stop` lê as transcrições dos subagentes e cobre o mesmo dado com um hook a menos. O formato do `.meta.json` dos subagentes não é documentado: o nome do agente é lido de campos prováveis e, sem eles, aparece "subagente".
- Motivo: plano da T-007. `cpf-wrapup` passa a rodar `usage` e `usage --save`. Testes: 20.

## 2026-12-10 — T-007, módulo 4: agentes `cpf-*` com modelo e ferramentas fixos
- `.claude/agents/`: `cpf-pesquisador` (haiku, só leitura), `cpf-documentador` (haiku, edita só documentação), `cpf-implementador` (sonnet, executa especificação e roda as checagens), `cpf-revisor` (sonnet, sem Edit/Write), `cpf-arquiteto` (opus, só leitura). Cada um devolve um resumo curto com `caminho:linha`, para o resultado pesar pouco na conversa principal.
- `install-global` copia os agentes para `~/.claude/agents/` (só os `cpf-*`; os pessoais ficam); `doctor` confere frontmatter e avisa se o modelo do agente divergir de `routing.byRole`.
- Motivo: o roteamento real acontece na delegação (o modelo da conversa não muda por hook). Testes: 19.

## 2026-12-10 — T-007, módulo 3: dica de roteamento no hook `user-prompt`
- O hook passa o pedido pelo classificador e fala só em dois casos, no máximo 1 vez por sessão cada: pedido de leitura/documentação numa sessão Opus → delegar ao `cpf-pesquisador`/`cpf-documentador` **se a leitura for grande**; pedido de nível alta numa sessão Sonnet/Haiku → `/model opus` antes de começar. Calado no resto, com `routing.enabled=false` e em comandos de barra.
- Motivo: plano da T-007. A dica custa ~60 tokens e aparece raramente; delegar tarefa curta sairia mais caro (partida a frio de 55–160 mil tokens de cache), por isso a ressalva. Testes: 18.

## 2026-12-10 — T-007, módulo 1/2: `routing` na config e `cpf route`
- `config.json → routing`: liga/desliga, modelo por nível (baixa/média/alta) e por papel de agente, nível mínimo para Opus, orçamento diário, tabela de preços com data e fonte, classificador local (Ollama). O motor tem o mesmo padrão embutido para o modo global; a config do projeto sobrescreve só as chaves que citar.
- `cpf route "<pedido>"`: classifica por regras (sem IA, custo zero) e mostra os sinais usados, o modelo indicado para a conversa e o agente `cpf-*` para delegar. `--local` consulta o Ollama e, sem ele, avisa e usa as regras; `--model` força; `--json` para os hooks.
- Motivo: plano aprovado da T-007 (`reports/roteamento-auditoria-plano.md`). É recomendação: o modelo da conversa só muda com `/model`. Testes: 2 cenários novos (17 no total), incluindo Ollama falso e porta fechada.

## 2026-12-05 — `doctor` aceita CRLF
- O `doctor` lia o frontmatter das skills só com LF; no checkout do Windows (`core.autocrlf`) elas vêm com CRLF e todas davam "sem frontmatter". Agora o texto é normalizado antes.
- Motivo: o `doctor` precisa passar antes do commit também no PC.

## 2026-12-04 — v1.4: atualização automática no PC
- `install-global` grava origem e versão; `self-update` baixa e reinstala se mudou; o SessionStart global dispara a checagem em segundo plano no máximo 1 vez a cada 24 h e avisa uma vez quando atualiza. `CPF_AUTO_UPDATE=0` desliga.
- Motivo: o usuário pediu que o CPF do PC se atualize sozinho, como o da nuvem. Testes: 15 cenários + atualização real contra o GitHub.
- Limite de contexto conhecido por modelo (`KNOWN_MODELS`: 400 mil para Opus/Haiku 5.5, valor do `/autocompact` do usuário) e calibração medida na compactação automática. Motivo: o padrão de 200 mil dava alarme falso; agora o percentual é real.

## 2026-12-04 — v1.3: cobertura de todas as sessões
- `cpf/global/CPF-chat.md`: versão do protocolo para as instruções da conta do claude.ai (conversas sem repositório, web/desktop/celular).
- README: tabela de cobertura por tipo de sessão. Motivo: o usuário exigiu CPF em todas as sessões, não só nas ligadas a um repositório.

## 2026-12-04 — v1.2: CPF global
- Motor com dois modos: projeto (dados ao lado do script) e global (`~/.claude/cpf-engine`, dados no projeto da sessão). No projeto com CPF próprio, o hook global cede a vez.
- Novos comandos: `init` (dados do CPF em qualquer projeto) e `install-global` (mescla em `~/.claude` sem apagar). Doctor do modo global.
- Núcleo genérico em `cpf/global/CLAUDE.md`; skills planning/debugging/research/checkpoint/wrapup sem referências ao Mente.
- Motivo: o usuário pediu que toda sessão nova, em qualquer projeto, siga o CPF. Testes: 14 cenários.

## 2026-12-04 — v1.1: limitações ajustadas
- Janela de contexto calibrada por medição: compactação automática (PreCompact `auto`) e statusline gravam o limite real por modelo em `calibration.json`. Tokens acima do presumido sem compactar não geram mais percentual falso. Motivo: a sessão de implantação passou de 190 mil tokens sem compactar, então o presumido de 200 mil disparava alarme falso.
- Retrato pré-compactação com próximas ações, arquivos editados e trecho da última resposta, reinjetado no SessionStart (`compact`).
- SessionStart sempre anuncia o protocolo do CPF. Motivo: o usuário exigiu que toda sessão siga o CPF.
- Investigado: a transcrição da nuvem não tem eventos de limite de uso; limites 5h/7d continuam só na statusline.
- Testes: 13 cenários.

## 2026-12-04 — v1: implantação
- Núcleo `.claude/CLAUDE.md` (triagem por classe, anti-retrabalho, memória sob demanda, checkpoints, níveis de contexto, validação).
- Memória modular em `cpf/memory/` com orçamentos de linhas; padrões de código em `.claude/rules/coding.md` com `paths` (sob demanda).
- `cpf.mjs`: tarefas, checkpoints, medição de contexto (statusline oficial ou transcrição), auditoria de desperdício, doctor, hooks e statusline.
- Hooks: SessionStart (briefing), UserPromptSubmit (alerta ≥50%), PreCompact (retrato + instrução ao resumo), Stop (exige checkpoint ≥70%).
- 7 skills: planning, implement, debugging, research, docs, checkpoint, wrapup. Revisão fica nas nativas `/code-review` e `/security-review`.
- Motivo: pedido do usuário de transformar o trabalho em sistema com continuidade, menos desperdício e métricas reais.
