// Os testes unitários não abrem o banco, mas alguns módulos importam src/lib/db.ts, que exige DATABASE_URL.
// Sem isto, `npm test` falha numa pasta sem .env (e, numa com .env, aponta para o banco de verdade).
process.env.DATABASE_URL = "file:./tests/.banco-nao-usado.db";

// Redis (Tarefa 7): os testes usam a memória, mesmo que o .env tenha REDIS_URL. Vazio e não apagado: algum módulo
// carrega o .env com dotenv, que não sobrescreve variável já definida (apagada, ela voltava e a conexão aberta
// segurava o processo do teste). Com TEST_REDIS_URL (um Redis de dev, nunca o de produção), tests/redis.test.ts
// também confere o caminho do Redis de verdade.
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? "";
