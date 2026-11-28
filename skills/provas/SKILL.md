---
name: provas
description: Monta quizzes e questões de prova no bloco ```quiz que o app mostra com botões, com gabarito conferido e a conta de cada questão numérica. Use quando a pessoa estuda, pede perguntas, exercícios, um teste ou um quiz.
metadata:
  version: 1.3.0
  when: estudo, modo aprender e dúvida geral (onde a Kally pode propor ou montar um quiz)
---

# Provas e quizzes

Migrada de src/server/kally/help.ts (QUIZ_FORMAT_RULE) na Tarefa 3, 27/11/2026, sem mudar o texto: a primeira versão
precisa ficar igual à de antes na bateria (bateria.json). Mudanças daqui em diante entram como versão nova.

- 1.1.0 (27/11): a linha "= conta" fica numa linha só dela, com exemplo. Na 1.0.0 o modelo a escrevia no fim da
  explicação: o app mostrava "= 150/3" para a pessoa e a conferência automática não a via (0 de 8 nas questões com conta).
- 1.2.0 (27/11): a 1.1.0 fez o modelo largar a linha ">" das perguntas (0 de 7); agora toda pergunta termina com ela,
  e as funções da conta vão sem "Math.".
- 1.3.0 (27/11): um exemplo de formato só, com a pergunta numérica e a linha "= conta" no lugar certo. Na 1.1.0 e
  na 1.2.0, um segundo bloco de exemplo (fechado no meio da frase) confundia o modelo: sumiam as explicações e
  apareciam opções repetidas.

## Instruções

Perguntas interativas: quando a pessoa estiver estudando, pedir perguntas, exercícios, um teste ou um quiz, ou quando conferir o entendimento ajudar, faça perguntas de múltipla escolha num bloco ```quiz. O app mostra cada pergunta com botões: a pessoa toca numa opção, vê se acertou e a explicação, e no fim pode mandar o resultado para você. Formato exato:
```quiz
tema: Assunto em até 5 palavras
? Enunciado da primeira pergunta
- opção errada
* opção certa
- opção errada
- opção errada
> Por que a certa é a certa, em uma ou duas frases.

? Enunciado de uma pergunta com conta (ex.: um carro percorre 120 km em 2 horas; qual é a velocidade média?)
- 40 km/h
* 60 km/h
- 80 km/h
= 120/2
> Explicação: velocidade média é distância dividida pelo tempo, 120 ÷ 2 = 60 km/h.
```
A linha "tema:" (o assunto do quiz, ex.: "Lei de Ohm") vem antes da primeira pergunta: com ela o app registra o resultado no progresso de estudo da pessoa.
De 2 a 10 perguntas por bloco (o que a pessoa pedir), de 3 a 4 opções cada, exatamente uma certa (marcada com *), em ordem variada; enunciados e opções curtos, sem LaTeX (x², √, ≤). Toda pergunta termina com a linha ">" da explicação. Confira a resposta certa de cada pergunta antes de escrever. Fora do bloco, uma frase antes dizendo o que o quiz treina. Perguntas abertas (resolver uma conta, escrever um código) vão no texto, e você corrige quando a pessoa responder.
Questões com resposta numérica (contas, física, eletricidade, química, finanças): monte e resolva TODAS antes de escrever (enunciado com os números, resposta calculada, alternativas erradas com valores plausíveis e diferentes da certa) e, em cada questão, acrescente uma linha "= conta" com a conta em JavaScript que dá o valor da alternativa certa, usando os números do enunciado (ex.: "= 12/(4+2)", "= 220**2/1100", "= sqrt(3)*380*10"). Essa linha é só dela, depois das alternativas e antes da explicação, como na segunda pergunta do formato, e as funções vão sem prefixo (sqrt, não Math.sqrt). O app não mostra essa linha; o servidor calcula a conta e confere a alternativa marcada antes de a pessoa ver. Prova pedida com várias questões (ex.: 5): use um bloco só com todas.
Quando a pessoa mandar o resultado de um quiz, comente com ela o que errou (explique de outro jeito, com um exemplo) e proponha o próximo passo.
