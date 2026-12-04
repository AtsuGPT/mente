import { spawnSync } from "node:child_process";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Os "motores" de backup: um por tipo de banco, com a mesma forma. O resto (fichas, cifra, retenção, teste de
 * restauração) não sabe qual banco está por baixo. Hoje o site usa SQLite; quando a Tarefa 7 levar o banco para o
 * Postgres, o DATABASE_URL muda de file: para postgres:// e o motor muda sozinho.
 *
 *   copiar(destino)        faz a cópia consistente do banco vivo (sem parar o site)
 *   contar(arquivo)        abre (ou restaura) uma cópia e devolve as linhas por tabela, conferindo a integridade
 *
 * A ficha do backup é feita contando a própria cópia logo depois de criada, e não o banco vivo: o site continua
 * gravando enquanto o backup roda, e a ficha precisa descrever exatamente o que está no arquivo.
 */
export type Contagens = Record<string, number>;

export type Motor = {
  nome: "sqlite" | "postgres";
  extensao: string;
  copiar(destino: string): void;
  /** Abre (SQLite) ou restaura num banco descartável (Postgres) a cópia e conta as linhas. */
  contar(arquivo: string): Contagens;
};

/** pgBin: pasta do pg_dump/pg_restore/psql (vazio = os do PATH). Precisa ser da mesma versão do servidor ou mais nova. */
export function motorPara(url: string, repo: string, pgBin = process.env.MM_PG_BIN ?? ""): Motor {
  if (url.startsWith("file:")) return sqlite(caminhoSqlite(url, repo));
  if (/^postgres(ql)?:\/\//.test(url)) return postgres(urlLibpq(url), pgBin);
  throw new Error(`banco não suportado: ${url.split(":")[0]}`);
}

/** O Prisma resolve "file:./x.db" a partir da pasta do schema (prisma/). */
export function caminhoSqlite(url: string, repo: string) {
  const bruto = url.replace(/^file:/, "").split("?")[0];
  return path.isAbsolute(bruto) || /^[A-Za-z]:[\\/]/.test(bruto) ? bruto : path.resolve(repo, "prisma", bruto);
}

/**
 * A URL do Prisma carrega parâmetros que só ele entende (schema, connection_limit, pgbouncer...); o pg_dump e o psql
 * recusam a URL inteira por causa deles. Fica só o que o libpq conhece.
 */
const SO_DO_PRISMA = ["schema", "connection_limit", "pool_timeout", "pgbouncer", "socket_timeout", "statement_cache_size"];
export function urlLibpq(url: string) {
  const u = new URL(url);
  for (const p of SO_DO_PRISMA) u.searchParams.delete(p);
  return u.toString();
}

const aspas = (s: string) => `'${s.replace(/'/g, "''")}'`;
const identificador = (s: string) => `"${s.replace(/"/g, '""')}"`;

function contarSqlite(db: DatabaseSync): Contagens {
  const integridade = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
  const problemas = integridade.map((r) => r.integrity_check).filter((r) => r !== "ok");
  if (problemas.length) throw new Error(`integridade: ${problemas.slice(0, 3).join("; ")}`);
  const tabelas = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  const contagens: Contagens = {};
  for (const { name } of tabelas) {
    contagens[name] = Number((db.prepare(`SELECT COUNT(*) AS n FROM ${identificador(name)}`).get() as { n: number }).n);
  }
  return contagens;
}

function sqlite(arquivo: string): Motor {
  return {
    nome: "sqlite",
    extensao: ".db",
    copiar(destino) {
      // VACUUM INTO: uma cópia consistente (uma leitura só, dentro de uma transação) e já compactada, com o site no ar.
      // A conexão é só de leitura: o backup nunca escreve no banco de produção.
      const db = new DatabaseSync(arquivo, { readOnly: true });
      try {
        db.exec(`VACUUM INTO ${aspas(destino)}`);
      } finally {
        db.close();
      }
    },
    contar(copia) {
      const db = new DatabaseSync(copia, { readOnly: true });
      try {
        return contarSqlite(db);
      } finally {
        db.close();
      }
    },
  };
}

/**
 * Postgres (para depois da Tarefa 7). Usa as ferramentas oficiais: pg_dump no formato "custom" (comprimido, restaurável
 * tabela a tabela) e, no teste, createdb + pg_restore num banco descartável, que é apagado no fim.
 * Ensaiado contra o Postgres 17 com pgvector (a imagem da Tarefa 7). Quando a migração entrar, rode backup e teste à mão
 * uma vez contra o banco de produção antes de deixar só com a tarefa agendada.
 */
function postgres(url: string, pgBin: string): Motor {
  const rodar = (cmd: string, args: string[]) => {
    const r = spawnSync(pgBin ? path.join(pgBin, cmd) : cmd, args, { encoding: "utf8", env: { ...process.env, PGCLIENTENCODING: "UTF8" } });
    if (r.status !== 0) throw new Error(`${cmd} falhou: ${(r.stderr || r.error?.message || "").trim().slice(0, 300)}`);
    return r.stdout;
  };
  const consultaContagens = `SELECT table_name || '=' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`;
  const contarEm = (alvo: string): Contagens =>
    Object.fromEntries(
      rodar("psql", ["--no-psqlrc", "-At", "-d", alvo, "-c", consultaContagens])
        .split(/\r?\n/)
        .filter(Boolean)
        .map((linha) => {
          const i = linha.lastIndexOf("=");
          return [linha.slice(0, i), Number(linha.slice(i + 1))];
        }),
    );
  return {
    nome: "postgres",
    extensao: ".dump",
    copiar(destino) {
      rodar("pg_dump", ["--format=custom", "--no-owner", "--file", destino, "--dbname", url]);
    },
    contar(copia) {
      const alvo = new URL(url);
      const nome = `mm_restauracao_${Date.now()}`;
      alvo.pathname = `/${nome}`;
      const admin = new URL(url);
      admin.pathname = "/postgres";
      rodar("psql", ["--no-psqlrc", "-d", admin.toString(), "-c", `CREATE DATABASE ${identificador(nome)}`]);
      try {
        rodar("pg_restore", ["--no-owner", "--exit-on-error", "--dbname", alvo.toString(), copia]);
        return contarEm(alvo.toString());
      } finally {
        rodar("psql", ["--no-psqlrc", "-d", admin.toString(), "-c", `DROP DATABASE IF EXISTS ${identificador(nome)}`]);
      }
    },
  };
}
