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
├── rules/coding.md           padrões e checagens de código — carrega só ao tocar src/, mobile/src/, tests/, prisma/, scripts/
├── skills/cpf-*/SKILL.md     7 procedimentos sob demanda (só a descrição fica no contexto)
└── cpf/
    ├── README.md             este documento
    ├── CHANGELOG.md          mudanças do próprio framework, com motivo
    ├── config.json           janela de contexto presumida e limites de alerta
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
| `doctor` | valida estrutura, hooks, skills, orçamentos de tamanho e tarefas |

Testes: `node .claude/cpf/tests/run.mjs` (10 cenários, incluindo interrupção e compactação simuladas).

## Hooks

| Evento | O que faz | Custo de contexto |
| --- | --- | --- |
| SessionStart (startup, resume, clear, compact) | briefing: tarefas abertas, próxima ação do último checkpoint, aviso de contexto | ~5–15 linhas, só quando há algo |
| UserPromptSubmit | mede o contexto; **só fala acima de 50%** | zero abaixo de 50% |
| PreCompact | grava `.state/pre-compact.md` (git status, tarefas, último pedido) e diz ao resumo o que preservar | 1 linha para o resumo |
| Stop | contexto ≥70% + tarefa em andamento sem checkpoint há 15 min → impede o fim do turno uma vez e pede o checkpoint | só quando dispara |
| statusline | mostra modelo, contexto, limites 5h/7d e tarefa ativa; grava esses números oficiais em `.state/` | nenhum (fica fora do contexto) |

Os hooks nunca derrubam a sessão: erros vão para `.state/hook-errors.log` e o script sai limpo.
Eles convivem com os hooks globais do ambiente (a checagem de git no Stop, por exemplo); o Claude Code roda todos.

## Métricas: o que é real e o que é estimado
- **Context Window, fonte oficial:** a statusline do CLI recebe `context_window.used_percentage`. O CPF grava esse número e o usa por 10 minutos (`statusFreshSeconds`).
- **Context Window, fonte de reserva:** tokens reais da última resposta (`message.usage` da transcrição) ÷ janela de `config.json` (200 mil, **presumida**). Aparece marcado "(estimado)". Para usar o valor certo: `CPF_CONTEXT_WINDOW=<tokens>` ou edite `config.json`.
- **Usage Limits (5h/7d):** só via statusline do CLI (`rate_limits`). Na interface web/nuvem não há acesso, e o CPF diz isso em vez de inventar.
- **Session Continuity:** checkpoints + registro de tarefas + retrato pré-compactação + commit no Git.

## Manutenção
- **Antes de commitar mudança no CPF:** `node .claude/cpf/tests/run.mjs` e `cpf doctor`, e uma linha no `CHANGELOG.md` dizendo o quê e por quê.
- **Orçamentos (o doctor reprova):** CLAUDE.md 120 linhas, USER_PREFERENCES 60, PROJECT_STATE 80, DECISIONS e KNOWLEDGE 150. Estourou? Consolide entradas antigas, não aumente o limite.
- **Nova skill:** só quando o mesmo procedimento se repetiu e ganhou passos próprios. Pasta `.claude/skills/cpf-<nome>/SKILL.md` com `name` igual à pasta, `description` dizendo quando usar e as seções Objetivo, Quando usar, Procedimento, Ferramentas, Critérios de qualidade e Evitar (o doctor confere). Liste no item 8 do CLAUDE.md.
- **Novo padrão por pasta:** `.claude/rules/<tema>.md` com `paths:`, para carregar só quando for preciso.
- **Limites de alerta:** `config.json → thresholds` (50/70/85 por padrão).
- **Repositório público:** nada pessoal em nenhum arquivo daqui.

## Limitações conhecidas
- A janela real do modelo não é exposta fora da statusline; sem ela o percentual é estimado.
- Na nuvem, `.state/` e tudo que não for commitado somem com o container. Checkpoint só sobrevive se for commitado.
- O hook não consegue resumir a conversa; o retrato pré-compactação é mecânico. O resumo inteligente é o próprio checkpoint, que o Claude preenche.
- Arquivos locais com os mesmos caminhos (por exemplo, um `.claude/settings.json` não versionado no seu PC) entram em conflito no `git pull`: mova o arquivo local para `.claude/settings.local.json` antes.
- A statusline do projeto substitui uma statusline pessoal. Para manter a sua, defina `statusLine` em `.claude/settings.local.json`, que tem precedência.
