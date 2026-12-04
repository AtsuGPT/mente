# Conhecimento reutilizável

Fatos que custaram para descobrir. Cada entrada: o fato, como verificar e a data em que foi verificado. Antes de pesquisar de novo, procure aqui (`grep -n`).
Orçamento: 150 linhas.

## Projeto Mente
- `npm run lint` quebrado: typescript-eslint ainda não aceita o TypeScript 7. Use typecheck + `npm test`. *(README, 2026-12-04)*
- Expo SDK 58 exige Node `^22.13 || ^24.3`. *(mobile/README)*
- Depois de `cd mobile && npm run export:web`, reinicie o `next start`: em produção o Next só serve o que já existia em `public/` ao iniciar. *(README)*
- `AGENTS.md` da raiz é reescrito pelo `next dev`; `mobile/AGENTS.md`, pelo plugin do Expo. Não use esses arquivos para instruções. *(.gitignore)*
- `tests/e2e/*` rodam contra um site de teste e gastam créditos de API (`tests/e2e/LEIA.md`).

## Claude Code (verificado na documentação oficial em 2026-12-04)
- Hooks: `SessionStart` (source: startup|resume|clear|compact|fork) e `UserPromptSubmit` injetam o stdout no contexto. A saída do `PreCompact` (manual|auto) vira instrução para o resumo da compactação. `Stop` com exit 2 impede a parada e devolve o stderr ao Claude.
- Todo hook recebe `session_id`, `transcript_path`, `cwd` e `hook_event_name` no stdin. `$CLAUDE_PROJECT_DIR` = raiz do projeto.
- Statusline recebe `context_window.{used_percentage, context_window_size, current_usage}` e `rate_limits.{five_hour,seven_day}.used_percentage`. No CLI local, o percentual é medido contra a janela de auto-compactação.
- `.claude/CLAUDE.md` é memória de projeto; `@caminho` importa (relativo ao arquivo, até 4 níveis). `.claude/rules/*.md` com `paths:` carrega só ao tocar arquivos correspondentes.
- Skills: `.claude/skills/<nome>/SKILL.md`; só `description` fica no contexto até a skill ser invocada.
- Transcrição: `~/.claude/projects/<cwd com não-alfanuméricos → '-'>/<sessão>.jsonl`; cada resposta tem `message.usage` (input, cache_read, cache_creation, output).
