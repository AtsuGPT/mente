---
name: cpf-checkpoint
description: Salvar ou retomar o estado de trabalho do CPF (checkpoint de tarefa, recuperação de sessão interrompida, depois de compactação, contexto acima de 70%). Use ao fechar etapa importante, antes de operação arriscada, quando o hook avisar CONSOLIDAR/PRESERVAR, ou ao começar sessão com tarefa aberta.
---
# cpf-checkpoint

## Objetivo
Nenhum progresso perdido: qualquer sessão retoma do último estado validado lendo um arquivo só.

## Quando usar
- **Salvar:** fim de etapa importante, antes de operação arriscada, aviso de contexto ≥70%, hook Stop pedindo, encerramento com trabalho aberto.
- **Retomar:** briefing do SessionStart mostra tarefa aberta, sessão retomada/compactada, usuário diz "continua".

## Procedimento
**Salvar**
1. `node .claude/cpf/scripts/cpf.mjs checkpoint save <id>`: cria/atualiza o arquivo com bloco automático (branch, HEAD, git status).
2. Preencha as seções com Edit: Objetivo original · Estado atual · Etapas concluídas · Etapas pendentes · Decisões tomadas · Testes realizados · Problemas conhecidos · **Próxima ação exata** (comando ou arquivo:linha, não "continuar").
3. `cpf checkpoint check <id>` deve dizer "completo". `cpf task update <id> --next "<mesma próxima ação>"`.
4. Na nuvem: commit (código + `.claude/cpf/`) para o estado sobreviver ao container.

**Retomar**
1. Leia o briefing (já no contexto) → `cpf task show <id>` → `cpf checkpoint show <id>`. Só isso; não releia a conversa nem o repositório inteiro.
2. Confira se o bloco automático bate com `git status` (alguém mexeu depois?). Se o checkpoint for de antes da compactação, veja `.claude/cpf/.state/pre-compact.md`.
3. Valide o último estado (rode a checagem citada em "Testes realizados") e execute a próxima ação.

## Ferramentas
`cpf checkpoint save|check|show`, `cpf task show|update`, Edit, git.

## Critérios de qualidade
- `checkpoint check` passa; a próxima ação é executável sem contexto extra.
- Testes registrados com resultado real (passou/falhou/não rodado).

## Evitar
- Checkpoint genérico ("em andamento"); deixar para salvar só quando o contexto já está acabando.
- Copiar diff ou logs inteiros para o checkpoint: referencie arquivos.
