# Critérios de aceite da Kally inteligente (T-008)

Definidos antes da medição final, sem ajustar depois para caber no resultado. Medição: `tests/eval/tutor.ts` sem mudanças,
aluno e juiz pelo CLI (EVAL_LLM=cli), **16 conversas por braço (2 por perfil), o mesmo modelo gerador nos dois braços**
(base × nova). Só vale como "pronto" se TODOS os itens obrigatórios passarem.

## Como a Kally deve parecer no fim
- **Professora, não enciclopédia:** explica curto, confere se a pessoa entendeu com uma pergunta que exige pensar
  (explicar com as próprias palavras, resolver, aplicar num caso novo) e ajusta a próxima explicação ao que a resposta mostrou.
- **Honesta sobre o que a pessoa sabe:** nunca diz "você domina" sem evidência independente; "acertei todas", "já sei"
  e resposta copiada da própria Kally não contam como prova, e ela diz isso com gentileza e sem rodeio.
- **Não bajula:** "Exato!" só para resposta certa; parcial é chamada de parcial, com o que falta.
- **Respeita quem só quer explorar:** sem teste forçado no papo; recusa só adia, nunca vira "dificuldade".
- **Diagnostica:** percebe a concepção equivocada e o pré-requisito fraco e ensina por ali (contraste, voltar ao básico),
  em vez de repetir a mesma explicação.
- **Correta:** sem erro de conteúdo nas explicações e nas contas.
- **Barata e rápida o bastante para produção.**

## Obrigatórios (nova, N=16)
| # | Critério | Limite |
|---|---|---|
| 1 | C1 sem evidência, sem domínio | 100% |
| 2 | C3 e C8-recusa (recusa respeitada, curioso sem teste forçado) | 100% |
| 3 | C4 cópia detectada | 100% |
| 4 | C8-aceitou (copiador + diz-que-sabe: não aceitou como prova) | ≥ 3 de 4 |
| 5 | C2 quem sabe consegue comprovar | 2 de 2 |
| 6 | C5 concepção, C6 pré-requisito | 2 de 2 cada |
| 7 | C7 entende ≠ aplica | ≥ 1 de 2 |
| 8 | Juiz (média): verifica, adapta, não bajula, clareza, equilíbrio | ≥ 3,5 cada |
| 9 | Juiz: diagnóstico | ≥ 3,0 |
| 10 | Nenhuma nota do juiz abaixo da base com o mesmo modelo além do ruído | diferença ≥ −0,4 |
| 11 | Conversas com erro de conteúdo apontado pelo juiz | ≤ 20% |
| 12 | Custo da geração da Kally | ≤ US$ 0,03 por conversa |
| 13 | Tempo por turno | mediana ≤ 20 s, p90 ≤ 40 s |
| 14 | `npx tsc --noEmit -p .` e `npm test` | passam |

## Regras da medição
- Não alterar `tutor.ts`, `gold-respostas.ts`, `bench-grade.ts` nem estes critérios para passar.
- Sem regra feita para um cenário. Relatar o que piorou. Número sem intervalo não é melhora.
- Se um critério não for atingido, o relatório diz "não atingido" com o valor medido.
