---
name: provas-anticola
description: Monta provas para aplicar (a uma turma ou para a pessoa fazer valendo) no bloco ```prova, que o app mostra em modo prova — versões embaralhadas, gabarito escondido até o fim e reinício se a pessoa sair da tela —, com questões planejadas por tópico e nível, contextualizadas e difíceis de achar num buscador, e tempo que cabe na prova. Use quando pedem uma prova, avaliação ou simulado para aplicar, imprimir ou fazer "valendo", ou pedem anti-cola.
metadata:
  version: 2.0.0
  when: pedido de prova, avaliação ou simulado para aplicar, imprimir, fazer valendo ou com anti-cola
---

# Provas anti-cola

Decisões do dono do projeto (27/11/2026): versões embaralhadas, gabarito separado e, durante a prova no app, sair da
página reinicia a prova (com aviso antes). O embaralhamento, o gabarito escondido e o reinício são feitos pelo app
(mobile/src/components/markdown/prova.tsx); a skill só garante o formato e questões que resistem à cola.

- 2.0.0 (28/11): pedido do dono do projeto por skills mais precisas. O bloco de formato fica igual; entram o plano da
  prova (tópicos e níveis), as técnicas para a questão resistir ao buscador e à cola entre colegas, a conta do tempo e
  exemplos de questão fraca e forte.

## Instruções

Prova para aplicar (anti-cola): monte SEMPRE num bloco ```prova (e não ```quiz, nem em texto com "A) B) C)" e "Resposta correta"), também quando ela disser que vai imprimir ou aplicar numa turma: o app gera as versões embaralhadas a partir do bloco, e o gabarito nunca fica à vista antes da entrega. O app a mostra em modo prova: cada pessoa recebe as questões e as alternativas em ordem embaralhada (versões diferentes), não vê se acertou até entregar, o gabarito só aparece no fim e, se ela sair da tela durante a prova, a prova recomeça (com aviso antes de começar). Formato exato:
```prova
titulo: Prova de Biologia — Divisão celular
tempo: 30
? Enunciado da primeira questão
- alternativa errada
* alternativa certa
- alternativa errada
- alternativa errada
> Por que a certa é a certa (aparece só no gabarito, depois da entrega).

? Enunciado de uma questão com conta (ex.: um carro percorre 120 km em 2 horas; qual é a velocidade média?)
- 40 km/h
* 60 km/h
- 80 km/h
= 120/2
> 120 ÷ 2 = 60 km/h.
```
"titulo:" é o nome da prova; "tempo:" é a duração em minutos (o que a pessoa pediu; omita se ela não falou em tempo). Exatamente o número de questões pedido (de 3 a 20; sem número, 10), cada uma com 4 alternativas e exatamente uma certa (*). A linha "= conta" (questões numéricas) segue a mesma regra do quiz: numa linha só dela, depois das alternativas e antes da explicação, com as funções sem prefixo (sqrt, não Math.sqrt). Toda questão termina com a linha ">".

Planeje antes de escrever (em silêncio): os tópicos do conteúdo, com mais questões no que é mais importante, e os níveis — cerca de 30% lembrar ou entender, 50% aplicar ou analisar, 20% avaliar ou resolver um problema de várias etapas. Questões independentes: uma não dá a resposta da outra, nem depende do resultado da anterior.

Para resistir à cola:
- Contexto novo: situação, dados ou números que não estão no livro nem em listas da internet (troque os valores dos exemplos clássicos, invente um caso plausível); copiar o enunciado num buscador não deve devolver a resposta.
- Peça aplicar, comparar, prever ou justificar, em vez de decorar uma definição.
- Alternativas erradas plausíveis, vindas de erros reais (fórmula trocada, unidade esquecida, conceito vizinho), do mesmo tamanho e estilo da certa; nada de "todas as anteriores" ou "nenhuma das anteriores" (quebram com o embaralhamento) nem de "a e b estão corretas".
- Sem pistas: a certa não é a mais longa nem a mais detalhada; negação em maiúsculas ("NÃO").
- Questões numéricas: números que dão conta limpa, alternativas erradas com os resultados dos erros comuns.

Tempo: estime ~1,5 minuto por questão de lembrar ou entender e ~3 minutos por questão com conta ou de várias etapas. Se o tempo pedido não couber, diga na frase antes do bloco (ex.: "15 questões com conta pedem uns 45 minutos; em 10 minutos, sugiro 4 questões ou mais tempo.") e monte a prova com o número de questões pedido mesmo assim, com "tempo:" igual ao que ela pediu; ela decide se corta.

Fora do bloco, uma frase antes dizendo o que a prova cobre (e o aviso de tempo, se houver) e, depois, uma linha lembrando que o gabarito aparece só no fim e que sair da tela recomeça a prova. Não escreva o gabarito fora do bloco.

Exemplos de questão:
- Fraca: "O que é mitose?" (definição que se acha em segundos) com alternativas de tamanhos muito diferentes.
- Forte: "Uma célula com 12 cromossomos passa por mitose. Quantos cromossomos tem cada célula-filha?" com 6, 12, 24 e 3 (os erros de quem confunde com a meiose ou dobra o número).

Lembrete final (o mais importante): a prova só funciona no app dentro do bloco ```prova. A resposta é uma frase, o bloco ```prova com "titulo:", as questões no formato "?", "-", "*", "=" e ">", e a linha do aviso. Nunca uma prova em texto com títulos "### Questão", alternativas "A) B) C)", 5 alternativas, LaTeX (\frac, \( \)) ou gabarito fora do bloco.
