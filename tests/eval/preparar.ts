/**
 * Prepara o banco de AVALIAÇÃO da Kally (Kally inteligente, 10/12/2026): um ambiente "treinamento-kally" e as contas de
 * teste (bench.kally, bench.kally2 e aluno-01…aluno-80, ou até ALUNOS), todas com a senha de $BENCH_DIR/senha.txt.
 *
 *   DATABASE_URL=<banco de avaliação> BENCH_DIR=<pasta> npx tsx tests/eval/preparar.ts
 *
 * Trava: só roda com EVAL_DB=1 e com um banco que não esteja na porta 5432 (a de produção). Nunca rode no banco real.
 */
import "dotenv/config";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { randomBytes, scryptSync } from "node:crypto";
import path from "node:path";
import { PrismaClient } from "../../src/generated/prisma";

const url = process.env.DATABASE_URL ?? "";
if (process.env.EVAL_DB !== "1" || /:5432\//.test(url)) {
  console.error("Recusado: isto só roda no banco de avaliação (EVAL_DB=1 e porta diferente de 5432).");
  process.exit(1);
}

const dir = process.env.BENCH_DIR ?? "./bench";
mkdirSync(dir, { recursive: true });
const passFile = path.join(dir, "senha.txt");
if (!existsSync(passFile)) writeFileSync(passFile, randomBytes(12).toString("base64url"), { mode: 0o600 });
const password = readFileSync(passFile, "utf8").trim();

function hash(value: string) {
  const salt = randomBytes(16);
  const derived = scryptSync(value, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", 16384, 8, 1, salt.toString("base64url"), derived.toString("base64url")].join(":");
}

const db = new PrismaClient();

async function main() {
const names = ["bench.kally", "bench.kally2", ...Array.from({ length: Number(process.env.ALUNOS ?? 80) }, (_, i) => `aluno-${String(i + 1).padStart(2, "0")}`)];
const passwordHash = hash(password);
const users = [];
for (const username of names) {
  users.push(await db.user.upsert({ where: { username }, update: { passwordHash }, create: { username, displayName: username, passwordHash } }));
}
const owner = users[0];
const environment = await db.environment.upsert({
  where: { slug: "treinamento-kally" },
  update: {},
  create: { slug: "treinamento-kally", name: "Treinamento Kally", ownerId: owner.id },
});
for (const user of users) {
  await db.membership.upsert({
    where: { environmentId_userId: { environmentId: environment.id, userId: user.id } },
    update: {},
    create: { environmentId: environment.id, userId: user.id, role: user.id === owner.id ? "OWNER" : "MEMBER" },
  });
}
console.log(`ok: ambiente ${environment.slug}, ${users.length} contas`);
await db.$disconnect();
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
