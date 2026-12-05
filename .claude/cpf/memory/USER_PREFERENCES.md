# Preferências do usuário

Só padrões observados (com a evidência) ou ditos explicitamente. Uma ocorrência isolada vai para "Observar", não vira regra.
Atualize a linha existente em vez de duplicar. Orçamento: 60 linhas (`cpf doctor` confere).

## Confirmadas
- **Idioma:** português do Brasil em tudo (conversa, commits, docs, UI). *Evidência: todo o histórico e o pedido do CPF.*
- **Autonomia alta:** executar sem pedir confirmação para o que é rotineiro e reversível; perguntar só antes de algo destrutivo, externo ou irreversível. *Dito no pedido do CPF (regras 17).*
- **Trabalho grande em etapas nomeadas:** "Redesign, etapa 1/2/3", "Pasta como centro, etapas 1–8". Uma etapa = um commit coerente. *Histórico do Git.*
- **Commits:** `Área: efeito visível em linguagem simples (detalhes entre parênteses)`, sem prefixos convencionais (feat/fix). Números reais quando houver medida ("479 → 352 KB"). *Histórico do Git.*
- **Medir em vez de prometer:** quer métricas reais e estimativas marcadas como estimativas. *Pedido do CPF (itens 9 e 18).*
- **Economia de tokens sem perder qualidade:** cortar desperdício (releitura, repetição, saída grande), não profundidade. *Pedido do CPF.*
- **Privacidade no repositório público:** arquivos de assistentes eram mantidos fora do Git; o CPF foi versionado por escolha dele, sem dados pessoais. *Escolha em 2026-12-04.*

- **Merge só com pedido explícito:** cada merge veio de um pedido dele ("faz o merge do #N"). Não mesclar por conta própria; abrir o PR e perguntar. *PRs #7, #8, #9, #10, #11.*
- **Fechamento com pendências:** ao fim de cada bloco pergunta "mais alguma pendência?". Termine trabalhos relevantes com a lista do que falta e de quem depende. *2 vezes em 2026-12-04.*

## Observar (ainda não confirmadas)
- Documentação em linguagem de produto, explicando o efeito para quem usa (README e docs/kally).
