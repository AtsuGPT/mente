# Operação: backup, restauração e monitor (Tarefa 10)

Serve para abrir a lista de espera sabendo quando algo quebra e conseguindo voltar atrás. Também nesta pasta: o [plano de incidente](plano-de-incidente.md)
e o [teste de carga](carga.md). O código fica em `scripts/operacao/`
e a rota de saúde em `src/app/api/saude/route.ts`. A configuração com os segredos fica **fora** do repositório, em
`C:\Users\satan\minha-mente-servicos\operacao.json`.

| Tarefa agendada | Quando | O que faz |
|---|---|---|
| Minha Mente - backup | todo dia às 03:00 (ou assim que o PC ligar) | cópia consistente do banco, ficha com as contagens, cópia cifrada no OneDrive, retenção 7/4/3 |
| Minha Mente - teste de restauração | domingo às 04:00 | restaura o backup local e o do OneDrive numa pasta temporária e confere as contagens |
| Minha Mente - monitor | a cada 5 minutos | site (local e pela internet), banco, Kally, erros, gasto, disco, backup e teste; avisa pelo ntfy |

Os registros ficam em `C:\Users\satan\minha-mente-logs\operacao.log`, e o estado em `backup.json`, `restauracao.json` e
`monitor-estado.json` na mesma pasta. Os backups locais ficam em `C:\Users\satan\minha-mente-backups\` e os cifrados em
`OneDrive\Minha Mente - backups\`. O `publicar.ps1` continua com os backups dele (`mente.db.backup-*-publicar`), que
são independentes destes.

## Instalar (uma vez, depois do merge no main)

1. Rodar `scripts\operacao\registrar-tarefas.ps1`, de preferência como administrador. Como administrador, as tarefas rodam
   sem janela e mesmo com a tela bloqueada. O script cria o `operacao.json`, registra as três tarefas e roda um backup, o
   teste de restauração e um aviso de teste.
2. No celular, instalar o app **ntfy** e assinar o tópico que o script mostrar.
3. Guardar no gerenciador de senhas a **chave** que o script mostrar. Sem ela, a cópia do OneDrive não abre. Se o PC
   morrer, ela é a única coisa de que você precisa, além do OneDrive.
4. Acrescentar ao `.env` do site a linha `SAUDE_TOKEN=...` que o script mostrar e publicar. Ela libera o gasto do dia para
   o monitor; sem ela, o monitor confere todo o resto, menos o gasto.

## Quando chega um aviso

| Aviso | O que olhar |
|---|---|
| o site não responde | `minha-mente-logs\site.log`; rodar `iniciar-tudo.ps1`, que liga o que estiver desligado |
| o site não abre pelo endereço minhamente.space | o local está bem e o túnel não: o processo `cloudflared` caiu |
| a Kally está errando muito | o aviso traz os erros; normalmente o OpenRouter está fora ou a chave venceu (`logs\kally-perf.jsonl`) |
| muitos erros no site ou no app | o aviso traz os dois erros mais frequentes; o resumo completo sai com `cli.ts erros` (abaixo) |
| gasto perto do teto | só informa: no teto, o próprio site tira o modelo até o dia seguinte |
| disco quase cheio | apagar builds velhos (`.next-*` que não está no ar) e logs grandes; com o disco cheio, o banco para de gravar |
| backup falhou ou está atrasado | `operacao.log`; o PC ficou desligado? o OneDrive está rodando? |
| teste de restauração falhou | **não apagar nada**: o aviso diz o que não bateu; rodar um backup novo à mão e repetir o teste |

Rodar qualquer peça à mão, de dentro do checkout do site:

```powershell
C:\Users\satan\node_modules\node\bin\node.exe node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts monitor
```

(`backup`, `restauracao` e `teste-aviso` funcionam do mesmo jeito.)

## Registro de erros (próprio, sem serviço externo)

Fica em `logs/erros.jsonl`, uma linha por erro. Passando de 5 MB, o arquivo vira `erros.1.jsonl`, e o `.1` anterior é apagado.

- **Servidor:** o `src/instrumentation.ts` recebe do Next todo erro sem tratamento (páginas, rotas, ações). As falhas que
  o código já trata ("tente de novo") entram por `registrarFalha()` nos pontos que importam: resposta da Kally, artefatos e
  indexação de documentos.
- **App:** a tela que quebra mostra "Algo deu errado nesta tela", com o botão de tentar de novo, em vez de fechar o app.
  O erro vai para `/api/mobile/erros`. Erros soltos (fora de uma tela) também vão, pelo `ErrorUtils` no celular e pelos
  eventos da janela na web.
- **Privacidade:** grava o erro, o lugar (a rota do arquivo ou os segmentos da tela, nunca os valores), a plataforma e a
  versão. Não grava conta, IP ou texto digitado. E-mails, tokens, chaves e números longos viram marcadores antes de gravar.
  Na App Store, isso se declara como **Diagnóstico › Dados de falha, não ligado à identidade**.
- **Limites:** 60 gravações por minuto no servidor; 20 por aparelho a cada 10 minutos na rota do app; 10 por abertura do app.
- **Ler:** `cli.ts erros 24` agrupa pelo "mesmo erro" (a assinatura) e mostra quantas vezes, onde e quando foi a última.
  O painel do administrador, que o Atsu faz depois, pode ler o mesmo arquivo pela função `agrupar()` de `erros-resumo.ts`.

## Voltar atrás: restaurar o banco de produção

Tudo o que foi gravado depois do backup escolhido se perde. Use o mais recente que estiver bom (o backup do `publicar.ps1`
pode ser mais novo que o das 03:00).

1. Parar o site: encerrar o `node` que escuta a porta 3000 (o `Stop-Site` do `publicar.ps1` faz isso).
2. Guardar o banco atual, mesmo estragado: copiar `C:\Users\satan\mente.db` para `mente.db.antes-de-restaurar-AAAAMMDD`.
3. Pegar o backup:
   - local: copiar `minha-mente-backups\mente-AAAAMMDD-HHMM.db` por cima de `C:\Users\satan\mente.db`;
   - do OneDrive (PC novo ou disco perdido):
     ```powershell
     $env:MM_BACKUP_CHAVE = "<a chave do gerenciador de senhas>"
     ```
     ```powershell
     node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts decifrar "<arquivo>.db.cifrado" C:\Users\satan\mente.db
     ```
     Depois, conferir o SHA-256 (`Get-FileHash`) com o da ficha `.json` ao lado.
4. Ligar o site (`iniciar-tudo.ps1`) e abrir `http://127.0.0.1:3000/api/saude`, que deve responder `"ok":true`.

## Depois do Postgres (Tarefa 7)

O motor do backup sai do `DATABASE_URL`. Com `postgres://`, o backup passa a usar `pg_dump --format=custom`, e o teste
restaura num banco descartável (`CREATE DATABASE` + `pg_restore`, apagado no fim). Os parâmetros que só o Prisma entende
(`?schema=public` e outros) são tirados da URL antes. Esse caminho foi ensaiado em 04/12 num contêiner descartável da
imagem da Tarefa 7 (Postgres 17 + pgvector): backup, cópia cifrada e as duas restaurações bateram.

- Ferramentas: `pg_dump`, `pg_restore` e `psql` de versão igual ou mais nova que a do servidor. As do Postgres 18 já
  instalado no PC servem: ponha `"pgBin": "C:/Program Files/PostgreSQL/18/bin"` no `operacao.json`.
- O usuário do `DATABASE_URL` precisa poder criar e apagar bancos (só para o teste de restauração).
- Na troca, rode `backup` e `restauracao` à mão uma vez antes de deixar só com a tarefa agendada.

## Regras da App Store que valem para as próximas partes

Diretrizes de revisão da Apple (developer.apple.com/app-store/review/guidelines):

- **1.2, conteúdo entre pessoas:** filtro do que é publicado, botão de denunciar com resposta rápida, bloquear quem abusa e
  um contato publicado. Feito em `src/server/moderacao.ts` (veja "Moderação" abaixo).
- **5.1.1(v):** quem cria conta no app precisa conseguir **apagar a conta dentro do app**. Feito (veja abaixo).
- **5.1.2(i):** dizer com clareza quando dados pessoais vão para um serviço de IA de terceiros (a Kally usa o OpenRouter) e
  pedir permissão explícita antes. Feito (veja abaixo).
- **5.1.1(i):** link para a política de privacidade dentro do app e na ficha da loja. Fica com a Tarefa 5 (termos e LGPD).
- **Rótulo de privacidade:** os erros que o app envia ao servidor precisam ser declarados como "Diagnóstico › Dados de
  falha", não ligados à identidade. Por isso o registro não leva conta, IP, texto das pessoas nem e-mail.

## Apagar a conta e permissão da IA (App Store 5.1.1(v) e 5.1.2(i))

**Apagar a conta.** Em Conta › "Apagar minha conta". A folha diz o que some e pede a senha de novo (um celular
destravado na mão de outra pessoa não basta). Rota `POST /api/mobile/me/apagar`, lógica em `src/server/conta.ts`:

- Some: a conta, as participações, os pensamentos e artefatos que a pessoa criou, as conversas, memórias e progresso
  da Kally, a base de documentos, o perfil "Como a Kally te conhece", os favoritos, os trechos indexados para a busca e
  os arquivos gerados que ainda estavam para baixar (`logs/kally-arquivos`).
- Os ambientes que ela criou: se só ela participa, somem com tudo; se há outras pessoas, passam para a de papel mais alto
  e, no empate, a que entrou primeiro (`destinoDosAmbientes`, testada em `tests/conta.test.ts`).
- Ficam, sem o nome dela: as versões que ela escreveu em artefatos de outras pessoas e os convites que criou.
- Tudo numa transação só. Senha errada: 403 (o app trata 401 como sessão expirada e desconectaria a pessoa), com limite
  de 5 tentativas a cada 15 minutos por conta.
- As contas do `.env` (administrador e leitor do site) não se apagam pelo app; o botão nem aparece para elas.
- **Backups:** a conta apagada continua nos backups até eles saírem da retenção (no máximo 3 meses). Isso é normal e a
  LGPD aceita, mas restaurar um backup traz a conta de volta: depois de uma restauração, apagar de novo quem tinha pedido.

**Permissão da IA.** Antes do primeiro envio à Kally (pergunta, anexo, salvar a conversa, resumo de um pensamento), o
app mostra um aviso: o que vai, para quem (OpenRouter, nos EUA, e os provedores dos modelos) e que sem permissão nada
sai. "Permitir" ou "Agora não". A resposta fica no aparelho, por conta, e muda em Conta › "Kally e IA de outras
empresas". Código em `mobile/src/lib/consentimento-ia.ts`.

- O servidor também confere: as rotas que mandam dados à IA (`kally` POST, `kally/anexo`, `kally/salvar`) recusam com
  **428** sem o cabeçalho `x-consentimento-ia: 1` (`src/app/api/mobile/_lib/consentimento.ts`). Um app antigo ou um
  caminho esquecido não manda nada sem a permissão. Os scripts de teste (`tests/e2e/*.mjs`, `carga.ts`) mandam o cabeçalho.
- A rota do resumo de um pensamento (`/api/thoughts/[slug]/insight`) é do site também e não tem a trava no servidor; no
  app, ela passa pelo mesmo aviso.
- Mudou o provedor, o país ou o uso? Suba a versão nos dois arquivos (app e servidor): todo mundo é perguntado de novo.
- Quando a Tarefa 7 abrir o schema, vale guardar a permissão também no banco (quando e qual versão), como prova.
- Na ficha da App Store, declarar os dados enviados à IA (conteúdo do usuário, ligado à conta) no rótulo de privacidade.

## Moderação (App Store 1.2)

- **Filtro:** ao salvar um pensamento, `conteudoBarrado()` (`src/server/filtro-conteudo.ts`) recusa ofensas graves da
  lista, por palavra inteira e sem acento. `MODERACAO_TERMOS_EXTRA` acrescenta termos sem mexer no código.
- **Denunciar:** no pensamento, "Denunciar ou bloquear". O pensamento some na hora para quem denunciou, e o aviso vai
  pelo ntfy (`MODERACAO_NTFY_TOPICO`). A fila fica em Conta › Denúncias, só para a conta de administrador do `.env`:
  "Ocultar" volta o pensamento a rascunho (o autor ainda vê) e fecha as denúncias dele; "Manter" fecha só aquela.
  A Apple espera resposta em até 24 h.
- **Bloquear:** some tudo o que a conta bloqueada escreveu, em todos os ambientes, só para quem bloqueou
  (`hiddenAuthorIds` no escopo). Desbloquear em Conta › Pessoas bloqueadas.
- **Contato:** `EXPO_PUBLIC_CONTATO_EMAIL` no build do app mostra Conta › "Fale com a gente".
- Denúncias e bloqueios somem com a conta (cascata em `Report` e `Block`).

## O que aprender aqui

- **Um backup só vale depois de restaurado.** Um arquivo que existe pode estar cortado, corrompido ou sem uma tabela
  nova. O teste abre uma cópia, confere a impressão digital e as contagens e procura as tabelas do `schema.prisma`
  (`restauracao.ts`). A alternativa, ver se o arquivo existe e tem tamanho, deixa passar justamente as falhas que doem.
- **Cópia consistente com o site no ar.** Copiar o `mente.db` com `copy` no meio de uma gravação pode pegar metade da
  transação. O `VACUUM INTO` lê tudo dentro de uma transação só (`banco.ts`), e o arquivo nasce `.parcial` e só ganha o
  nome final quando está pronto: um backup interrompido nunca parece completo.
- **Cifrar o que sai do PC.** O banco tem dados pessoais (LGPD); no OneDrive ele só existe cifrado com AES-256-GCM
  (`cifra.ts`). O GCM, além de esconder, detecta qualquer byte alterado: um arquivo estragado falha na hora em vez de
  virar um banco errado em silêncio. O preço é a chave: perdeu, perdeu o backup. Por isso ela vai para o gerenciador de senhas.
- **Avô, pai, filho (7/4/3).** 14 arquivos cobrem 3 meses (`retencao.ts`). Guardar só os últimos N falha no erro que se
  percebe tarde: um dado apagado há 3 semanas já teria saído de todos os backups.
- **O vigia mora fora do vigiado.** O monitor é um processo separado, chamado pelo Agendador de Tarefas. Um monitor dentro
  do Next morreria junto com ele. Ele também confere o site pela internet, porque o local pode estar bem e o túnel não.
- **Avisar na mudança, não no estado** (`alertas.ts`). Um aviso a cada 5 minutos com o site fora treina a pessoa a ignorar
  avisos. O aviso sai quando algo quebra, com lembrete a cada 6 h, e quando resolve. O site precisa falhar 2 vezes seguidas
  para avisar, porque a troca de versão do `publicar.ps1` derruba o site por alguns segundos. E um aviso que não chegou
  (ntfy fora) não conta como enviado.
- **A rota de saúde é pública e mínima** (`/api/saude`): diz só "estou vivo e o banco responde". O gasto só sai com o
  token, comparado em tempo constante (`timingSafeEqual`), para o tempo de resposta não entregar o token aos poucos.
- **Registro próprio contra o Sentry.** O Sentry agrupa melhor e mostra o código original da pilha, mas manda os erros
  (com o que vier junto) para fora do país e pede conta e chave. Com 100 pessoas, um arquivo JSONL mais o agrupamento por
  assinatura (`src/server/erros.ts`) resolve. O preço: na produção, a pilha aponta para o código compilado
  (`.next/server/chunks/...`), não para o arquivo `.ts`. Se isso começar a atrapalhar, é a hora de reconsiderar.
- **Assinatura de erro.** "Post 123 não encontrado" e "Post 98765 não encontrado" são o mesmo problema. Trocando
  números e textos entre aspas por curingas e juntando com o primeiro quadro da pilha, 300 linhas viram uma: "300× isto".
- **Limpar na entrada, não na leitura.** O que não foi gravado não vaza (backup, cópia, alguém lendo o arquivo). Por isso
  `limpar()` roda antes de gravar, mesmo custando um pouco de informação para depurar.
- **Função pura para a lógica, casca fina para o mundo.** `avaliar()` recebe o estado e os resultados e devolve mensagens,
  sem rede nem relógio; por isso o teste (`tests/operacao.test.ts`) consegue simular "6 h fora do ar" em microssegundos.
- **Apagar de verdade é mais difícil que parece.** O banco apaga em cascata o que está ligado à conta, mas não o que foi
  ligado "por segurança" de outro jeito: pensamentos e pastas não somem com o ambiente, e os trechos da busca da Kally
  guardam o `userId` sem chave estrangeira. Por isso `apagarConta` lista o que sobraria e apaga na mão, e o teste de ponta a
  ponta procura linhas órfãs depois. A alternativa, "marcar como apagada", é mais simples e reversível, mas não atende o
  pedido da pessoa (LGPD) nem a Apple, que exige apagar, não desativar.
- **Status HTTP é contrato.** Responder 401 a uma senha errada parecia natural, mas o app entende 401 como "sessão
  expirada" e desloga. 403 diz "você está logado, mas isto não pode". Antes de escolher o código, veja como o cliente reage.
- **Permissão no cliente e trava no servidor.** O aviso no app é o que a pessoa vê; a trava no servidor é o que garante.
  Só o aviso falha com um app antigo ou uma tela nova que esqueceu de perguntar; só a trava daria um erro seco sem explicar.

