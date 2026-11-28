# Kally tutora — estimativa antes de construir (Tarefa 3, skills futuras)

Pedido do dono do projeto (27/11/2026): uma Kally que acompanha a pessoa enquanto ela navega, resolve com ela os quizzes
e provas, ensina e orienta num chat aberto quando ela pergunta. Antes de construir, estimar se não fica caro demais.

## Dois jeitos de acompanhar a navegação

| | Navegador no servidor (Playwright) | Extensão no navegador da pessoa |
| --- | --- | --- |
| Como funciona | o servidor abre um navegador para cada pessoa e transmite a tela para ela | a pessoa navega no navegador dela; a extensão manda à Kally o texto da página quando ela pergunta |
| Custo fixo | um navegador por pessoa conectada (centenas de MB de memória cada); não cabe no PC de hoje e cresce com cada usuário | quase zero: roda no computador da pessoa |
| Login nos sites (Moodle, AVA da escola) | a pessoa teria de entrar nos sites dentro do nosso navegador: risco de segurança e de privacidade alto | ela já está logada no navegador dela; a Kally só vê a página que ela escolher mandar |
| Celular | precisa de transmissão de vídeo | extensão não existe no celular; no app, compartilhar a página com a Kally |

**Recomendação:** extensão (computador) e "compartilhar com a Kally" (celular), com a Kally respondendo sob demanda.
O navegador no servidor só faria sentido para automações da própria Kally, não para acompanhar a pessoa.

## Custo por uso (modelos e preços do catálogo do LPF, OpenRouter, 27/11/2026)

Uma pergunta sobre a página que ela está vendo: o texto da página (~2 a 6 mil tokens) + o histórico + a resposta (~600 tokens).

| Modelo | Entrada / saída (US$ por milhão) | Uma pergunta | 100 perguntas por dia | Por mês |
| --- | --- | --- | --- | --- |
| GPT-OSS 20B (Kally 1.5) | 0,03 / 0,13 | ~US$ 0,0003 | ~US$ 0,03 | ~US$ 0,90 |
| GPT-OSS 120B (Kally 32) | 0,05 / 0,25 | ~US$ 0,0005 | ~US$ 0,05 | ~US$ 1,50 |
| Claude Haiku 5.5, com imagem da tela | 0,10 / 0,50 | ~US$ 0,001 | ~US$ 0,10 | ~US$ 3,00 |

"Acompanhar" de forma ativa (a Kally lê cada página nova, sem a pessoa perguntar) multiplica isso pelo número de páginas:
200 páginas por dia no 20B dão ~US$ 0,06 por dia. Por isso, o modo ativo deveria ser opcional e só nos sites de estudo
que a pessoa marcar.

Os valores de memória e de servidor do Playwright são ordem de grandeza, não medidos; os de API vêm dos preços do
catálogo e dos tokens típicos do registro de desempenho (~2.500 de entrada e ~260 de saída por pedido hoje).

## Um limite que vale decidir antes

Resolver junto com a pessoa os quizzes de treino é ensinar. Resolver por ela uma prova ou um quiz que vale nota é fazer
a prova por ela — o contrário das medidas anti-cola desta mesma tarefa e, em geral, contra as regras da escola e da
plataforma. Proposta: em prova que vale nota, a tutora explica o conteúdo, faz perguntas e dá pistas (como o modo
sabatina), mas não marca a alternativa; nos exercícios de treino, resolve passo a passo com ela.

## Próximo passo, se aprovado

1. "Compartilhar com a Kally" no app (página ou captura de tela) — reaproveita a leitura de anexos e de imagens.
2. Extensão para Chrome com o chat da Kally ao lado, sob demanda.
3. Só então medir o modo ativo com alguns sites de estudo marcados.
