# CPF — Claude Productivity Framework

Documento de referência para manter e evoluir o framework sem reconstruir o processo.
O núcleo que o Claude lê em toda sessão é `.claude/CLAUDE.md`; este arquivo é para quem mantém (humano ou sessão).

## O que é
Um conjunto de arquivos, scripts e hooks do Claude Code que faz cada sessão: (1) começar sabendo o que está aberto, (2) carregar só o contexto necessário, (3) medir a ocupação de contexto com números reais, (4) salvar o estado antes de perdê-lo e (5) terminar deixando memória e registro melhores.

## Mapa

```
.claude/
├── CLAUDE.md                 núcleo (sempre carregado; ≤120 linhas) + @import das preferências
├── settings.json             hooks (SessionStart, UserPromptSubmit, PreCompact, Stop) e statusline
├── agents/cpf-*.md          5 agentes do roteamento, cada um com modelo e ferramentas fixos (vão para o global também)
├── rules/coding.md           padrões e checagens de código — carrega só ao tocar src/, mobile/src/, tests/, prisma/, scripts/
├── skills/cpf-*/SKILL.md     7 procedimentos sob demanda (só a descrição fica no contexto)
└── cpf/
    ├── README.md             este documento
    ├── CHANGELOG.md          mudanças do próprio framework, com motivo
    ├── config.json           janela de contexto, limites de alerta, routing (modelos, preços, orçamento) e checks
    ├── usage/history.json    consumo por sessão salvo com `usage --save` (tokens reais, custo estimado)
    ├── memory/               USER_PREFERENCES · PROJECT_STATE · DECISIONS · KNOWLEDGE (permanente)
    ├── tasks/tasks.json      registro de tarefas (temporário, gerido pelo CLI)
    ├── checkpoints/T-NNN.md  um checkpoint por tarefa (o Git guarda o histórico)
    ├── reports/session-logs/ logs de sessão e auditorias de desperdício
    ├── scripts/cpf.mjs       CLI + hooks + statusline (Node puro, sem dependências)
    ├── tests/run.mjs         bateria de testes em cópia isolada
    └── .state/               local, fora do Git: alertas já dados, retrato pré-compactação, métricas da statusline
```

Permanente × temporário: `memory/` guarda o que vale para sempre (preferências, decisões, fatos); `tasks/` e `checkpoints/` guardam o trabalho em curso; `.state/` é cache da máquina.

## Comandos (`node .claude/cpf/scripts/cpf.mjs …`)

| Comando | Para quê |
| --- | --- |
| `status` | tarefas abertas, último checkpoint, contexto |
| `task add "<título>" --class complexa --priority alta --step .. --next ..` | registrar trabalho de várias etapas |
| `task update T-001 --state em-andamento --done 2 --next ".."` | avançar; estados: pendente, planejada, em-andamento, bloqueada, em-validacao, concluida, cancelada |
| `task list [--all]` · `task show T-001` | consultar |
| `checkpoint save T-001` → editar → `checkpoint check T-001` | salvar estado (check sai com 2 se faltar seção) |
| `checkpoint show [T-001]` | retomar |
| `context` | ocupação do contexto agora |
| `audit [--save]` | auditoria de desperdício da sessão |
| `route "<pedido>" [--local] [--model m] [--json]` | classifica o pedido (baixa/média/alta) e indica modelo da conversa e agente para delegar |
| `usage [--history\|--save\|--json]` | consumo por modelo e por agente (inclui subagentes), custo estimado, economia × tudo em Opus |
| `check [nome] [--force]` | roda typecheck/testes; sem mudança nos arquivos da checagem, devolve o "passou" anterior sem rodar |
| `doctor` | valida estrutura, hooks, skills, orçamentos de tamanho e tarefas |

Testes: `node .claude/cpf/tests/run.mjs` (21 cenários, incluindo interrupção e compactação simuladas, Ollama falso e cache de checagens).

## Hooks

| Evento | O que faz | Custo de contexto |
| --- | --- | --- |
| SessionStart (startup, resume, clear, compact) | briefing: tarefas abertas, próxima ação do último checkpoint, aviso de contexto | ~5–15 linhas, só quando há algo |
| UserPromptSubmit | mede o contexto (**só fala acima de 50%**); dica de roteamento e aviso de orçamento, cada um no máximo 1 vez por sessão | zero no caso comum; ~60 tokens quando dá dica |
| PreCompact | grava `.state/pre-compact.md` (git status, tarefas, último pedido) e diz ao resumo o que preservar | 1 linha para o resumo |
| Stop | grava o consumo da sessão em `.state/usage/`; contexto ≥70% + tarefa em andamento sem checkpoint há 15 min → impede o fim do turno uma vez e pede o checkpoint | só quando dispara |
| statusline | mostra modelo, contexto, limites 5h/7d e tarefa ativa; grava esses números oficiais em `.state/` | nenhum (fica fora do contexto) |

Os hooks nunca derrubam a sessão: erros vão para `.state/hook-errors.log` e o script sai limpo.
Eles convivem com os hooks globais do ambiente (a checagem de git no Stop, por exemplo); o Claude Code roda todos.

## Roteamento de modelos e economia de tokens (T-007)
O que dá e o que não dá para fazer, pela documentação do Claude Code:
- **O modelo da conversa não muda sozinho.** Nenhum hook troca o modelo de um turno; só `/model`, `--model` ou o `settings`. O CPF **recomenda** (`route`, dica do hook) e nunca sugere trocar no meio de um trabalho, porque o cache é por modelo e se perde na troca.
- **O roteamento real é na delegação.** Os agentes `cpf-*` têm modelo e ferramentas fixos no frontmatter:

| Agente | Modelo | Pode | Para quê |
| --- | --- | --- | --- |
| `cpf-pesquisador` | haiku | ler, buscar, web | leitura pesada que encheria a conversa; devolve resumo com `caminho:linha` |
| `cpf-documentador` | haiku | ler, editar docs | README, docs, CHANGELOG a partir do que já foi decidido |
| `cpf-implementador` | sonnet | ler, editar, Bash | executar uma especificação e rodar as checagens |
| `cpf-revisor` | sonnet | ler, Bash (sem editar) | segunda leitura de um diff antes do commit |
| `cpf-arquiteto` | opus | ler, web (sem editar) | planejar mudança grande quando a conversa não está em Opus |

- **Delegar tem custo fixo:** cada subagente começa do zero (medido: 55–160 mil tokens de cache na partida). Compensa para leitura grande, não para 1–2 buscas. O hook só sugere delegar leitura/documentação numa sessão Opus, com essa ressalva.
- **Modelos locais (Ollama) não rodam como agentes do Claude Code** (a documentação não suporta modelos que não sejam Claude). Servem só como classificador opcional: `route --local`, com `routing.localClassifier` na config. Na nuvem não há Ollama: o `route` avisa e usa as regras.

Configuração (`config.json → routing`): `enabled` (false cala tudo), `byLevel` e `byRole` (modelo por nível e por papel; o `doctor` avisa se divergir do agente), `opusMinLevel` (abaixo dele o `route` nunca indica Opus), `dailyBudgetUSD` (null = sem orçamento), `prices` (com data; o `usage` avisa quando passar de 60 dias), `localClassifier`. Checagens: `config.json → checks` (`run`, `paths`, `cwd`).

Desligar: `routing.enabled=false`. Forçar: `route --model <m>`, `/model`, ou chamar o agente que quiser.

## Métricas: o que é real e o que é estimado
"100%" = ponto da **compactação automática**, a mesma base que a statusline usa. O limite vem da primeira fonte disponível:
1. `CPF_CONTEXT_WINDOW` (manual).
2. **Calibração medida** (`cpf/calibration.json`, versionado): quando uma compactação *automática* dispara, o hook PreCompact grava os tokens daquele momento para o modelo. A partir daí o percentual deixa de ser estimado, também nas próximas sessões.
3. Janela informada pela statusline (`context_window_size`, CLI local), também gravada em `calibration.json`.
4. `config.json → models` (valores conhecidos, se você quiser fixar).
5. Presumido (`contextWindow`, 200 mil), marcado "(estimado)". Se os tokens passarem do presumido sem compactar, o CPF não mostra um percentual falso: diz "janela real maior, ainda não calibrada" e trata como CONSOLIDAR por precaução.
- Os **tokens** são sempre reais: `message.usage` da última resposta, ou `current_usage` da statusline.
- **Usage Limits (5h/7d):** só via statusline do CLI (`rate_limits`). Foi conferido que a transcrição da nuvem não traz eventos de limite; na web o CPF declara "indisponível".
- **Session Continuity:** checkpoints + tarefas + retrato pré-compactação (próximas ações, arquivos editados, último pedido, trecho da última resposta), reinjetado automaticamente no SessionStart após a compactação.

## Manutenção
- **Antes de commitar mudança no CPF:** `node .claude/cpf/tests/run.mjs` e `cpf doctor`, e uma linha no `CHANGELOG.md` dizendo o quê e por quê.
- **Orçamentos (o doctor reprova):** CLAUDE.md 120 linhas, USER_PREFERENCES 60, PROJECT_STATE 80, DECISIONS e KNOWLEDGE 150. Estourou? Consolide entradas antigas, não aumente o limite.
- **Nova skill:** só quando o mesmo procedimento se repetiu e ganhou passos próprios. Pasta `.claude/skills/cpf-<nome>/SKILL.md` com `name` igual à pasta, `description` dizendo quando usar e as seções Objetivo, Quando usar, Procedimento, Ferramentas, Critérios de qualidade e Evitar (o doctor confere). Liste no item 8 do CLAUDE.md.
- **Novo padrão por pasta:** `.claude/rules/<tema>.md` com `paths:`, para carregar só quando for preciso.
- **Limites de alerta:** `config.json → thresholds` (50/70/85 por padrão).
- **Repositório público:** nada pessoal em nenhum arquivo daqui.

## Alcance global (todas as sessões, qualquer projeto)
- `cpf install-global` (rodado de um clone deste repositório) instala em `~/.claude`: o motor (`cpf-engine/cpf.mjs`), o núcleo genérico (`cpf/global/CLAUDE.md`, entre marcadores `CPF:BEGIN/END` no `CLAUDE.md` pessoal), os 4 hooks e a statusline (acrescentados ao `settings.json` sem remover nada) e as skills genéricas (planning, debugging, research, checkpoint, wrapup). É idempotente.
- Na nuvem o `~/.claude` some com o container, então o **script de inicialização** (`cpf/global/setup-ambiente.sh`, colado nas configurações de cada ambiente) de cada ambiente baixa este repositório (público) e roda `install-global` no começo de toda sessão. Falha de rede não impede a sessão de abrir.
- Em outro projeto, o motor usa `<projeto>/.claude/cpf/` para memória, tarefas e checkpoints (`cpf init` cria; `.state/` fica ignorado por um `.gitignore` próprio).
- Projeto com CPF próprio (como este): os hooks globais cedem a vez aos do projeto, sem briefing duplicado.
- Chat do claude.ai (fora do Claude Code) não executa hooks nem scripts.

## Cobertura: onde cada sessão recebe o CPF
| Tipo de sessão | Como recebe | O que funciona |
| --- | --- | --- |
| Claude Code na nuvem, **com ou sem repositório** (ambientes `mente` e `Default`) | script de inicialização do ambiente → `install-global` | tudo: núcleo, hooks, métricas, skills. Sem repositório, tarefas e memória ficam no container e somem no fim (não há onde commitar) |
| Claude Code no PC | `node .claude/cpf/scripts/cpf.mjs install-global` uma vez; depois **se atualiza sozinho** (abaixo) | tudo |
| Ambiente de nuvem novo que for criado | colar `cpf/global/setup-ambiente.sh` no script dele | tudo |
| Conversas do claude.ai (web, desktop, celular) | colar `cpf/global/CPF-chat.md` em Configurações → Your Claude → Instructions (vale para todas as conversas) | só o protocolo, como instrução: sem hooks, scripts, métricas de tokens ou checkpoints em arquivo (o checkpoint vira um bloco na resposta) |

## Atualização automática (PC)
- O `install-global` grava em `~/.claude/cpf-engine/install.json` a origem (o `origin` do clone) e a versão (commit).
- No início de uma sessão, no máximo **1 vez a cada 24 h**, o hook dispara `self-update` em segundo plano (não atrasa a abertura): baixa a `.claude/` da origem, compara a versão e, se mudou, roda o `install-global` da versão nova. Resultado em `~/.claude/cpf-engine/update.json`; a sessão seguinte mostra uma vez "[CPF] Atualizado automaticamente: X → Y".
- Sem rede ou sem `git`, nada quebra: tenta de novo em 24 h. Desligar: variável `CPF_AUTO_UPDATE=0`. Forçar agora: `node ~/.claude/cpf-engine/cpf.mjs self-update`.
- Na nuvem não roda (o script do ambiente já instala a versão nova em cada sessão; instalação recente pula a checagem).

## Adoção obrigatória
- Toda sessão aberta neste repositório carrega `.claude/CLAUDE.md` (memória de projeto) e recebe do SessionStart a linha do protocolo, mesmo sem tarefas abertas.
- Sessões na nuvem clonam a branch padrão: o CPF só vale para **todas** depois de estar na `main`.

## Limitações conhecidas
- Limites da conta (5h/7d) não existem na interface web/nuvem: nenhuma fonte acessível.
- Até a primeira compactação automática de cada modelo (ou uma statusline local), o percentual é estimado.
- Na nuvem, o que não for commitado some com o container. O Stop hook global do ambiente já cobra commit + push de mudanças pendentes; o CPF não duplica isso.
- O retrato pré-compactação é mecânico; o resumo com sentido é o checkpoint.
- Arquivos locais não versionados nos mesmos caminhos (ex.: `.claude/settings.json` no seu PC) fazem o `git pull` reclamar: mova-os para `.claude/settings.local.json` antes.
- A statusline do projeto substitui a pessoal; para manter a sua, defina `statusLine` em `.claude/settings.local.json`.
