import { catalogModel, estimateUsd } from "@/server/ai/catalog";

/**
 * Resumo do roteador LPF a partir do registro de desempenho (logs/kally-perf.jsonl, campo `lpf` gravado pela rota da
 * Kally): o que respondeu, o que o LPF escolheria, quantas vezes a camada externa entraria e quanto custaria cada
 * caminho. Serve ao painel do administrador (perf-report.ts) e ao script tests/lpf-sombra.ts. Os custos são estimados
 * com os tokens reais de cada pedido e os preços do catálogo (o modelo local conta como zero).
 */

export type LpfEntry = {
  at: string;
  executor?: { model?: string | null; promptTokens?: number | null; outputTokens?: number | null } | null;
  lpf?: {
    applied?: boolean;
    cls?: string;
    tier?: string;
    model?: string;
    external?: { wanted?: string; model?: string | null; used?: boolean } | null;
  } | null;
};

type ClassRow = { pedidos: number; usado: Record<string, number>; lpf: Record<string, number>; externa: number; custoAtual: number; custoLpf: number; custoComExterna: number };

export type LpfReport = {
  pedidos: number;
  /** pedidos em que a escolha do LPF valeu (KALLY_ROUTER=lpf); o resto é sombra */
  aplicados: number;
  dias: number;
  porClasse: Record<string, ClassRow>;
  custo: { atual: number; lpf: number; comExterna: number };
  /** média por dia com uso, para o teto da camada externa */
  porDia: { pedidos: number; atual: number; lpf: number; comExterna: number; externa: number };
  externa: { vezes: number; modelos: Record<string, number>; motivos: Record<string, number> };
  /** todos os pedidos do período, com ou sem decisão do LPF: o gasto de hoje por dia de uso e os tokens médios */
  base: { pedidos: number; dias: number; custoPorDia: number; pedidosPorDia: number; tokensEntrada: number; tokensSaida: number };
};

const price = (model: string | null | undefined, prompt: number, output: number) => {
  const m = model ? catalogModel(model) : undefined;
  return m ? estimateUsd(m, prompt, output) : 0;
};
const bump = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);
const round = (n: number) => Math.round(n * 10_000) / 10_000;

export function lpfReport(entries: LpfEntry[]): LpfReport {
  const rows = entries.filter((e) => e.lpf?.cls && e.lpf.model);
  const porClasse: Record<string, ClassRow> = {};
  const externa = { vezes: 0, modelos: {} as Record<string, number>, motivos: {} as Record<string, number> };
  const days = new Set<string>();
  let atual = 0;
  let lpf = 0;
  let comExterna = 0;
  for (const e of rows) {
    const l = e.lpf!;
    days.add(e.at.slice(0, 10));
    const row = (porClasse[l.cls!] ??= { pedidos: 0, usado: {}, lpf: {}, externa: 0, custoAtual: 0, custoLpf: 0, custoComExterna: 0 });
    const prompt = e.executor?.promptTokens ?? 0;
    const output = e.executor?.outputTokens ?? 0;
    const used = e.executor?.model ?? "?";
    const now = price(used, prompt, output);
    const chosen = price(l.model, prompt, output);
    const ext = l.external?.model ? price(l.external.model, prompt, output) : chosen;
    row.pedidos += 1;
    bump(row.usado, used);
    bump(row.lpf, l.model!);
    row.custoAtual += now;
    row.custoLpf += chosen;
    row.custoComExterna += ext;
    atual += now;
    lpf += chosen;
    comExterna += ext;
    if (l.external?.wanted) {
      row.externa += 1;
      externa.vezes += 1;
      bump(externa.modelos, l.external.model ?? "nenhum disponível");
      bump(externa.motivos, l.external.wanted.replace(/\d[\d.]*/g, "N"));
    }
  }
  for (const r of Object.values(porClasse)) [r.custoAtual, r.custoLpf, r.custoComExterna] = [round(r.custoAtual), round(r.custoLpf), round(r.custoComExterna)];
  const d = Math.max(1, days.size);
  const allDays = new Set(entries.map((e) => e.at.slice(0, 10)));
  const priced = entries.filter((e) => e.executor?.model);
  const baseUsd = priced.reduce((n, e) => n + price(e.executor?.model, e.executor?.promptTokens ?? 0, e.executor?.outputTokens ?? 0), 0);
  const avg = (f: (e: LpfEntry) => number) => (priced.length ? Math.round(priced.reduce((n, e) => n + f(e), 0) / priced.length) : 0);
  const bd = Math.max(1, allDays.size);
  return {
    pedidos: rows.length,
    aplicados: rows.filter((e) => e.lpf?.applied).length,
    dias: days.size,
    porClasse,
    custo: { atual: round(atual), lpf: round(lpf), comExterna: round(comExterna) },
    porDia: { pedidos: Math.round((rows.length / d) * 10) / 10, atual: round(atual / d), lpf: round(lpf / d), comExterna: round(comExterna / d), externa: Math.round((externa.vezes / d) * 10) / 10 },
    externa,
    base: { pedidos: entries.length, dias: allDays.size, custoPorDia: round(baseUsd / bd), pedidosPorDia: Math.round((entries.length / bd) * 10) / 10, tokensEntrada: avg((e) => e.executor?.promptTokens ?? 0), tokensSaida: avg((e) => e.executor?.outputTokens ?? 0) },
  };
}
