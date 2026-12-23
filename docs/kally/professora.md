# Professora: um modelo melhor só para ensinar (23/12/2026)

**Situação:** o código está pronto e desligado (`KALLY_TUTOR_MODEL` vazio). Nenhum dos modelos abaixo foi testado ensinando pela Kally.

## Por quê

Na medição de 10/12, a Kally cumpriu 9 de 14 critérios e teve erro de conteúdo em 5 de 16 conversas (31%; o limite é 20%). O maior ganho medido veio de trocar o modelo, não de mudar as instruções.

## Como funciona

- **Estudo** vai para a professora. O papo, o interpretador, o corretor e os consertos continuam nos modelos baratos.
- **Limite por pessoa:** cerca de R$ 30 de IA por mês. A conta inclui tudo o que o turno gastou, não só a resposta. Quem passa do limite continua conversando, com o modelo de estudo de antes, até o mês virar.
- **Teto do dia:** US$ 2 somando todas as pessoas, para proteger a conta do OpenRouter.
- **Falha:** se a professora não responde, o DeepSeek de hoje responde no lugar.
- **Verificador:** não roda nas respostas da professora, porque é um modelo mais fraco corrigindo um mais forte. Isso é uma suposição, ainda não foi medido.

## Quanto cabe em R$ 30 (estimativa)

Uma resposta de estudo manda cerca de 14,7 mil tokens. O número vem do tamanho do prompt do código atual: 47 mil caracteres, a 3,2 por token. Para a saída, a conta supõe 1.200 tokens com o raciocínio, mais US$ 0,001 das chamadas auxiliares. O câmbio é R$ 6 por dólar (5,68 em 22/12, mais 5,5% de taxa do OpenRouter).

| Modelo | Índice geral | US$ por milhão (entrada / saída) | R$ por resposta | Respostas por mês |
| --- | --- | --- | --- | --- |
| DeepSeek V4.1 Flash de outubro (hoje) | 31 | 0,098 / 0,294 | 0,02 | ~1.800 |
| DeepSeek V4.1 Flash de dezembro | 38 | 0,019 / 0,13 | 0,01 | ~3.400 |
| GPT-6.1 Terra | 47 | 1 / 5 | 0,13 | ~230 |
| Gemini Helium | 55 | 1,5 / 7,5 | 0,19 | ~155 |
| Claude Sonnet 5.6 | 59 | 2 / 10 | 0,25 | ~120 |

Preços e índice (Artificial Analysis) vêm da lista pública do OpenRouter em 23/12/2026. O índice é geral: não mede ensino nem português.

O critério 12 de `tests/eval/CRITERIOS.md` (até US$ 0,03 por conversa) foi escrito para modelos baratos. Terra, Helium e Sonnet não cabem nele; o limite por pessoa é o que vale para eles.

**Onde ainda dá para economizar:** só o primeiro quarto do prompt se repete igual entre os turnos e pode vir do cache. Com as regras fixas todas no começo, quase todo o prompt viria do cache, mas mudar a ordem pode mudar as respostas e precisa de bancada.

## Como comparar

Um site de teste por modelo, com o banco de avaliação, e contas separadas (`--offset`):

```bash
KALLY_TUTOR_MODEL=openai/gpt-6.1-terra KALLY_TUTOR_MAX_USD_PER_DAY=5 npx next start -p 3210   # os demais KALLY_* do site de teste
EVAL_LLM=cli npx tsx tests/eval/tutor.ts --base http://127.0.0.1:3210 --label terra --offset 300
npx tsx tests/eval/comparar.ts bench/resultados/tutor-*.json
```

Os quatro candidatos, com 8 conversas cada, devem gastar perto de US$ 6. O erro de conteúdo é classificado à mão. O juiz é um Claude Sonnet, então a nota do Sonnet como professora pode sair inflada.
