# T-007 — Roteamento de modelos e economia de tokens: auditoria e plano

Data: 2026-12-10. Estado: aguardando aprovação do usuário para a etapa 3.

## Etapa 1 — Auditoria

### O que o CPF já tem (reaproveitar, não recriar)
| Pedido | Já existe | Onde |
| --- | --- | --- |
| Classificar complexidade | triagem Rápida/Normal/Complexa/Crítica, mas só como regra de texto | `CLAUDE.md` §1 |
| Leitura seletiva, não repetir análise | regras anti-retrabalho + memória (DECISIONS/KNOWLEDGE) | `CLAUDE.md` §2–3 |
| Instruções globais × por módulo | núcleo curto + `rules/*.md` com `paths:` + skills sob demanda | `.claude/` |
| Resumo entre etapas / compactação | checkpoints, retrato pré-compactação reinjetado | `cpf.mjs` (pre-compact, session-start) |
| Medir contexto | tokens reais da transcrição, limite calibrado | `measureContext`, hook user-prompt |
| Consumo da sessão | `audit`: entrada/cache/saída da sessão principal, releituras, comandos repetidos | `sessionUsage`, `cmdAudit` |
| Ferramentas determinísticas | checagens listadas (`typecheck`, `npm test`), lint quebrado | `rules/coding.md` |

### Lacunas
- `audit` ignora os subagentes: cada um tem transcrição própria em `<sessão>/subagents/agent-*.jsonl` (+ `.meta.json` com tipo e modelo). Hoje esse consumo some.
- Não há preço por modelo, custo estimado, histórico entre sessões nem orçamento.
- Não há agentes próprios (`.claude/agents/`): toda delegação usa os agentes genéricos.
- Checagens rodam de novo mesmo sem mudança no código.

### O que o Claude Code permite (documentação oficial, conferida em 2026-12-10)
- **Modelo da conversa principal não muda por pedido:** nenhum hook troca o modelo do turno (UserPromptSubmit só adiciona contexto ou bloqueia). Trocar = `/model`, `--model`, `model` no settings, ou o alias `opusplan` (Opus no modo plano, Sonnet na execução).
- **Modelo por agente:** `.claude/agents/*.md` aceita `model` (`haiku`/`sonnet`/`opus`/`inherit`/ID), `tools` (lista permitida), `disallowedTools`, `permissionMode`, `maxTurns`, `effort`, `omitClaudeMd`. Ordem: parâmetro da chamada > frontmatter > `CLAUDE_CODE_SUBAGENT_MODEL` > modelo da sessão.
- **Skill com modelo próprio:** `model` + `context: fork` roda a skill num subagente desse modelo; `effort` por skill.
- **Esforço** (`effortLevel` no settings, `effort` por agente/skill) é outra alavanca de custo dentro do mesmo modelo.
- **Hooks úteis:** `SubagentStop` recebe `agent_type` e o caminho da transcrição do subagente (registro de consumo por agente).
- **Modelos locais:** o Claude Code aceita gateway (`ANTHROPIC_BASE_URL`, formato Messages da Anthropic), mas a documentação diz que **não há suporte a rotear o Claude Code para modelos que não sejam Claude**. Logo o Ollama do PC (qwen3, llama3.2, gemma3) não pode ser executor/agente do Claude Code; só pode ser chamado pelo script do CPF, fora do Claude Code (ex.: classificador).

### Preços (API Anthropic, tabela de 2026-11-03, US$/milhão de tokens)
| Modelo | Entrada | Saída | Cache lido |
| --- | --- | --- | --- |
| Opus 5.5 | 4,00 | 20,00 | 0,20 |
| Sonnet 5.5 | 2,00 | 10,00 | 0,10 |
| Haiku 5.5 | 0,10 (até 100 mil) | 0,50 | não informado na tabela |
Gravação de cache ≈ 1,25× a entrada (5 min); TTL de 1 h custa mais. Custos do CPF serão **estimativas** sobre tokens reais; assinatura (claude.ai) não cobra por token, então "custo" ali é equivalente de API.

### Medição feita nesta sessão (real)
- Sessão principal: 457 respostas, todas Opus 5.5; cada turno relê ~180–360 mil tokens de cache.
- 2 subagentes web-fetch (Haiku 5.5): partida a frio gravou **55 mil e 160 mil tokens de cache** para tarefas de 9 s e 32 s. Delegar tem custo fixo real.
- Conta de bolso: cada mil tokens que entram na conversa principal custam ~US$ 0,0002 por turno seguinte, para sempre. Um resultado de 20 mil tokens mantido por 100 turnos ≈ US$ 0,40; o mesmo trabalho num Haiku que devolve 1 mil tokens ≈ US$ 0,02 + o resumo. **A economia real está em tirar leitura pesada da conversa principal, não em delegar tarefa pequena.**

## Etapa 2 — Plano

### Princípios
1. O modelo principal continua escolhido por você (`/model`); o CPF **recomenda**, não troca sozinho (não há como).
2. O roteamento automático acontece na **delegação**: agentes com modelo e ferramentas fixos.
3. Classificar sem IA por padrão (regras, custo zero); modelo local só como opção medida.
4. Todo número diz se é real ou estimado.

### Componentes
| # | Módulo | Arquivo | O que faz |
| --- | --- | --- | --- |
| 1 | Configuração | `cpf/config.json → routing` | ligado/desligado, modelo padrão, modelo por nível e por papel, complexidade mínima para Opus, orçamento diário, tabela de preços (com data/fonte), classificador local (provedor, URL, modelo) |
| 2 | Classificador | `cpf route "<pedido>"` | nível baixa/média/alta por sinais (arquivos citados, palavras de arquitetura/risco/pesquisa/doc, tamanho); diz o modelo e o agente indicados; `--local` consulta o Ollama se configurado; `--model` força |
| 3 | Hook | `user-prompt` (existente) | fala só quando muda algo: pedido baixo numa sessão Opus → "delegue a X"; pedido alto numa sessão Sonnet → "considere /model opus"; orçamento estourado. Silencioso no resto |
| 4 | Agentes | `.claude/agents/cpf-*.md` (+ global) | pesquisador (haiku, só leitura), documentador (haiku, edita só docs), implementador (sonnet), revisor (sonnet, sem Edit/Write), arquiteto (opus, só leitura). Interpretador = conversa principal; executor = implementador; revisor = revisor |
| 5 | Painel | `cpf usage [--history]` | por modelo e por agente: entrada, saída, cache lido/gravado, chamadas, duração, custo estimado, economia estimada × tudo em Opus; histórico em `cpf/usage/` gravado pelo `SubagentStop` e pelo `Stop` |
| 6 | Checagens sem IA | `cpf check [typecheck|test|lint]` | roda a ferramenta e guarda o resultado pela versão dos arquivos (git); sem mudança, devolve o resultado anterior sem rodar nem gastar tokens |
| 7 | Documentação | README, CHANGELOG, núcleo §5/§8 (2 linhas) | como usar e desligar |

### Riscos de compatibilidade
- Trocar de modelo no meio da sessão perde o cache (cache é por modelo): o CPF não recomenda troca no meio de trabalho em curso.
- Agente errado custa mais que nenhum: o hook só sugere delegar leitura pesada, não tarefas curtas.
- Classificador por regras erra: sempre dá para forçar (`--model`, `routing.enabled=false`, `/model`).
- Ollama só existe no seu PC: na nuvem o classificador local fica indisponível e o CPF usa as regras.
- Preços mudam: ficam na config com data; o painel avisa quando a tabela tem mais de 60 dias.
- `CLAUDE.md` muda só em 2 linhas (referência ao roteador e aos agentes); hooks existentes continuam iguais.

### Etapa 4 — como vou medir
- Mesmo conjunto de 3 tarefas reais do repositório (pesquisa de código, correção pequena, revisão) em 3 modos: só Opus na conversa; roteado (agentes haiku/sonnet); roteado com classificador local. Mede tokens por modelo, custo estimado, tempo e se o resultado passou nas checagens.
- Classificador: 30 pedidos rotulados à mão → acerto das regras × Ollama (o teste do Ollama só roda no PC).
