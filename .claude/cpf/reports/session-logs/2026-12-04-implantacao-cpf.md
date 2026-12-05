# Sessão 2026-12-04 — Implantação do CPF (T-001)

**Pedido:** construir o Claude Productivity Framework como infraestrutura real (memória, tarefas, checkpoints, skills, hooks, monitoramento, docs).
**Solução:** `.claude/` versionado com exceções estreitas no `.gitignore` (escolha do usuário; repo público). Mapa e manutenção em `.claude/cpf/README.md`.
**Decisões:** ver `memory/DECISIONS.md` (5 entradas de 2026-12-04).
**Testes:** `tests/run.mjs` 10/10; `cpf doctor` ok; hooks rodados pelo comando do `settings.json` contra a transcrição real.
**Não testado:** carga automática dos hooks e skills numa sessão nova do Claude Code (eles carregam ao iniciar a sessão); statusline com dados reais (não roda na interface web).

## Auditoria (números de `cpf audit`, arquivo `2026-12-04-auditoria.md`)
- 66 respostas; saída 157 mil tokens; cache gravado 298 mil; contexto final ~82% de uma janela presumida de 200 mil.
- Releituras: 0. Comandos repetidos: 0.
- Maiores entradas: a auditoria inicial (README + listagens, ~10 mil e ~8,6 mil caracteres). Com `PROJECT_STATE.md` e `KNOWLEDGE.md` existindo, as próximas sessões pulam essa varredura.
- Fora da transcrição: o subagente de documentação gastou ~78 mil tokens próprios (informado pelo harness). Os fatos agora estão em `KNOWLEDGE.md` e não precisam ser buscados de novo.

## Melhorias propostas
1. Validar numa sessão nova se o briefing do SessionStart aparece e se é curto o bastante.
2. Se a janela real do modelo for confirmada, ajustar `config.json` para tirar o "(estimado)" na nuvem.
