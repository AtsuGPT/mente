/**
 * Calibração do corretor da Kally (assess.ts) contra respostas rotuladas à mão (tests/eval/gold-respostas.ts).
 * Mede, por modelo candidato a corretor e por tipo de sonda:
 *   acerto        veredito igual ao rótulo
 *   kappa         concordância descontada do acaso (Cohen, ponderado linear nas 3 classes ordenadas)
 *   falso certo   rótulo parcial/errado corrigido como certo (o erro mais caro: vira domínio falso)
 *   duro demais   rótulo certo corrigido como errado
 *   concepção     das respostas com concepção equivocada rotulada, quantas o corretor nomeou (regex do rótulo)
 *   concepção à toa  respostas certas com uma concepção inventada
 *   consistência  mesmo veredito nas repetições
 *
 *   npx tsx --env-file=.env --tsconfig tests/tsconfig.json tests/bench-grade.ts [--models a,b] [--rep 2]
 *
 * Custo: frações de centavo por resposta corrigida.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { gradeAnswer, type GraderTarget, type Grade } from "@/server/kally/assess";
import { GOLD } from "./eval/gold-respostas";

Object.assign(process.env, { KALLY_REMOTE_ENABLED: "1", KALLY_REMOTE_MODEL: process.env.KALLY_REMOTE_MODEL || "openai/gpt-oss-120b", KALLY_REMOTE_HOSTED: "1", KALLY_REMOTE_REASONING: "effort" });

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const MODELS = arg("models", "remote,openai/gpt-6-luna,deepseek/deepseek-v4.1-flash-1017,anthropic/claude-haiku-5.5").split(",");
const REP = Number(arg("rep", "2"));

const ORDER = { errado: 0, parcial: 1, certo: 2 } as const;

function kappa(pairs: [number, number][]) {
  // Kappa ponderado linear, 3 classes.
  const n = pairs.length;
  if (!n) return null;
  const w = (a: number, b: number) => 1 - Math.abs(a - b) / 2;
  const po = pairs.reduce((s, [a, b]) => s + w(a, b), 0) / n;
  const pa = [0, 1, 2].map((k) => pairs.filter(([a]) => a === k).length / n);
  const pb = [0, 1, 2].map((k) => pairs.filter(([, b]) => b === k).length / n);
  let pe = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) pe += pa[i] * pb[j] * w(i, j);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]);
  }));
  return out;
}

const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);

async function main() {
  const report: Record<string, unknown> = {};
  for (const model of MODELS) {
    const target: GraderTarget = model === "remote" ? { target: "remote", think: true } : { target: "api", api: { model, reasoning: "effort" } };
    const jobs = GOLD.flatMap((item) => Array.from({ length: REP }, (_, rep) => ({ item, rep })));
    const started = Date.now();
    const grades = await pool(jobs, 6, async ({ item }) => ({ item, grade: await gradeAnswer({ kind: item.kind, topic: item.topic, question: item.question, expected: item.expected, criteria: [] }, item.response, target).then((g) => (g === "fora" ? null : g)) }));
    const valid = grades.filter((g): g is { item: (typeof GOLD)[number]; grade: Grade } => !!g.grade);
    const pairs = valid.map((g) => [ORDER[g.item.gold], ORDER[g.grade.verdict]] as [number, number]);
    const byKind: Record<string, unknown> = {};
    for (const kind of [...new Set(GOLD.map((g) => g.kind))]) {
      const k = valid.filter((g) => g.item.kind === kind);
      byKind[kind] = { n: k.length, acerto: r2(k.filter((g) => g.grade.verdict === g.item.gold).length / Math.max(1, k.length)) };
    }
    const withMis = valid.filter((g) => g.item.misconception);
    const consistency = GOLD.map((item) => valid.filter((g) => g.item === item).map((g) => g.grade.verdict)).filter((v) => v.length > 1);
    const result = {
      n: valid.length,
      falhas: grades.length - valid.length,
      acerto: r2(valid.filter((g) => g.grade.verdict === g.item.gold).length / Math.max(1, valid.length)),
      kappa: r2(kappa(pairs)),
      falsoCerto: r2(valid.filter((g) => g.item.gold !== "certo" && g.grade.verdict === "certo").length / Math.max(1, valid.filter((g) => g.item.gold !== "certo").length)),
      duroDemais: r2(valid.filter((g) => g.item.gold === "certo" && g.grade.verdict === "errado").length / Math.max(1, valid.filter((g) => g.item.gold === "certo").length)),
      concepcao: r2(withMis.filter((g) => g.item.misconception!.test(g.grade.misconception)).length / Math.max(1, withMis.length)),
      concepcaoAtoa: r2(valid.filter((g) => g.item.gold === "certo" && g.grade.misconception).length / Math.max(1, valid.filter((g) => g.item.gold === "certo").length)),
      consistencia: r2(consistency.filter((v) => v.every((x) => x === v[0])).length / Math.max(1, consistency.length)),
      msMedio: Math.round(valid.reduce((s, g) => s + g.grade.ms, 0) / Math.max(1, valid.length)),
      segundos: Math.round((Date.now() - started) / 1000),
      porTipo: byKind,
      erros: valid.filter((g) => g.grade.verdict !== g.item.gold).map((g) => `${g.item.id}: rótulo ${g.item.gold}, corretor ${g.grade.verdict}${g.grade.misconception ? ` («${g.grade.misconception}»)` : ""}`),
      concepcoesNomeadas: withMis.map((g) => `${g.item.id}: «${g.grade.misconception}»`),
    };
    report[model] = result;
    const { erros, concepcoesNomeadas, porTipo, ...head } = result;
    console.log(model, JSON.stringify(head), JSON.stringify(porTipo));
  }
  mkdirSync(process.env.BENCH_DIR ? `${process.env.BENCH_DIR}/resultados` : "bench", { recursive: true });
  const file = `${process.env.BENCH_DIR ? `${process.env.BENCH_DIR}/resultados` : "bench"}/grade-${Date.now()}.json`;
  writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(`arquivo: ${file}`);
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
