---
name: cpf-debugging
description: Diagnosticar e corrigir bugs no Mente (erro, comportamento errado, regressão, tela preta, resposta errada da Kally, teste falhando). Reproduzir, isolar a causa, corrigir na origem e provar a correção. Use quando a causa ainda não é conhecida.
---
# cpf-debugging

## Objetivo
Achar a causa real com o mínimo de leitura e provar que a correção resolve sem regressão.

## Quando usar
Bug relatado, teste falhando, comportamento inesperado. Se a causa já é óbvia, vá direto para `cpf-implement`.

## Procedimento
1. **Esperado × observado** em uma frase cada; condição que dispara (tela, dados, plataforma web/celular).
2. **Já visto?** `grep -n` em `memory/KNOWLEDGE.md` e `git log --oneline | grep -i <sintoma>`: o histórico tem consertos parecidos (ex.: "Mapa relacional: não fica mais preto…").
3. **Reproduzir** do jeito mais barato: teste unitário em `tests/`, script `tsx`, ou chamada à rota. Sem reprodução, declare a hipótese como hipótese.
4. **Isolar:** seguir o dado do ponto de entrada até a falha; bissecção (`git bisect` ou comentar metades) se for regressão.
5. **Corrigir na origem**, não no sintoma. Acrescentar teste que falhava antes e passa depois quando a lógica for testável.
6. **Validar** com as checagens de `.claude/rules/coding.md`.
7. Causa que custou para achar → uma linha em `memory/KNOWLEDGE.md`.

## Ferramentas
Grep, Read com offset/limit, Bash (`npm test`, `npx tsx`), `git log -S`/`git bisect`, Playwright para UI.

## Critérios de qualidade
- Causa explicada em 1–3 frases com o arquivo:linha.
- Prova: teste/reprodução que passa agora; checagens verdes.

## Evitar
- Mudar várias coisas de uma vez sem saber qual resolveu.
- `try/catch` que engole o erro, timeouts aumentados "para ver se passa".
- Repetir a mesma tentativa: depois de 2 falhas iguais, mude de hipótese e registre o que foi tentado.
