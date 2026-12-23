/**
 * Compara professoras (KALLY_TUTOR_MODEL) lado a lado: junta os resultados do tutor.ts com o gasto real de cada conta de
 * teste (KallyPersonSpend) e diz quantas respostas por mês cabem no limite por pessoa.
 *
 *   DATABASE_URL=<banco de avaliação> npx tsx tests/eval/comparar.ts bench/resultados/tutor-*.json
 *
 * Cada modelo precisa de contas só dele (--offset do tutor.ts): o gasto é por conta e por mês. Erro de conteúdo não sai
 * daqui: é classificado à mão, lendo as conversas. O juiz é um Claude Sonnet, então pode favorecer o Sonnet como professora.
 */
import { readFileSync } from "node:fs";
import { PrismaClient } from "../../src/generated/prisma";

type Result = { summary: { label: string; at: string; scenarios: number; checks: { ok: number; total: number }; judge: Record<string, number | null>; turns: { n: number } }; results: { account: string; turns: { ms: number }[] }[] };

async function main() {
  const db = new PrismaClient();
  const limit = Number(process.env.KALLY_PERSON_MAX_BRL_PER_MONTH) || 30;
  const rate = Number(process.env.KALLY_BRL_PER_USD) || 6;
  const rows = [];
  for (const file of process.argv.slice(2)) {
    const { summary: s, results } = JSON.parse(readFileSync(file, "utf8")) as Result;
    const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(s.at)).slice(0, 7);
    const spend = await db.kallyPersonSpend.findMany({ where: { month, user: { username: { in: results.map((r) => r.account) } } } });
    const brl = (spend.reduce((n, r) => n + r.usd, 0) * rate) / Math.max(1, s.turns.n);
    const ms = results.flatMap((r) => r.turns.map((t) => t.ms)).sort((a, b) => a - b);
    const at = (q: number) => Math.round((ms[Math.min(ms.length - 1, Math.floor(ms.length * q))] ?? 0) / 100) / 10;
    rows.push({ modelo: s.label, conversas: s.scenarios, checagens: `${s.checks.ok}/${s.checks.total}`, ...s.judge, "mediana s": at(0.5), "p90 s": at(0.9), "R$/resposta": Math.round(brl * 1000) / 1000, "respostas/mês": brl > 0 ? Math.floor(limit / brl) : "sem gasto" });
  }
  console.table(rows);
  await db.$disconnect();
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
