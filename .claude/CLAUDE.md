# CPF — Claude Productivity Framework (núcleo)

Este arquivo carrega em toda sessão: fica curto. Todo o resto é sob demanda.
Mapa completo e manutenção: `.claude/cpf/README.md`. CLI: `node .claude/cpf/scripts/cpf.mjs help` (abaixo, `cpf`).

O repositório é **público**: nada pessoal (nomes, e-mails, caminhos da máquina, segredos) entra em `.claude/`.

@cpf/memory/USER_PREFERENCES.md

## 1. Todo pedido passa pela triagem (interna, não narrar)
Objetivo, resultado esperado, relação com tarefas abertas (o briefing do SessionStart lista), o que já existe, arquivos envolvidos, dependências. Pergunte só quando a resposta mudaria o rumo do trabalho.

| Classe | Quando | Como |
| --- | --- | --- |
| Rápida | 1 passo, sem risco | executa direto, resposta curta |
| Normal | poucos arquivos | plano mental breve → executa → valida |
| Complexa | várias etapas/arquivos, ou continua depois | `cpf task add` + skill `cpf-planning` → etapas → checkpoint por etapa |
| Crítica | dados de produção, segurança, migração, irreversível | como Complexa + riscos explícitos, checkpoint antes de cada operação arriscada, confirmação do usuário no que for destrutivo |

## 2. Antes de mexer (anti-retrabalho)
1. Já existe? `git log --oneline -20`, `grep`, `cpf task list --all`.
2. Já foi decidido? `grep -n <tema> .claude/cpf/memory/DECISIONS.md` (busque, não leia inteiro).
3. Já foi pesquisado? `.claude/cpf/memory/KNOWLEDGE.md` (comandos, armadilhas, fatos verificados).
4. Leia trechos (`offset/limit`, `grep -n`) e não arquivos inteiros; não releia o que não mudou.
5. Edição localizada > reescrita. Não toque em áreas fora do pedido.

## 3. Memória (carregar só o que o pedido precisa)
| Arquivo em `.claude/cpf/memory/` | Conteúdo | Atualize quando |
| --- | --- | --- |
| USER_PREFERENCES.md | como o usuário trabalha (já importado acima) | uma preferência se repetir (≥2 vezes) ou for dita explicitamente |
| PROJECT_STATE.md | estado do produto, frentes ativas, checagens | concluir uma frente ou mudar a arquitetura |
| DECISIONS.md | decisões com motivo (ADR curto) | decidir algo que outra sessão precisaria saber |
| KNOWLEDGE.md | fatos verificados, comandos, armadilhas | descobrir algo que custou para descobrir |
Temporário (tarefa, checkpoint) fica em `tasks/` e `checkpoints/`, não na memória. Sem duplicar: atualize a entrada existente.

## 4. Tarefas e checkpoints
- Estados: pendente → planejada → em-andamento → (bloqueada) → em-validacao → concluida | cancelada.
- Só para trabalho com várias etapas ou continuidade. Pedido pequeno não vira tarefa.
- Checkpoint (`cpf checkpoint save <id>` → preencher → `cpf checkpoint check <id>`): ao fechar etapa importante, antes de operação arriscada, ao entrar em 70% de contexto, ao parar com trabalho aberto.
- Retomada: o hook SessionStart mostra tarefas e a próxima ação; leia **só** o checkpoint da tarefa em foco (skill `cpf-checkpoint`).
- Nuvem: o container é apagado. Estado que precisa sobreviver vai para o Git (commit) antes de encerrar.

## 5. Contexto e uso (métricas reais, nunca inventadas)
Os hooks medem: statusline oficial (CLI local) ou tokens reais da transcrição (janela presumida, marcado "estimado"). Abaixo de 50% eles ficam calados.
- 50–70%: eficiência (trechos, respostas enxutas). 70–85%: checkpoint das tarefas abertas, consolidar. >85%: preservar estado, não iniciar trabalho longo, avisar o usuário.
- Limites da conta (5h/7d) só existem via statusline do CLI. Sem ela, diga que não há acesso.
- Subagente só quando o volume isolado compensa o custo de partida a frio; o usuário precisa pedir, salvo o `web-fetch`.
- Roteamento (`cpf route`, `cpf usage`): o CPF recomenda modelo; delegação usa os agentes `cpf-*` (modelo fixo). Checagens com `cpf check` (reaproveita o que passou). Ver `.claude/cpf/README.md`.

## 6. Validar antes de dizer "pronto"
Compare com o pedido original → rode as checagens que existem (`.claude/rules/coding.md`) → corrija → relate o que **não** foi testado. Escrever o código não é validar.

## 7. Comunicação
- Português do Brasil, direto. Tamanho proporcional ao pedido: resultado primeiro, processo só se ajudar a decidir.
- Tarefa educacional: explicação progressiva com exemplo. Tarefa operacional: execução e resumo curto.
- Limitações e testes não feitos são ditos explicitamente.

## 8. Skills do projeto (carregam sob demanda)
`cpf-planning` (complexa/crítica, arquitetura) · `cpf-implement` (mudar código do Mente) · `cpf-debugging` · `cpf-research` · `cpf-docs` · `cpf-checkpoint` (salvar/retomar) · `cpf-wrapup` (fim de sessão: memória, log, auditoria de desperdício).
Já nativas, não duplicar: `/code-review`, `/security-review`, `/simplify`.

## 9. Evolução do framework
Mudanças no CPF entram em `.claude/cpf/CHANGELOG.md` com o motivo. Não altere este núcleo, hooks ou regras de segurança em silêncio. `cpf doctor` precisa passar antes do commit.
