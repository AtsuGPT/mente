import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { db } from "@/lib/db";
import { brasiliaDay } from "@/server/redis";

/**
 * Gasto de IA por pessoa e por mês (23/12/2026, decisão do dono do projeto: cerca de R$ 30 de IA por pessoa por mês no plano
 * mais barato). Conta tudo o que o turno gastou na API (resposta, corretor, interpretador, consertos), não só a resposta:
 * a rota da Kally diz de quem é o turno (chargeTo) e o recordSpend de spend.ts soma aqui.
 *
 *   KALLY_PERSON_MAX_BRL_PER_MONTH   padrão 30. Passou dele, a pessoa continua conversando, sem o modelo da professora.
 *   KALLY_BRL_PER_USD                padrão 6: câmbio de 22/12/2026 (5,68) mais a taxa de 5,5% do OpenRouter na compra de créditos.
 */
const payer = new AsyncLocalStorage<string>();

/** Daqui até o fim deste pedido (inclusive o streaming), o gasto é desta pessoa. */
export const chargeTo = (userId: string) => payer.enterWith(userId);

const positive = (raw: string | undefined, fallback: number) => (Number(raw) > 0 && Number.isFinite(Number(raw)) ? Number(raw) : fallback);

/** O limite do mês em US$ (a API cobra em dólar). */
export const personLimitUsd = () => positive(process.env.KALLY_PERSON_MAX_BRL_PER_MONTH, 30) / positive(process.env.KALLY_BRL_PER_USD, 6);

const month = () => brasiliaDay().slice(0, 7);

export function addPersonSpend(usd: number) {
  const userId = payer.getStore();
  // Os testes não abrem o banco (tests/setup-env.ts liga MM_TESTES).
  if (!userId || !(usd > 0) || process.env.MM_TESTES) return;
  const key = { userId, month: month() };
  db.kallyPersonSpend
    .upsert({ where: { userId_month: key }, create: { ...key, usd, requests: 1 }, update: { usd: { increment: usd }, requests: { increment: 1 } } })
    // a conta nunca derruba a resposta
    .catch((cause) => console.error("Gasto por pessoa: não consegui gravar:", cause instanceof Error ? cause.message : cause));
}

/** Quanto a pessoa já gastou de IA neste mês (US$, horário de Brasília). */
export async function personSpentUsd(userId: string): Promise<number> {
  return (await db.kallyPersonSpend.findUnique({ where: { userId_month: { userId, month: month() } }, select: { usd: true } }))?.usd ?? 0;
}
