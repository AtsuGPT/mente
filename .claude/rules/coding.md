---
paths:
  - "src/**"
  - "mobile/src/**"
  - "tests/**"
  - "prisma/**"
  - "scripts/**"
---
# Padrões de código do Mente (carrega só ao tocar estes caminhos)

- TypeScript estrito nos dois lados. Servidor em `src/server/` (regras), `src/app/api/` (rotas finas). App em `mobile/src/`.
- Reaproveite antes de criar: procure helper, componente ou tipo existente (`grep -rn`) antes de abstrair. Nada de abstração sem segundo uso.
- Edite localizado; preserve comportamentos existentes; não reformate arquivos inteiros.
- Comentários e nomes no estilo do arquivo (o projeto comenta em português).
- Prisma: mudança de schema só com motivo registrado em DECISIONS; nunca rode nada contra o banco de produção.
- Segredos só em `.env` (fora do Git). `.env.example` documenta.

## Checagem obrigatória antes de dizer "pronto"
1. `npm run typecheck` se tocou `src/`, `tests/` ou `prisma/`.
2. `cd mobile && npm run typecheck` se tocou `mobile/`.
3. `npm test` se tocou regra de servidor; acrescente teste em `tests/*.test.ts` para lógica nova pura.
4. Mudança visual: rode e veja (skill `run`/Playwright) quando der; senão diga que não foi visto.
Atalho: `node .claude/cpf/scripts/cpf.mjs check` roda as checagens acima (config `checks`) e reaproveita o "passou" quando os arquivos não mudaram.
5. Sem `node_modules`? Instale (`npm ci`) ou declare que a checagem não rodou. Nunca afirme que passou sem rodar.
