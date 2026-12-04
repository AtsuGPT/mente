// Cópia do banco SQLite para o Postgres (Tarefa 7). Uso:
//
//   npx tsx scripts/migrar-para-postgres.ts --origem C:/caminho/copia-do-banco.db [--limpar] [--so-conferir]
//
// - Origem: SEMPRE uma cópia do arquivo SQLite (o script recusa o banco de produção C:/Users/satan/mente.db) e só a lê.
// - Destino: POSTGRES_URL (ou DATABASE_URL, se for postgresql://) do .env, já com as tabelas criadas por
//   `npx prisma migrate deploy`. Se o destino já tiver linhas, para; com --limpar, esvazia as tabelas antes.
// - Copia tabela por tabela, na ordem das chaves estrangeiras, numa transação só: ou vai tudo, ou nada.
//   Converte o que muda entre os dois bancos: datas (milissegundos → timestamp), booleanos (0/1 → true/false),
//   bytes e vetores (JSON ou Float32 em bytes → pgvector).
// - Confere no fim, tabela por tabela: a contagem e TODAS as linhas, coluna por coluna (não só uma amostra), e mostra
//   uma linha de exemplo de cada tabela lida de volta do Postgres.
// - --so-conferir: não copia; só compara a origem com o que já está no destino.

import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "../src/generated/prisma";

const PRODUCAO = "C:/Users/satan/mente.db";

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(name);

const origem = arg("--origem");
if (!origem || !existsSync(origem)) throw new Error("Informe --origem com o caminho de uma CÓPIA do banco SQLite.");
const same = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (same(realpathSync(origem), PRODUCAO) || (existsSync(PRODUCAO) && same(realpathSync(origem), realpathSync(PRODUCAO)))) {
  throw new Error(`Recusado: ${origem} é o banco de produção. Copie o arquivo (parado ou com sqlite3.backup) e use a cópia.`);
}
const destino = [process.env.POSTGRES_URL, process.env.DATABASE_URL].find((u) => u?.startsWith("postgres"));
if (!destino) throw new Error("Defina POSTGRES_URL (postgresql://...) no .env.");

const sqlite = new DatabaseSync(origem, { readOnly: true });
const pg = new PrismaClient({ datasourceUrl: destino });

type Column = { name: string; type: string };
type Table = { name: string; columns: Column[] };

/** Tabelas do Postgres (as criadas pelas migrações), com o tipo de cada coluna. */
async function pgTables(): Promise<Table[]> {
  const rows = await pg.$queryRawUnsafe<{ table: string; column: string; type: string }[]>(`
    SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS "type"
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped AND c.relname <> '_prisma_migrations'
    ORDER BY c.relname, a.attnum`);
  const tables = new Map<string, Column[]>();
  for (const r of rows) (tables.get(r.table) ?? tables.set(r.table, []).get(r.table)!).push({ name: r.column, type: r.type });
  return [...tables].map(([name, columns]) => ({ name, columns }));
}

/** Ordem de cópia: quem é referenciado vem antes de quem referencia (auto-referências não contam). */
async function copyOrder(tables: Table[]): Promise<Table[]> {
  const fks = await pg.$queryRawUnsafe<{ from: string; to: string }[]>(`
    SELECT conrelid::regclass::text AS "from", confrelid::regclass::text AS "to" FROM pg_constraint WHERE contype = 'f'`);
  const clean = (s: string) => s.replace(/^public\./, "").replace(/"/g, "");
  const deps = new Map(tables.map((t) => [t.name, new Set<string>()]));
  for (const fk of fks) if (clean(fk.from) !== clean(fk.to)) deps.get(clean(fk.from))?.add(clean(fk.to));
  const out: Table[] = [];
  const done = new Set<string>();
  while (out.length < tables.length) {
    const next = tables.filter((t) => !done.has(t.name) && [...deps.get(t.name)!].every((d) => done.has(d)));
    if (!next.length) throw new Error(`Ciclo de chaves estrangeiras entre: ${tables.filter((t) => !done.has(t.name)).map((t) => t.name).join(", ")}`);
    for (const t of next) {
      out.push(t);
      done.add(t.name);
    }
  }
  return out;
}

// ——— conversão SQLite → Postgres

function toFloats(value: unknown): number[] | null {
  if (value == null) return null;
  if (typeof value === "string") return (JSON.parse(value) as number[]).map(Math.fround);
  if (value instanceof Uint8Array) return Array.from(new Float32Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
  throw new Error(`vetor em formato desconhecido: ${typeof value}`);
}

/** Valor da origem já no formato de texto que o Postgres aceita com o cast da coluna. */
function convert(value: unknown, type: string): string | Uint8Array | null {
  if (value == null) return null;
  if (type === "vector" || type.startsWith("vector(")) return `[${toFloats(value)!.join(",")}]`;
  if (type.startsWith("timestamp")) {
    const ms = typeof value === "number" || typeof value === "bigint" ? Number(value) : Date.parse(String(value));
    if (!Number.isFinite(ms)) throw new Error(`data inválida: ${String(value)}`);
    return new Date(ms).toISOString();
  }
  if (type === "boolean") return Number(value) ? "true" : "false";
  if (type === "bytea") return value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(String(value));
  return String(value);
}

/** Cast de cada parâmetro: o Postgres recebe texto e converte para o tipo da coluna (enums inclusive). */
const cast = (type: string) => (type === "bytea" ? "" : `::${type.startsWith("vector") ? "vector" : type}`);

async function copyTable(tx: Pick<PrismaClient, "$executeRawUnsafe">, table: Table) {
  const sourceColumns = (sqlite.prepare(`PRAGMA table_info("${table.name}")`).all() as { name: string }[]).map((c) => c.name);
  const missing = table.columns.filter((c) => !sourceColumns.includes(c.name)).map((c) => c.name);
  const extra = sourceColumns.filter((c) => !table.columns.some((t) => t.name === c));
  if (missing.length || extra.length) {
    throw new Error(`${table.name}: as colunas não batem (só no Postgres: ${missing.join(", ") || "—"}; só no SQLite: ${extra.join(", ") || "—"}). O banco de origem precisa estar no mesmo schema da branch.`);
  }
  const rows = sqlite.prepare(`SELECT * FROM "${table.name}"`).all() as Record<string, unknown>[];
  const names = table.columns.map((c) => `"${c.name}"`).join(", ");
  const BATCH = 100;
  for (let i = 0; i < rows.length; i += BATCH) {
    const slice = rows.slice(i, i + BATCH);
    const params: unknown[] = [];
    const tuples = slice.map((row) => `(${table.columns.map((c) => (params.push(convert(row[c.name], c.type)), `$${params.length}${cast(c.type)}`)).join(", ")})`);
    await tx.$executeRawUnsafe(`INSERT INTO "${table.name}" (${names}) VALUES ${tuples.join(", ")}`, ...params);
  }
  return rows.length;
}

// ——— conferência: as duas pontas viram o mesmo texto, linha por linha

function canonSqlite(value: unknown, type: string): string {
  if (value == null) return "∅";
  if (type.startsWith("vector")) return Buffer.from(new Float32Array(toFloats(value)!).buffer).toString("hex");
  if (type.startsWith("timestamp")) return String(convert(value, type));
  if (type === "boolean") return Number(value) ? "true" : "false";
  if (type === "bytea") return Buffer.from(value as Uint8Array).toString("hex");
  if (type === "double precision" || type === "integer" || type === "bigint") return String(Number(value));
  return String(value);
}

function selectCanon(c: Column) {
  const col = `"${c.name}"`;
  if (c.type.startsWith("timestamp")) return `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${col}`;
  if (c.type === "bytea") return `encode(${col}, 'hex') AS ${col}`;
  return `${col}::text AS ${col}`;
}

function canonPg(value: unknown, type: string): string {
  if (value == null) return "∅";
  if (type.startsWith("vector")) return Buffer.from(new Float32Array(JSON.parse(String(value)) as number[]).buffer).toString("hex");
  if (type === "double precision" || type === "integer" || type === "bigint") return String(Number(value));
  return String(value);
}

async function verify(tables: Table[]) {
  let ok = true;
  console.log("\nConferência (todas as linhas, coluna por coluna):");
  for (const table of tables) {
    const source = (sqlite.prepare(`SELECT * FROM "${table.name}"`).all() as Record<string, unknown>[]).map((r) => table.columns.map((c) => canonSqlite(r[c.name], c.type)).join("\u0001"));
    const target = await pg.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${table.columns.map(selectCanon).join(", ")} FROM "${table.name}"`);
    const targetRows = target.map((r) => table.columns.map((c) => canonPg(r[c.name], c.type)).join("\u0001"));
    source.sort();
    targetRows.sort();
    let equal = 0;
    for (let i = 0; i < Math.min(source.length, targetRows.length); i++) if (source[i] === targetRows[i]) equal++;
    const good = source.length === targetRows.length && equal === source.length;
    ok &&= good;
    console.log(`  ${good ? "ok " : "ERRO"} ${table.name.padEnd(22)} SQLite ${String(source.length).padStart(5)} · Postgres ${String(targetRows.length).padStart(5)} · iguais ${equal}`);
    if (!good) {
      const firstDiff = source.findIndex((s, i) => s !== targetRows[i]);
      if (firstDiff >= 0) console.log(`       1ª diferença:\n         SQLite:   ${source[firstDiff]?.slice(0, 300)}\n         Postgres: ${targetRows[firstDiff]?.slice(0, 300)}`);
    } else if (target.length) {
      const sample = Object.fromEntries(table.columns.map((c) => [c.name, (() => { const v = target[0][c.name]; const s = v == null ? null : String(v); return s && s.length > 60 ? `${s.slice(0, 57)}...` : s; })()]));
      console.log(`       exemplo: ${JSON.stringify(sample)}`);
    }
  }
  return ok;
}

async function main() {
  const tables = await copyOrder(await pgTables());
  if (!tables.length) throw new Error("O destino não tem tabelas: rode `npx prisma migrate deploy` antes.");
  const sourceTables = new Set((sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
  const onlySource = [...sourceTables].filter((t) => !t.startsWith("sqlite_") && !t.startsWith("_prisma") && !tables.some((p) => p.name === t));
  if (onlySource.length) throw new Error(`Tabelas que só existem no SQLite: ${onlySource.join(", ")}`);

  if (!has("--so-conferir")) {
    const counts = await Promise.all(tables.map(async (t) => Number((await pg.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t.name}"`))[0].n)));
    const filled = tables.filter((_, i) => counts[i] > 0).map((t) => t.name);
    if (filled.length && !has("--limpar")) throw new Error(`O destino já tem dados (${filled.join(", ")}). Use --limpar para esvaziar antes de copiar.`);
    const started = Date.now();
    await pg.$transaction(
      async (tx) => {
        if (filled.length) await tx.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.name}"`).join(", ")} CASCADE`);
        for (const table of tables) {
          if (!sourceTables.has(table.name)) {
            console.log(`  ${table.name}: não existe no SQLite (tabela nova), fica vazia`);
            continue;
          }
          console.log(`  ${table.name}: ${await copyTable(tx, table)} linhas`);
        }
      },
      { timeout: 10 * 60_000, maxWait: 30_000 },
    );
    await pg.$executeRawUnsafe("ANALYZE");
    console.log(`Cópia feita em ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  }
  const ok = await verify(tables.filter((t) => sourceTables.has(t.name)));
  console.log(ok ? "\nTudo igual. ✔" : "\nHá diferenças. ✘ (não troque a produção)");
  process.exitCode = ok ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    sqlite.close();
    await pg.$disconnect();
  });
