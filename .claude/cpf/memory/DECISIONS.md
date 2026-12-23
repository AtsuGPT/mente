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


### 2026-12-10 — Kally: aprendizagem por evidência, no Postgres que já existe (T-008)
Decisão: o tópico de estudo (KallyLearningTopic) vira o "conceito" (mais vetor, estágio, dimensões e estabilidade) e o evento (KallyLearningEvent) vira a evidência (tipo de sonda, dimensão, independência, nota, correção). Tabelas novas, só aditivas: KallyProbe (pergunta de verificação em aberto), KallyMisconception (hipóteses de concepção equivocada), KallyConceptLink (pré-requisito/relacionado/parte de, com origem e confiança) e KallyTurnTrace (inspetor de contexto, com prazo de expiração). Motivo: grafo de poucos níveis cabe em tabela de arestas e consulta recursiva no Postgres; banco de grafos seria infraestrutura nova sem ganho medido. A coluna antiga `mastery` continua (derivada) para o mapa e o app não quebrarem.
Decisão: identidade do conceito em duas etapas — vetor do título seleciona candidatos (cosseno ≥ 0,66) e um modelo decide a relação. Motivo: medido em 25 pares, o cosseno sozinho não separa "juros compostos × juros simples" (0,913) nem "corrente × tensão" (0,903) de pares que são o mesmo assunto (0,708–0,968).

### 2026-12-10 — Segurança: versão de sessão no User e fim da leitura de privados pelo admin
Decisão: coluna `User.sessionVersion` (Int, padrão 0), que vai no token do app (`sv`); "sair" soma 1 e invalida todos os tokens da pessoa. Motivo: o token valia 30 dias e não tinha como ser revogado; tokens antigos, sem `sv`, valem como versão 0, então ninguém é desconectado pela mudança.
Decisão: o dev da plataforma (admin do .env) deixa de ler ambientes fechados, pensamentos privados e conversas de outras pessoas. Motivo: com só a senha do admin, alguém lia os pensamentos de todo mundo; o admin continua com tudo o que é dele e com as ferramentas da plataforma.

### 2026-12-23 — Kally: modelo melhor só no estudo, com limite de IA por pessoa
Decisão do usuário: modelo barato tem teto de qualidade; aceita cerca de R$ 30 de IA por pessoa por mês no plano mais barato (só IA, não é o preço do plano, que está em aberto). Kally apresentável vem antes do teste do app com pessoas.
Implementação: `KALLY_TUTOR_MODEL` (desligado por padrão) nas respostas de estudo; tabela `KallyPersonSpend` (pessoa × mês) para o limite sobreviver a reinício e valer entre instâncias. Modelo a escolher pela bancada: `docs/kally/professora.md`.
