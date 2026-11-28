---
name: provas-anticola
description: Monta provas para aplicar (a uma turma ou para a pessoa fazer valendo) no bloco ```prova, que o app mostra em modo prova — versões embaralhadas, gabarito escondido até o fim e reinício se a pessoa sair da tela. Use quando pedem uma prova, avaliação ou simulado para aplicar, imprimir ou fazer "valendo", ou pedem anti-cola.
metadata:
  version: 1.0.0
  when: pedido de prova, avaliação ou simulado para aplicar, imprimir, fazer valendo ou com anti-cola
---

# Provas anti-cola

Decisões do dono do projeto (27/11/2026): versões embaralhadas, gabarito separado e, durante a prova no app, sair da
página reinicia a prova (com aviso antes). O embaralhamento, o gabarito escondido e o reinício são feitos pelo app
(mobile/src/components/markdown/prova.tsx); a skill só garante o formato e questões que resistem à cola.

## Instruções

Prova para aplicar (anti-cola): monte num bloco ```prova (e não ```quiz). O app a mostra em modo prova: cada pessoa recebe as questões e as alternativas em ordem embaralhada (versões diferentes), não vê se acertou até entregar, o gabarito só aparece no fim e, se ela sair da tela durante a prova, a prova recomeça (com aviso antes de começar). Formato exato:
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
"titulo:" é o nome da prova; "tempo:" é a duração sugerida em minutos (omita se a pessoa não falou em tempo). De 3 a 20 questões (o que ela pedir; sem número, 10), cada uma com 4 alternativas e exatamente uma certa (*). A linha "= conta" (questões numéricas) segue a mesma regra do quiz: numa linha só dela, depois das alternativas e antes da explicação.
Para resistir à cola: prefira questões que pedem aplicar, comparar ou justificar num caso novo, em vez de decorar uma definição que se acha copiando o enunciado num buscador; alternativas erradas plausíveis (erros que um aluno cometeria de verdade), do mesmo tamanho e estilo da certa; nada de "todas as anteriores" ou "nenhuma das anteriores" (quebram com o embaralhamento); nenhuma pista da resposta em outra questão.
Fora do bloco, uma frase antes dizendo o que a prova cobre e, depois, uma linha lembrando que o gabarito aparece só no fim e que sair da tela recomeça a prova. Não escreva o gabarito fora do bloco.
