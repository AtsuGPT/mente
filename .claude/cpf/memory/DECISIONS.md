# Decisões

Formato: `### AAAA-MM-DD — título` + Contexto / Decisão / Motivo (2–4 linhas). Busque com `grep -n`, não leia inteiro.
Decisão revista: marque a antiga como **Substituída por** em vez de apagar. Orçamento: 150 linhas (consolide as antigas).

### 2026-12-04 — CPF versionado no repositório público
Contexto: `.gitignore` excluía `.claude/` e `CLAUDE.md`; sessões na nuvem apagam tudo que não está no Git.
Decisão: versionar só `.claude/CLAUDE.md`, `settings.json`, `rules/`, `skills/cpf-*` e `cpf/` (exceções estreitas no `.gitignore`); `cpf/.state/` fica local.
Motivo: continuidade entre sessões; escolha do usuário. Consequência: nada pessoal nesses arquivos.

### 2026-12-04 — CPF em Node sem dependências
Decisão: CLI e hooks em `cpf.mjs` (Node puro). Motivo: Node é obrigatório no projeto e roda igual no Linux da nuvem e no Windows local; Python varia de nome (python/py/python3).

### 2026-12-04 — Métricas de contexto: oficial primeiro, estimativa marcada (**complementada** pela calibração abaixo)
Decisão: statusline (`context_window.used_percentage`, `rate_limits`) grava `.state/statusline.json`; sem ela, tokens reais da última resposta na transcrição ÷ janela de `config.json` (200k), marcado "estimado".
Motivo: não inventar métrica; a statusline não roda na interface web/nuvem.

### 2026-12-04 — Padrões de código como `.claude/rules/` com `paths`
Decisão: regras de código carregam só ao tocar `src/`, `mobile/src/`, `tests/`, `prisma/`. Motivo: contexto sob demanda nativo, núcleo menor.

### 2026-12-04 — Sem skills que dupliquem as nativas
Decisão: revisão usa `/code-review` e `/security-review`; o CPF não cria `cpf-review`. Motivo: evitar redundância.

### 2026-12-04 — 100% do contexto = ponto da compactação automática, medido
Decisão: calibrar por modelo quando a compactação automática dispara (e pela statusline), gravando em `calibration.json` versionado. Motivo: único dado real de limite acessível na nuvem; mesma base da statusline oficial.

### 2026-12-04 — CPF global via script de inicialização dos ambientes
Decisão: motor em `~/.claude`, instalado a cada sessão na nuvem pelo setup script, que clona este repositório público e roda `install-global`; dados por projeto em `<repo>/.claude/cpf/`. Motivo: `~/.claude` é efêmero na nuvem; o repositório público dispensa credencial; projetos não compartilham memória.

