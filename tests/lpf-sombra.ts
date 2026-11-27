/**
 * Resumo do modo sombra do LPF num registro de desempenho (só leitura):
 *   npx tsx --tsconfig tests/tsconfig.json tests/lpf-sombra.ts [caminho do kally-perf.jsonl] [--dias 7]
 * Sem caminho, lê logs/kally-perf.jsonl desta pasta. Mostra, por classe, o que respondeu e o que o LPF escolheria, quantas
 * vezes a camada externa entraria e os custos estimados (atual × LPF × LPF com a externa ligada), por dia de uso.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { lpfReport, type LpfEntry } from "@/server/kally/lpf-report";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--")) ?? path.join(process.cwd(), "logs", "kally-perf.jsonl");
const days = Number(args[args.indexOf("--dias") + 1]) || 7;
const since = Date.now() - days * 86_400_000;

const entries = readFileSync(file, "utf8")
  .split(/\r?\n/)
  .map((l) => {
    try {
      return JSON.parse(l) as LpfEntry;
    } catch {
      return null;
    }
  })
  .filter((e): e is LpfEntry => !!e?.at && Date.parse(e.at) >= since);

const r = lpfReport(entries);
const usd = (n: number) => `US$ ${n.toFixed(4)}`;
const top = (o: Record<string, number>) =>
  Object.entries(o)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k.split("/").pop()} ${v}`)
    .join(", ");
console.info(`Registro: ${file}\nÚltimos ${days} dias: ${entries.length} pedidos, ${r.pedidos} com decisão do LPF (${r.aplicados} aplicados), em ${r.dias} dias de uso.\n`);
console.info("| Classe | Pedidos | Respondeu | LPF escolheria | Externa | Custo atual | Custo LPF | LPF + externa |\n| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const [cls, c] of Object.entries(r.porClasse).sort((a, b) => b[1].pedidos - a[1].pedidos)) {
  console.info(`| ${cls} | ${c.pedidos} | ${top(c.usado)} | ${top(c.lpf)} | ${c.externa} | ${usd(c.custoAtual)} | ${usd(c.custoLpf)} | ${usd(c.custoComExterna)} |`);
}
console.info(`\nTotal: atual ${usd(r.custo.atual)} · LPF ${usd(r.custo.lpf)} · LPF com a externa ligada ${usd(r.custo.comExterna)}`);
console.info(`Por dia de uso: ${r.porDia.pedidos} pedidos · atual ${usd(r.porDia.atual)} · LPF ${usd(r.porDia.lpf)} · com externa ${usd(r.porDia.comExterna)} · externa acionada ${r.porDia.externa} vez(es)/dia`);
if (r.externa.vezes) console.info(`Externa: ${r.externa.vezes} vez(es) — modelos: ${top(r.externa.modelos)}; motivos: ${top(r.externa.motivos)}`);
console.info(`Base (todos os pedidos): ${r.base.pedidos} em ${r.base.dias} dias · ${r.base.pedidosPorDia} pedidos/dia · gasto estimado hoje ${usd(r.base.custoPorDia)}/dia · média ${r.base.tokensEntrada} tokens de entrada e ${r.base.tokensSaida} de saída`);
