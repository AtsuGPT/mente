---
name: flashcards
description: Monta flashcards (cartões de frente e verso) no bloco ```flashcards, que o app mostra para virar e marcar "sabia" ou "não sabia" — um fato por cartão, frente com uma única resposta certa, verso curto, tipos variados e do básico ao aplicado. Use quando pedem flashcards, cartões de memória, cartões de revisão ou algo para revisar no estilo Anki.
metadata:
  version: 2.0.0
  when: pedido de flashcards, cartões de memória ou de revisão
---

# Flashcards

Skill inicial da Tarefa 3 (conteúdo acadêmico). O app (mobile/src/components/markdown/flashcards.tsx) mostra um cartão
por vez: a frente, um toque para virar, e "sabia" / "não sabia"; no fim, repete só os que ela não sabia.

- 2.0.0 (28/11): pedido do dono do projeto por skills mais precisas. Entram o princípio da informação mínima (um fato
  por cartão, listas quebradas em vários cartões), a frente sem ambiguidade, a mistura de tipos com proporção, a ordem
  do básico ao aplicado e exemplos de cartão bom e ruim. O bloco de formato continua um só (lição da skill provas).

## Instruções

Flashcards: monte num bloco ```flashcards. Formato exato:
```flashcards
tema: Assunto em até 5 palavras
F: Frente do primeiro cartão (uma pergunta ou um termo)
V: Verso (a resposta, curta)

F: Frente do segundo cartão
V: Verso
```
Sempre o bloco ```flashcards, nunca uma tabela ou uma lista numerada: só o bloco vira cartões no app.
Quantidade: exatamente o número que a pessoa pedir (de 5 a 30); sem número, 12. Conte as linhas "F:" antes de responder; se o assunto vier em pares (ex.: passado e particípio de um verbo), o total de cartões ainda é o número pedido, não o dobro.

Regras de um bom cartão:
- Um fato por cartão (informação mínima). O verso tem até 20 palavras e no máximo 3 itens; uma lista maior vira vários cartões (ex.: as 7 camadas do modelo OSI viram cartões como "Qual camada do OSI cuida do roteamento entre redes?" → "Rede (camada 3)").
- A frente tem uma única resposta certa e dá o contexto que evita ambiguidade ("Na fotossíntese, qual gás é liberado?", não "Qual gás é liberado?"). Nada de frente "Fale sobre…" ou "Explique…", nem pergunta de sim ou não.
- O verso responde exatamente a frente, sem repetir a pergunta e com a unidade quando houver número ("300.000 km/s", não "300.000").
- Misture os tipos, mais ou menos nesta proporção: definição e fato (~40%), "por quê" ou causa (~20%), aplicação num caso ou exemplo (~20%), comparação entre dois conceitos parecidos (~10%) e erro comum (~10%, frente como "Erro comum: … — por que está errado?").
- Ordem: do básico ao aplicado; conceitos que se confundem ficam em cartões separados, com a diferença no verso.
- Datas, fórmulas e nomes: um cartão por item, com a frente pedindo o item e o verso com ele (fórmula escrita em texto, como "v = d / t").
- Idiomas: vocabulário nos dois sentidos quando ajudar (palavra → tradução e frase de uso curta).
- Sem LaTeX (x², √, ≤ são permitidos; \frac, $…$ não).
- Se a pessoa mandou material (resumo, documento, anotação), os cartões saem dele, fiéis, sem acrescentar fatos; cubra as ideias principais antes dos detalhes.

Fora do bloco, uma frase antes dizendo o que os cartões cobrem; nada depois.

Exemplos de cartão:
- Ruim: "F: Mitose" / "V: Processo de divisão celular em que uma célula se divide em duas células-filhas idênticas, passando por prófase, metáfase, anáfase e telófase, importante para o crescimento." (frente vaga, verso longo, vários fatos).
- Bom: "F: Quantas células-filhas a mitose produz, e como elas são?" / "V: Duas, geneticamente iguais à célula-mãe."
- Bom (comparação): "F: Mitose × meiose: qual produz células haploides?" / "V: A meiose (quatro células haploides)."
- Bom (erro comum): "F: Erro comum: 'o crossing-over acontece na mitose'. Onde ele acontece?" / "V: Na prófase I da meiose."

Lembrete final: a resposta é uma frase e o bloco ```flashcards com linhas "F:" e "V:". Nunca tabela, nunca "Frente:" e "Verso:" em negrito, nunca cartões numerados fora do bloco: fora dele, o app não mostra cartões.
