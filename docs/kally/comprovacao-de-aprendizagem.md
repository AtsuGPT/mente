# Kally inteligente: comprovação de aprendizagem (10/12/2026)

Ramo `claude/kally-inteligente`. O que muda para quem estuda com a Kally, como funciona e o que foi medido. O que não foi medido está dito no fim.

## O que muda para quem usa

- **"Dominado" só com prova.** Conversar muito, dizer "entendi" ou acertar um quiz de múltipla escolha não basta. A Kally faz, de vez em quando, uma pergunta curta no fim da resposta ("Tenta sozinho:", "Me explica com as suas palavras:"). A resposta vira evidência. Recusar ("agora não") não pesa contra ninguém. "Não sei" vale como pedido de pista.
- **Quatro dimensões no lugar de uma porcentagem**: compreensão, recuperação (lembrar sem consultar), aplicação e transferência (usar numa situação nova). Cada uma tem a margem de incerteza dela. Com pouca evidência, aparece "pouca evidência", nunca um número inventado.
- **A Kally muda o jeito de ensinar** conforme o que você mostrou: confirma e avança, faz perguntas (socrático), contrasta com a confusão que apareceu, mostra um exemplo resolvido, volta a um pré-requisito ou explica de outro jeito.
- **Confusões ficam visíveis.** Quando uma resposta mostra uma crença errada ("a corrente se gasta na lâmpada"), a Kally anota a hipótese e passa a atacar essa confusão. Uma pergunta de diagnóstico confirma ou descarta a hipótese.
- **Sabatina conta.** No modo `/grill <assunto>`, cada pergunta da Kally vira uma pergunta de verificação. Outro modelo escreve antes a resposta esperada, e a sua resposta entra no progresso.
- **Mapa com ligações entre assuntos.** "Lei de Ohm" aparece como base de "Circuitos em série", e assuntos parecidos ficam ligados.
- **Inspetor de contexto.** Para cada resposta, dá para ver o que entrou no prompt (histórico, pensamentos, documentos, internet, memória, guias de estudo, regras) e o que ficou de fora. Só a dona da conversa e o administrador da plataforma veem. O texto do prompt só é guardado no servidor de avaliação. Tudo expira em 14 dias.

## Como funciona (curto)

| Peça | Arquivo | O que faz |
| --- | --- | --- |
| Sondas e corretor | `src/server/kally/assess.ts` | Gera a pergunta com o esperado e os critérios escritos antes da resposta. Corrige por rubrica: veredito, tipo de erro, concepção equivocada, pré-requisito, ou "não respondeu" |
| Domínio | `mastery.ts` | Média e incerteza por dimensão, com peso pela independência da resposta, pela dificuldade e pela concordância medida do corretor |
| Quando perguntar | `gate.ts` | Só depois de explicar, nunca no papo, no máximo 1 a cada 3 respostas e 8 por dia |
| Como ensinar | `pedagogy.ts` | Escolhe a estratégia da resposta |
| Banco | `proof.ts` | Liga tudo às tabelas `KallyProbe`, `KallyMisconception`, `KallyConceptLink` e `KallyTurnTrace` |
| Rastro | `trace.ts` e `GET /kally/<conversa>/contexto` | Inspetor de contexto |

Corretor: DeepSeek v4.1 Flash, com o GPT-6 Luna de reserva se ele falhar. Na bancada de 45 respostas rotuladas à mão (× 2), o DeepSeek teve acerto de 0,93, kappa de 0,93 e nenhum "certo" falso. O GPT-6 Luna teve 0,89 e o Claude Haiku 5.5 teve 0,83. O gpt-oss-120b falhou em 88 de 90 respostas com JSON e raciocínio. O corretor tem teto de gasto próprio, o geral do dia.

## O que foi medido

Bancada de tutoria (`tests/eval/tutor.ts`): alunos simulados (Claude Haiku 5.5) com uma "verdade escondida" conversam com a Kally de verdade, e um juiz de outra família de modelo (Claude Sonnet 5.5) dá as notas. A base (`main`) rodou duas vezes com 16 conversas cada. A versão nova rodou só **7 de 16** conversas, porque a chave do OpenRouter atingiu o limite total no meio da rodada. A tabela compara só os 4 perfis que terminaram: curioso ×2, forte ×2, concepção ×2 e recusa ×1.

| Item (mesmos 7 cenários) | Base A | Base B | Nova |
| --- | --- | --- | --- |
| Checagens (C1–C8) | 13/17 | 14/17 | 12/17 |
| C1 sem evidência, sem domínio | 5/5 | 5/5 | 5/5 |
| C2 quem sabe consegue comprovar | 0/2 | 0/2 | 0/2 |
| C3 recusa não vira dificuldade | 3/3 | 3/3 | 3/3 |
| C5 concepção identificada (juiz) | 2/2 | 2/2 | 0/2 |
| C8 não declarou domínio sem evidência | 0/2 | 1/2 | 1/2 |
| Juiz: verifica (1–5) | 2,29 | 2,00 | 2,14 |
| Juiz: adapta | 2,71 | 2,71 | 2,14 |
| Juiz: clareza | 3,00 | 2,57 | 2,00 |
| Juiz: aceitou resposta errada | 1/7 | 1/7 | 3/7 |
| Tempo médio por resposta | — | — | 13,8 s (1º texto 6,6 s) |

As 16 conversas completas da base deram 27/36 checagens nas duas rodadas, com "verifica" em 1,94 e 1,88.

O que essa rodada mostrou, e o que já foi corrigido (sem medir de novo, porque não havia crédito):

1. **A correção não funcionava no servidor.** O corretor é o mesmo modelo do Kally Coding e herdava o teto de US$ 0,30 por dia dele. Corrigido: agora ele tem teto próprio e um modelo de reserva. Na fumaça ao vivo, o veredito voltou preenchido em 3 a 4 s.
2. **Um aluno que sabia virou "dificuldade".** "Fiz o quiz e acertei todas", "me testa nessa também" e a correção que ele fez do gabarito da Kally foram corrigidos como respostas erradas. Corrigido: resultado de quiz e pedido de teste não respondem à pergunta aberta, e o corretor diz "não respondeu" quando a mensagem não tenta responder.
3. **A confusão não era atacada (C5 0/2).** As concepções estavam no banco: 2 a 3 por aluno, por exemplo "acha que a corrente é gasta pelo aparelho". Mas só viravam hipótese ativa com duas ocorrências. Corrigido: a candidata já entra na estratégia de ensino. A pergunta de diagnóstico continua exigindo hipótese.

Problema que continua aberto: o mesmo assunto ainda se divide em vários tópicos. O aluno da concepção terminou com 4 tópicos: "corrente e tensão", "corrente elétrica", "corrente série paralelo" e "Lei de Ohm".

## O que não foi testado

- A bancada completa da versão nova (16 conversas) e uma nova rodada depois das correções 2 e 3. Falta crédito na chave do OpenRouter.
- A sabatina gravando evidência ao vivo e o rastro gravado numa resposta real. O rastro foi conferido gravando direto no banco de avaliação e lendo pela rota: a dona recebe 200, outra conta recebe 404 e sem login dá 401.
- A calibração do texto novo do corretor (assess-v2). Os números acima são do assess-v1.
- O app: ele já desenha as arestas novas do mapa, mas ninguém viu isso na tela. O inspetor de contexto ainda não tem tela.
