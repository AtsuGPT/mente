import "server-only";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { CATALOG, MANUAL_ONLY } from "./catalog";

/**
 * Gasto do dia com as APIs pagas por uso (Kally 32 e Kally 1.5 no OpenRouter), por modelo. Cada modelo tem um teto
 * diário (KALLY_API_MAX_USD_PER_DAY, padrão US$ 1, decisão do dono do projeto em 13/11/2026): passou dele, o modelo
 * sai de cena até o dia seguinte (horário de Brasília) e a Kally desce um degrau: Kally 32 → Kally 1.5 pela API →
 * Qwen no PC (o último recurso).
 *
 * O custo vem da própria API (usage.cost do OpenRouter); sem ele, uma estimativa pelos tokens (PRICES). O total
 * fica em logs/kally-gasto.json, para um reinício do site não zerar a conta do dia. Pedidos que já estavam em
 * andamento quando o teto foi atingido terminam normalmente (passam do teto por frações de centavo).
 */

const FILE = () => path.join(process.cwd(), "logs", "kally-gasto.json");

/**
 * US$ por milhão de tokens (entrada, saída), só para estimar quando a API não informa o custo. Vem do catálogo do
 * roteador LPF (catalog.ts, preços do OpenRouter de 27/11/2026; o DeepSeek estava aqui a 0,02/0,11, hoje 0,15/0,60).
 */
const PRICES: Record<string, [number, number]> = Object.fromEntries([...CATALOG, ...MANUAL_ONLY].map((m) => [m.id, m.price]));

export const dailyLimitUsd = () => {
  const v = Number(process.env.KALLY_API_MAX_USD_PER_DAY);
  return Number.isFinite(v) && v > 0 ? v : 1;
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

type Ledger = { day: string; models: Record<string, { usd: number; requests: number }> };
type Registry = { __kallySpend?: Ledger; __kallySpendTimer?: ReturnType<typeof setTimeout> };
const registry = globalThis as typeof globalThis & Registry;

function ledger(): Ledger {
  const day = today();
  if (!registry.__kallySpend) {
    try {
      registry.__kallySpend = JSON.parse(readFileSync(FILE(), "utf8")) as Ledger;
    } catch {
      registry.__kallySpend = { day, models: {} };
    }
  }
  if (registry.__kallySpend.day !== day) registry.__kallySpend = { day, models: {} };
  return registry.__kallySpend;
}

function save() {
  if (registry.__kallySpendTimer) return;
  registry.__kallySpendTimer = setTimeout(() => {
    registry.__kallySpendTimer = undefined;
    try {
      mkdirSync(path.dirname(FILE()), { recursive: true });
      writeFileSync(FILE(), JSON.stringify(ledger(), null, 2), "utf8");
    } catch {
      // a conta continua em memória; o registro em arquivo nunca derruba a resposta
    }
  }, 1_000);
  registry.__kallySpendTimer.unref?.();
}

/** Soma o custo de um pedido (usage do fim da resposta). */
type Usage = { cost?: unknown; prompt_tokens?: number; completion_tokens?: number };

/** Preço por milhão de tokens (entrada, saída) da tabela de estimativa, ou null se o modelo não está nela. */
export const pricePerMillion = (model: string): [number, number] | null => PRICES[model] ?? null;

/** Custo de um pedido: o informado pela API (usage.cost) ou a estimativa pelos tokens; 0 sem preço conhecido. */
export function costOf(model: string, usage: Usage | null | undefined): number {
  if (!usage) return 0;
  if (typeof usage.cost === "number" && Number.isFinite(usage.cost)) return usage.cost;
  const price = PRICES[model];
  return price ? ((usage.prompt_tokens ?? 0) * price[0] + (usage.completion_tokens ?? 0) * price[1]) / 1e6 : 0;
}

export function recordSpend(model: string, usage: Usage | null | undefined) {
  if (!model || !usage) return;
  const usd = costOf(model, usage);
  const l = ledger();
  const entry = (l.models[model] ??= { usd: 0, requests: 0 });
  entry.usd += usd;
  entry.requests += 1;
  save();
}

export function spentToday(model: string) {
  return ledger().models[model]?.usd ?? 0;
}

export function overBudget(model: string, limitUsd = dailyLimitUsd()) {
  return spentToday(model) >= limitUsd;
}

/**
 * Teto próprio do Kally Coding (KALLY_CODING_MAX_USD_PER_DAY, padrão US$ 0,30, decisão do dono do projeto em 18/11/2026):
 * ele gasta mais por pedido (artefatos longos); passado o teto, os pedidos voltam ao modelo principal.
 */
export const codingLimitUsd = () => {
  const v = Number(process.env.KALLY_CODING_MAX_USD_PER_DAY);
  return Number.isFinite(v) && v > 0 ? v : 0.3;
};

/**
 * Teto do dia de um modelo do catálogo LPF. Camada externa: KALLY_EXTERNAL_MAX_USD_PER_DAY, sem padrão (o dono do projeto
 * decide o valor; sem ele, teto 0 = a externa nunca é chamada). O Kally Coding mantém o teto dele; o resto, o diário comum.
 */
export function apiLimitUsd(model: string): number {
  const entry = [...CATALOG, ...MANUAL_ONLY].find((m) => m.id === model);
  if (entry?.tier === "externa") {
    const v = Number(process.env.KALLY_EXTERNAL_MAX_USD_PER_DAY);
    return Number.isFinite(v) && v > 0 ? v : 0;
  }
  if (model === (process.env.KALLY_CODING_MODEL || "").trim()) return codingLimitUsd();
  return dailyLimitUsd();
}

/** Resumo do dia (painel e registro). */
export function spendSummary() {
  const l = ledger();
  return { day: l.day, limitUsd: dailyLimitUsd(), models: Object.fromEntries(Object.entries(l.models).map(([m, v]) => [m, { usd: Math.round(v.usd * 10_000) / 10_000, requests: v.requests }])) };
}
