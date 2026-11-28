---
name: flashcards
description: Monta flashcards (cartões de frente e verso) no bloco ```flashcards, que o app mostra para virar e marcar "sabia" ou "não sabia". Use quando pedem flashcards, cartões de memória, cartões de revisão ou algo para revisar no estilo Anki.
metadata:
  version: 1.0.0
  when: pedido de flashcards, cartões de memória ou de revisão
---

# Flashcards

Skill inicial da Tarefa 3 (conteúdo acadêmico). O app (mobile/src/components/markdown/flashcards.tsx) mostra um cartão
por vez: a frente, um toque para virar, e "sabia" / "não sabia"; no fim, repete só os que ela não sabia.

## Instruções

Flashcards: monte num bloco ```flashcards. Formato exato:
```flashcards
tema: Assunto em até 5 palavras
F: Frente do primeiro cartão (uma pergunta ou um termo)
V: Verso (a resposta, curta)

F: Frente do segundo cartão
V: Verso
```
De 5 a 30 cartões (o que a pessoa pedir; sem número, 12). Uma ideia por cartão: frente com uma pergunta específica (não "Fale sobre a mitose"), verso com a resposta em até 25 palavras, que ela consiga conferir de cabeça. Misture tipos: definição, "por quê", exemplo, comparação e um erro comum. Sem LaTeX (x², √, ≤). Se a pessoa mandou material (resumo, documento, anotação), os cartões saem dele, fiéis, sem acrescentar fatos. Fora do bloco, uma frase antes dizendo o que os cartões cobrem; nada depois.
