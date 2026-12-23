import "server-only";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { CATALOG, MANUAL_ONLY, TUTORS } from "./catalog";
import { addPersonSpend } from "./person-spend";
import { brasiliaDay, withRedis } from "@/server/redis";

/**
 * Gasto do dia com as APIs pagas por uso (Kally 32 e Kally 1.5 no OpenRouter), por modelo. Cada modelo tem um teto
 * diário (KALLY_API_MAX_USD_PER_DAY, padrão US$ 1, decisão do dono do projeto em 13/11/2026): passou dele, o modelo
 * sai de cena até o dia seguinte (horário de Brasília) e a Kally desce um degrau: Kally 32 → Kally 1.5 pela API →
 * Qwen no PC (o último recurso).
 *
 * O custo vem da própria API (usage.cost do OpenRouter); sem ele, uma estimativa pelos tokens (PRICES). O total
 * fica em logs/kally-gasto.json, para um reinício do site não zerar a conta do dia. Pedidos que já estavam em
 * andamento quando o teto foi atingido terminam normalmente (passam do teto por frações de centavo).
 *
 * Redis (Tarefa 7, 28/11/2026): com REDIS_URL, cada gasto também é somado no Redis (chave do dia, some em 3 dias), e a
 * cada 5 s a memória fica com o maior valor entre ela e o Redis. Assim o teto vale para todas as instâncias do site
 * juntas, e a conta não depende do arquivo. A leitura (overBudget) continua sendo da memória, sem esperar a rede: com
 * várias instâncias, o teto pode passar por até 5 s de pedidos. O arquivo continua sendo gravado como reserva para
 * quando o Redis estiver fora; na primeira vez que o Redis é usado num dia, o que já estava no arquivo é copiado para lá.
 */

const FILE = () => path.join(process.cwd(), "logs", "kally-gasto.json");

/**
 * US$ por milhão de tokens (entrada, saída), só para estimar quando a API não informa o custo. Vem do catálogo do
 * roteador LPF (catalog.ts, preços do OpenRouter de 27/11/2026; o DeepSeek estava aqui a 0,02/0,11, hoje 0,15/0,60).
 */
const PRICES: Record<string, [number, number]> = Object.fromEntries([...CATALOG, ...MANUAL_ONLY, ...TUTORS].map((m) => [m.id, m.price]));

export const dailyLimitUsd = () => {
  const v = Number(process.env.KALLY_API_MAX_USD_PER_DAY);
  return Number.isFinite(v) && v > 0 ? v : 1;
};

const today = () => brasiliaDay();

type Ledger = { day: string; models: Record<string, { usd: number; requests: number }> };
type Registry = { __kallySpend?: Ledger; __kallySpendTimer?: ReturnType<typeof setTimeout>; __kallySpendSync?: ReturnType<typeof setInterval>; __kallySpendSeeded?: boolean };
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
  startSync();
  return registry.__kallySpend;
}

// ——— Redis: soma compartilhada do dia
const SYNC_MS = 5_000;
const KEEP_S = 3 * 86_400;
const dayKey = (day: string) => `mm:kally:gasto:${day}`;
// Os ids dos modelos têm "/" e ":"; a barra vertical não aparece neles.
const usdField = (model: string) => `${model}|usd`;
const countField = (model: string) => `${model}|pedidos`;

function startSync() {
  if (registry.__kallySpendSync || !process.env.REDIS_URL?.trim()) return;
  registry.__kallySpendSync = setInterval(() => void syncFromRedis(), SYNC_MS);
  registry.__kallySpendSync.unref?.();
  void syncFromRedis();
}

/** Junta o Redis na memória (o maior valor de cada modelo; as somas do dia só crescem). Exportada para os testes. */
export async function syncFromRedis() {
  const l = registry.__kallySpend;
  if (!l) return;
  const day = l.day;
  // Cópia inicial: só na primeira sincronização do processo, com o que veio do arquivo. A foto é tirada antes de
  // qualquer espera: o que for somado depois já vai para o Redis pelo recordSpend e não pode entrar duas vezes.
  // Nas outras sincronizações (inclusive na virada do dia) a chave ":copiado" só é marcada: o que este processo
  // somou já está no Redis, e um processo novo que leia o arquivo não pode copiar de novo.
  const first = !registry.__kallySpendSeeded;
  registry.__kallySpendSeeded = true;
  const snapshot = first ? Object.entries(l.models).map(([model, v]) => [model, { ...v }] as const) : [];
  const remote = await withRedis(async (r) => {
    const seed = await r.set(`${dayKey(day)}:copiado`, "1", { condition: "NX", expiration: { type: "EX", value: KEEP_S } });
    if (seed === "OK" && snapshot.length) {
      const multi = r.multi();
      for (const [model, v] of snapshot) multi.hIncrByFloat(dayKey(day), usdField(model), v.usd).hIncrBy(dayKey(day), countField(model), v.requests);
      await multi.expire(dayKey(day), KEEP_S).exec();
    }
    return r.hGetAll(dayKey(day));
  });
  if (!remote || registry.__kallySpend?.day !== day) return;
  for (const [field, value] of Object.entries(remote)) {
    const cut = field.lastIndexOf("|");
    const model = field.slice(0, cut);
    const n = Number(value);
    if (cut <= 0 || !Number.isFinite(n)) continue;
    const entry = (l.models[model] ??= { usd: 0, requests: 0 });
    if (field.endsWith("|usd")) entry.usd = Math.max(entry.usd, n);
    else entry.requests = Math.max(entry.requests, n);
  }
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
  addPersonSpend(usd);
  save();
  const key = dayKey(l.day);
  void withRedis((r) => r.multi().hIncrByFloat(key, usdField(model), usd).hIncrBy(key, countField(model), 1).expire(key, KEEP_S).exec());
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
