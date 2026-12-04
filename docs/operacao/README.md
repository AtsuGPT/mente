# Operação: backup, restauração e monitor (Tarefa 10)

Serve para abrir a lista de espera sabendo quando algo quebra e conseguindo voltar atrás. O código fica em `scripts/operacao/`
e a rota de saúde em `src/app/api/saude/route.ts`. A configuração com os segredos fica **fora** do repositório, em
`C:\Users\satan\minha-mente-servicos\operacao.json`.

| Tarefa agendada | Quando | O que faz |
|---|---|---|
| Minha Mente - backup | todo dia às 03:00 (ou assim que o PC ligar) | cópia consistente do banco, ficha com as contagens, cópia cifrada no OneDrive, retenção 7/4/3 |
| Minha Mente - teste de restauração | domingo às 04:00 | restaura o backup local e o do OneDrive numa pasta temporária e confere as contagens |
| Minha Mente - monitor | a cada 5 minutos | site (local e pela internet), banco, Kally, gasto, disco, backup e teste; avisa pelo ntfy |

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
| gasto perto do teto | só informa: no teto, o próprio site tira o modelo até o dia seguinte |
| disco quase cheio | apagar builds velhos (`.next-*` que não está no ar) e logs grandes; com o disco cheio, o banco para de gravar |
| backup falhou ou está atrasado | `operacao.log`; o PC ficou desligado? o OneDrive está rodando? |
| teste de restauração falhou | **não apagar nada**: o aviso diz o que não bateu; rodar um backup novo à mão e repetir o teste |

Rodar qualquer peça à mão, de dentro do checkout do site:

```powershell
C:\Users\satan\node_modules\node\bin\node.exe node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts monitor
```

(`backup`, `restauracao` e `teste-aviso` funcionam do mesmo jeito.)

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
  um contato publicado. A parte de denúncias e moderação já nasce com esses quatro itens.
- **5.1.1(v):** quem cria conta no app precisa conseguir **apagar a conta dentro do app**. Hoje não há isso; fica como pendência.
- **5.1.2(i):** dizer com clareza quando dados pessoais vão para um serviço de IA de terceiros (a Kally usa o OpenRouter) e
  pedir permissão explícita antes. Também fica como pendência.
- **Rótulo de privacidade:** os erros que o app enviar ao servidor (o registro próprio, próxima parte) precisam ser
  declarados como "Diagnóstico". Por isso o registro não leva texto das pessoas nem e-mail, só o erro, a tela e a versão.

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
- **Função pura para a lógica, casca fina para o mundo.** `avaliar()` recebe o estado e os resultados e devolve mensagens,
  sem rede nem relógio; por isso o teste (`tests/operacao.test.ts`) consegue simular "6 h fora do ar" em microssegundos.
