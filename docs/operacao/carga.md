# Teste de carga (100 pessoas)

Script: `scripts/operacao/carga.ts`, em Node puro, sem dependência nova. Roda **só** contra o servidor de teste: a build
de produção (`next build` em `.next-teste`, `next start -p 3057`) com uma **cópia** do banco de dev. Nunca contra o site
no ar (o script recusa `minhamente.space`).

```powershell
npx tsx scripts/operacao/carga.ts --url http://127.0.0.1:3057 --pessoas 100 --minutos 3 --escrita 10 --kally 20
```

- Leitura: cada pessoa abre a sessão, o feed, as pastas, um post, o mapa e a lista da Kally, com 1 a 5 s "lendo" entre os passos.
- Pico: as 100 pedem o feed ao mesmo tempo, 5 vezes.
- `--escrita N`: N rascunhos criados ao mesmo tempo (e apagados em seguida).
- `--kally N`: N perguntas à Kally ao mesmo tempo. Precisa da chave da API no `.env` e custa centavos.

O resultado vai para `logs/carga-*.json`.

## Resultado de 04/12/2026 (PC do Atsu, SQLite, build de produção)

| Fase | Pedidos | Erros | Mediana | p95 | p99 | Pior |
|---|---|---|---|---|---|---|
| Leitura, 100 pessoas por 3 min (31 pedidos/s) | 6.217 | 0 | 7–11 ms | 20–33 ms | 33–48 ms | 103 ms |
| Pico: 100 ao mesmo tempo, 5 rodadas (418 pedidos/s) | 500 | 0 | 164 ms | 232 ms | 255 ms | 290 ms |

Criar post ao mesmo tempo, no mesmo ambiente:

| Simultâneos | Erros | Mediana | Pior |
|---|---|---|---|
| 1 | 0 | 17 ms | 17 ms |
| 5 | 0 | 63 ms | 90 ms |
| 10 | 0 | 106 ms | 186 ms |
| 25 | 13 (52%) | 5,9 s | 6,1 s |
| 50 | 36 (72%) | 11,9 s | 18 s |
| 100 | 77 (77%) | 12 s | 29 s |

Apagar (escrita simples, sem transação) com até 23 ao mesmo tempo: nenhum erro, pior caso 422 ms.

### O que isso quer dizer

- **Ler aguenta com folga.** 100 pessoas usando o app é pouco para o servidor: a mediana fica abaixo de 15 ms. Nem o
  pior momento (todas ao mesmo tempo) passa de 0,3 s.
- **Escrever tem um teto.** Criar post usa uma transação interativa (`createPost` em `src/server/posts.ts`: lê o
  contador e depois grava). O SQLite deixa uma escrita por vez, e o Prisma desiste depois de esperar alguns segundos
  ("Unable to start a transaction in the given time", "Socket timeout"). Até 10 ao mesmo tempo, tudo bem; acima de ~20,
  metade falha. Com 100 pessoas, 20 criando post **no mesmo segundo** é raro, mas pode acontecer numa aula, com todo mundo
  salvando a resposta de uma vez. O artefato (número da versão) segue o mesmo padrão e deve ter o mesmo teto.
- **Encaminhado para a Tarefa 7** (camada de banco, que esta tarefa não pode mexer): o Postgres resolve as escritas
  simultâneas. Até a troca, dá para aliviar com um incremento atômico do contador, sem transação interativa, ou
  com `maxWait`/`timeout` maiores na transação. Depois da troca, este teste mede de novo (`--escrita 25`).
- **Kally:** não medida aqui. O `.env` de dev não tem a chave da API, e as 20 perguntas falharam na hora, com uma
  mensagem clara. As 20 falhas foram para o registro de erros com uma assinatura só, como devia. Para medir, rodar
  `--kally 20` com a chave no `.env` de teste (decisão do Atsu, custa uns centavos).
- **Não testado:** o caminho pela internet (o túnel da Cloudflare) e a máquina mais cheia que a produção estará (Docker,
  SearXNG, Expo). O teste rodou no mesmo PC, então a CPU já era dividida.
- Achado à parte: o banco de dev não tem os contadores de post (`PostCounter` vazio), e criar post nele falha com
  "endereço já existe". Na produção os contadores estão certos (conferido numa cópia do backup).

## O que aprender aqui

- **Ritmo de gente versus pico.** 100 pessoas não são 100 pedidos por segundo: com o tempo de leitura, deram 31 por
  segundo. Os dois testes respondem perguntas diferentes: o primeiro, "aguenta o uso normal?"; o segundo, "o que
  acontece no pior segundo?".
- **Mediana, p95 e p99.** A média esconde os lentos. O p99 é "1 em cada 100 pedidos é mais lento que isto": com 100
  pessoas, alguém sempre cai nele.
- **Ler é barato, escrever disputa.** O SQLite lê em paralelo, mas grava em fila. A leitura não mostrou nada; o problema
  só apareceu quando o teste passou a escrever ao mesmo tempo. Um teste de carga que só lê dá uma falsa sensação de segurança.
- **Separar "o servidor não aguentou" de "o teste pediu errado".** Os primeiros erros eram do teste: o banco de dev sem
  contador. Por isso o script mostra a primeira recusa de cada rota: um 422 com motivo é diferente de um 500 por tempo.
