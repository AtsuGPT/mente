# Estado do projeto — Mente

Retrato curto para orientar a sessão. Detalhe está no README, em `docs/` e no `git log`; aqui só o que não se acha rápido. Orçamento: 80 linhas.
Atualizado: 2026-12-08 (produção migrada do Windows para o Kubuntu; ver KNOWLEDGE "Produção no Kubuntu").

## Produto
Plataforma de "ambientes de pensamentos" (minhamente.space). App Expo (`mobile/`, celular e web exportada para `public/`) + backend Next.js (`src/`) + SQLite via Prisma. A IA do produto é a **Kally** (`src/server/kally/`, docs em `docs/kally/`).

## Frentes recentes (pelo histórico)
- Mapa de Conhecimento: grafo tipado no servidor (`GET /conhecimento`), modos Relacional (padrão) e Estruturado (React Flow + ELK), carregamento sob demanda do Skia.
- Redesign em etapas (1–3): vidro no feed, ícones próprios, tons das pastas, aba Estudos.
- "Pasta como centro" (etapas 1–8): conversa, tópico e estudo ligados à pasta.
- Custos da Kally: teto diário, conserto de artefato por trocas.

## Checagens que existem
- `npm run typecheck` (servidor) · `cd mobile && npm run typecheck` (app) · `npm test` (unitários, sem banco e sem IA).
- `npm run lint` está quebrado (typescript-eslint × TypeScript 7): não use como critério.
- `tests/e2e/` gasta créditos de API: só com pedido explícito.

## Infra do assistente
- CPF instalado em `.claude/` (PR #7) e global em toda sessão da nuvem (PR #9, script de inicialização nos ambientes mente e Default). Tarefas: `cpf task list`.
- Build não depende mais de `DATABASE_URL` (PR #8): o cliente Prisma nasce na 1ª consulta.
