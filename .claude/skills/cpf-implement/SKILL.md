---
name: cpf-implement
description: Implementar ou alterar código no Mente (servidor Next.js em src/, app Expo em mobile/, Prisma, testes). Procedimento de mudança localizada, checagens reais do projeto e commit no estilo do repositório. Use sempre que for editar código de produto.
---
# cpf-implement

## Objetivo
Entregar a mudança pedida com o menor diff correto, verificada pelas checagens que existem, sem quebrar o resto.

## Quando usar
Qualquer edição de código do produto. Para bug sem causa conhecida, comece por `cpf-debugging`.

## Procedimento
1. **Localizar:** `grep -rn` pelo símbolo/rota/texto da UI. Ler só o trecho relevante. Mapa: regras em `src/server/`, rotas em `src/app/api/`, Kally em `src/server/kally/`, app em `mobile/src/`.
2. **Reaproveitar:** procurar helper/componente/tipo existente antes de criar. Seguir o padrão do arquivo vizinho.
3. **Editar** com Edit (trechos), mantendo comentários em português e o estilo local. Nada fora do escopo.
4. **Verificar** (regras em `.claude/rules/coding.md`): typecheck do lado tocado, `npm test` se mexeu em regra, teste novo para lógica pura. Mudança visual: ver rodando quando possível.
5. **Falhou?** Corrigir a causa, não silenciar (sem `any`, sem pular teste).
6. **Commit** por etapa coerente: `Área: efeito visível (detalhes)` em português; números reais se medir algo.
7. Tarefa registrada: `cpf task update <id> --done N --next ".."`.

## Ferramentas
Grep, Read (offset/limit), Edit, Bash (`npm run typecheck`, `npm test`), skill `run` para ver o app.

## Critérios de qualidade
- Diff mínimo e focado; checagens rodadas e o resultado relatado de verdade.
- Comportamento existente preservado; nenhum segredo ou caminho de máquina no código.
- O que não foi testado está dito na resposta.

## Evitar
- "Funciona" sem ter rodado. Reformatar arquivos. Abstrações para um uso só.
- Acrescentar erros novos no `npm run lint` (já há 11 erros e 2 avisos antigos).
- Rodar `tests/e2e` sem pedido (gasta créditos de API).
