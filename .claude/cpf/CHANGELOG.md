# CHANGELOG do CPF

Toda mudança no framework (núcleo, hooks, scripts, skills, orçamentos) com o motivo. Mais recente em cima.

## 2026-12-04 — v1: implantação
- Núcleo `.claude/CLAUDE.md` (triagem por classe, anti-retrabalho, memória sob demanda, checkpoints, níveis de contexto, validação).
- Memória modular em `cpf/memory/` com orçamentos de linhas; padrões de código em `.claude/rules/coding.md` com `paths` (sob demanda).
- `cpf.mjs`: tarefas, checkpoints, medição de contexto (statusline oficial ou transcrição), auditoria de desperdício, doctor, hooks e statusline.
- Hooks: SessionStart (briefing), UserPromptSubmit (alerta ≥50%), PreCompact (retrato + instrução ao resumo), Stop (exige checkpoint ≥70%).
- 7 skills: planning, implement, debugging, research, docs, checkpoint, wrapup. Revisão fica nas nativas `/code-review` e `/security-review`.
- Motivo: pedido do usuário de transformar o trabalho em sistema com continuidade, menos desperdício e métricas reais.
