# Troca da produção: SQLite → Postgres + Redis (Tarefa 7)

Roteiro para a sessão coordenadora, **só com o OK explícito do Atsu**. O site fica fora do ar entre os passos 5 e 8: uns
**2 a 5 minutos** (o banco tem ~8 MB; no ensaio, a cópia levou 1 s e a conferência de todas as linhas, 2 s).

Tudo roda no PC do Atsu: Postgres 17 + pgvector e Redis 8 no Docker Desktop (o mesmo que já roda o SearXNG), só em
127.0.0.1. O `C:/Users/satan/mente.db` **não é alterado em nenhum passo**: ele é o caminho de volta.

## Antes do dia
- Branch `claude/tarefa7-infra-731a8c` integrada na `main` (sem publicar ainda).
- Docker Desktop configurado para abrir no login do Windows (o site passa a depender dele).
- Porta 5432 livre: o Postgres 18 nativo que já existe no PC (`postgresql-x64-18`) usa a 5433, então não conflita.

## Passo a passo

Os comandos são do PowerShell, rodados no checkout de produção (`C:\Users\satan\Downloads\minha-mente`) depois do merge.

**1. Senhas e variáveis.** Gere duas senhas e acrescente ao `.env` de produção (sem apagar nada):
```powershell
$pg = [Convert]::ToBase64String((1..18 | ForEach-Object { Get-Random -Max 256 })) -replace '[+/=]', 'x'
$rd = [Convert]::ToBase64String((1..18 | ForEach-Object { Get-Random -Max 256 })) -replace '[+/=]', 'x'
Add-Content .env -Encoding utf8 "`n# Tarefa 7: Postgres e Redis no Docker (infra/docker-compose.yml)`nMM_STAGE=prod`nMM_PG_PORT=5432`nMM_REDIS_PORT=6379`nMM_PG_PASSWORD=$pg`nMM_REDIS_PASSWORD=$rd`nPOSTGRES_URL=`"postgresql://mente:$pg@127.0.0.1:5432/mente?schema=public`"`nREDIS_NOVO=`"redis://:$rd@127.0.0.1:6379/0`""
```
(`REDIS_NOVO` só vira `REDIS_URL` no passo 7, junto com o banco.)

**2. Subir os containers de produção** (o site continua no ar, no SQLite):
```powershell
docker compose -f infra/docker-compose.yml --env-file .env -p mm-prod up -d
docker ps --filter name=mm-
```
Esperar `mm-pg-prod` e `mm-redis-prod` com `(healthy)`.

**3. Criar as tabelas** no Postgres vazio:
```powershell
$env:DATABASE_URL = (Select-String .env -Pattern '^POSTGRES_URL="(.+)"').Matches[0].Groups[1].Value
npx prisma migrate deploy
Remove-Item Env:DATABASE_URL
```
Deve terminar com "All migrations have been successfully applied" (0_init e lpf_aprendizado).

**4. Build da versão nova** numa pasta que não está no ar, como o `publicar.ps1` faz (`NEXT_DIST_DIR` = a pasta livre entre
`.next-a`/`.next-b`), mais o `npm run export:web` do app. Não trocar ainda.

**5. Parar o site** (começa a janela fora do ar). Mesmo `Stop-Site` do `publicar.ps1`.

**6. Copiar o banco e conferir.** Cópia consistente do SQLite (o mesmo `sqlite3.backup` do `publicar.ps1`) e cópia para o
Postgres:
```powershell
$copia = "C:\Users\satan\minha-mente-logs\mente.db.antes-postgres-$(Get-Date -Format yyyyMMdd-HHmm)"
& python -c "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()" C:\Users\satan\mente.db $copia
npx tsx scripts/migrar-para-postgres.ts --origem $copia
```
Tem que terminar com **"Tudo igual. ✔"** e `ok` em todas as tabelas. Qualquer `ERRO`: não seguir; ir para "Caminho de volta, A".

**7. Apontar o site para o Postgres e o Redis.** No `.env` de produção:
- comentar a linha antiga: `# DATABASE_URL="file:C:/Users/satan/mente.db"` (deixar no arquivo, é o caminho de volta);
- `DATABASE_URL=` com o mesmo valor de `POSTGRES_URL`;
- renomear `REDIS_NOVO` para `REDIS_URL`.

**8. Subir a versão nova** (`Start-Site` na pasta do passo 4) e esperar responder (fim da janela fora do ar).

**9. Conferir no ar** (5 min):
- abrir o site e o app; entrar na conta; abrir o feed e um post; buscar uma palavra em MAIÚSCULAS;
- mandar uma mensagem à Kally numa conversa salva (testa vetores, limite por pessoa, "escrevendo" e gasto);
- `docker exec mm-redis-prod redis-cli -a <MM_REDIS_PASSWORD> --no-auth-warning --scan --pattern "mm:*"` deve listar
  chaves `mm:janela:kally:...` e `mm:kally:gasto:<hoje>`;
- `site.log` sem `prisma:error`, `[redis] indisponível` ou `vector`.

**10. Mudar o `publicar.ps1`** (próximas publicações), no passo "3) banco":
- backup: no lugar do `sqlite3.backup`, um dump do Postgres (não precisa instalar nada; o `pg_dump` roda dentro do container):
  ```powershell
  $backup = Join-Path $logs ("mente.pg.backup-" + (Get-Date -Format "yyyyMMdd-HHmm") + "-publicar.dump")
  cmd /c "docker exec mm-pg-prod pg_dump -U mente -d mente -Fc > `"$backup`""
  ```
  e o filtro de limpeza dos 5 últimos passa a ser `mente.pg.backup-*-publicar.dump`;
- tabelas: `npx prisma db push --skip-generate` vira `npx prisma migrate deploy`. **Nunca mais `db push` em produção:** ele
  cria tabelas sem histórico de migração, e o `migrate deploy` seguinte falha;
- a volta automática do `publicar.ps1` (subir a build anterior) continua valendo a partir da 2ª publicação com Postgres. Na
  1ª (este roteiro), a build anterior é a do SQLite: por isso a troca é manual.

## Caminho de volta

**A. Antes ou logo depois de subir (ninguém escreveu no Postgres ainda):**
1. Parar o site.
2. No `.env`: voltar `DATABASE_URL="file:C:/Users/satan/mente.db"` e comentar `REDIS_URL` (o código antigo nem lê, mas fica limpo).
3. Subir a build anterior (a pasta `.next-a`/`.next-b` que estava no ar, anotada no estado do `publicar.ps1`).
4. Nada se perde: o `mente.db` ficou parado desde o passo 5 e não foi tocado.
5. Os containers podem ficar ligados (não atrapalham) ou sair com `docker compose -p mm-prod down` (os dados ficam no volume).

**B. Depois de horas no Postgres:** voltar como em A perde o que foi escrito no Postgres desde a troca (posts, conversas,
contas novas). Não há script de volta Postgres → SQLite; se precisar, dá para escrever um a partir do
`migrar-para-postgres.ts` (cerca de 1 h). Por isso, decidir ficar ou voltar dentro da janela de conferência do passo 9.

**Guardar** o `mente.db` e a cópia `mente.db.antes-postgres-*` por pelo menos 2 semanas.

## O que muda para a operação (Tarefa 10)
- Backup: o banco não é mais um arquivo copiável. Vale um `pg_dump -Fc` pelo `docker exec` (ensaio: 4 MB em 1 s) e a
  restauração com `pg_restore` num banco vazio. Ensaiado: dump → restauração → conferência de todas as linhas, igual.
- Os dados ficam no volume Docker `mm-prod_pgdata`, dentro do disco virtual do Docker Desktop. Copiar a pasta do Docker
  **não** é backup confiável; o dump é.
- Saúde: `docker inspect -f "{{.State.Health.Status}}" mm-pg-prod` (e `mm-redis-prod`) devolve `healthy`.
- `logs/kally-gasto.json` e `logs/kally-lpf.json` deixam de ser a fonte: o gasto do dia vai para o Redis (o arquivo
  continua sendo gravado como reserva) e o aprendizado do LPF vai para a tabela `KallyLpfScore`. Os dois são copiados
  automaticamente na primeira vez.
