# Conhecimento reutilizável

Fatos que custaram para descobrir. Cada entrada: o fato, como verificar e a data em que foi verificado. Antes de pesquisar de novo, procure aqui (`grep -n`).
Orçamento: 150 linhas.

## Projeto Mente
- `npm run lint` quebrado: typescript-eslint ainda não aceita o TypeScript 7. Use typecheck + `npm test`. *(README, 2026-12-04)*
- Expo SDK 58 exige Node `^22.13 || ^24.3`. *(mobile/README)*
- Depois de `cd mobile && npm run export:web`, reinicie o `next start`: em produção o Next só serve o que já existia em `public/` ao iniciar. *(README)*
- `AGENTS.md` da raiz é reescrito pelo `next dev`; `mobile/AGENTS.md`, pelo plugin do Expo. Não use esses arquivos para instruções. *(.gitignore)*
- `tests/e2e/*` rodam contra um site de teste e gastam créditos de API (`tests/e2e/LEIA.md`).
- O status "Vercel" falhava em todo commit porque `src/lib/db.ts` lançava erro ao ser importado sem `DATABASE_URL` (o `next build` importa as rotas). Corrigido no PR #8 (cliente criado na 1ª consulta). Mesmo com build verde, a Vercel não roda o app de verdade (SQLite local); a publicação real é pelo servidor próprio. *(2026-12-04)*

- **Prisma na build do Next: um cliente por módulo em produção.** A build leva uma cópia do runtime do Prisma por pacote de rotas; cliente compartilhado em `globalThis` + fragmento `Prisma.sql` de outra cópia = fragmento vai como JSON (erro 42804 "argument of AND must be type boolean, not type jsonb"). Em tsx/dev não aparece (uma cópia só). Correção em `src/lib/db.ts`. *(2026-12-05)*
## Claude Code (verificado na documentação oficial em 2026-12-04)
- Hooks: `SessionStart` (source: startup|resume|clear|compact|fork) e `UserPromptSubmit` injetam o stdout no contexto. A saída do `PreCompact` (manual|auto) vira instrução para o resumo da compactação. `Stop` com exit 2 impede a parada e devolve o stderr ao Claude.
- Todo hook recebe `session_id`, `transcript_path`, `cwd` e `hook_event_name` no stdin. `$CLAUDE_PROJECT_DIR` = raiz do projeto.
- Statusline recebe `context_window.{used_percentage, context_window_size, current_usage}` e `rate_limits.{five_hour,seven_day}.used_percentage`. No CLI local, o percentual é medido contra a janela de auto-compactação.
- `.claude/CLAUDE.md` é memória de projeto; `@caminho` importa (relativo ao arquivo, até 4 níveis). `.claude/rules/*.md` com `paths:` carrega só ao tocar arquivos correspondentes.
- Skills: `.claude/skills/<nome>/SKILL.md`; só `description` fica no contexto até a skill ser invocada.
- Transcrição: `~/.claude/projects/<cwd com não-alfanuméricos → '-'>/<sessão>.jsonl`; cada resposta tem `message.usage` (input, cache_read, cache_creation, output).
- **Uma resposta da API ocupa várias linhas da transcrição** (uma por bloco de conteúdo) com o mesmo `message.id` e o mesmo `usage`: some por `message.id`, não por linha (somar linhas dobrava os números do `audit`). `usage.cache_creation.ephemeral_1h_input_tokens` separa a gravação de cache de 1 h (2× a entrada) da de 5 min (1,25×). Subagentes: `<sessão>/subagents/agent-*.jsonl` + `.meta.json` (formato do meta não conferido). *(2026-12-10)*
- Opus 5.5 nesta nuvem passou de 190 mil tokens de contexto sem compactar: a janela real é maior que 200 mil (valor exato não confirmado; o CPF calibra na 1ª compactação automática). *(2026-12-04)*
- A transcrição da nuvem não tem eventos de limite de uso (5h/7d). *(2026-12-04)*
- **Desperdício a evitar:** `grep` direto na transcrição `.jsonl` despeja entradas enormes (cada linha pode conter o prompt inteiro). Use `jq` com campos específicos e `cut -c1-300`. *(custou ~10 mil caracteres em 2026-12-04)*
- Sessão na nuvem: **apagar branch é bloqueado** (API `git/refs` → 403 do proxy; `git push --delete` → conexão encerrada), inclusive a da própria sessão. O usuário apaga no GitHub. *(2026-12-04)*
- Ambiente `Default` só é editável de dentro de uma sessão rodando nele: `switch_environment` (network_only) e depois `update_environment`. Ele não libera github.com por padrão. *(2026-12-04)*
- Pasta `minha-mente` do PC (Remote Control) não é oferecida a sessões na nuvem (motivo não informado; provável versão do app no Windows). *(2026-12-04)*
- Limite real de contexto (Opus/Haiku 5.5, janela 1M): compactação automática perto de 400 mil, pela configuração `/autocompact` do usuário; gravado em `KNOWN_MODELS` no cpf.mjs. *(2026-12-04)*
- **Squash de PRs saindo da mesma branch longa dá conflito a cada PR seguinte.** Resolver com `git merge -X ours origin/main` só quando a main não tem nada além do que a branch já tem; melhor: branch nova a partir da main para cada PR de acompanhamento. *(2026-12-04)*
- Notificações do bot da Vercel são grandes (~2–3 mil caracteres cada; 20 mil numa sessão). Com o PR só aguardando merge, mesclar ou parar de acompanhar logo reduz o ruído. *(2026-12-04)*

