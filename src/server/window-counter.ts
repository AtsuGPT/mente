import "server-only";
import { withRedis } from "@/server/redis";

/**
 * Contador por janela fixa ("no máximo N em 15 min"), usado pelos limites da Kally, das leituras por IP e das
 * tentativas de login. No Redis quando há (vale para todas as instâncias e sobrevive a uma publicação); senão, em
 * memória, como era antes.
 *
 * No Redis, a janela nasce com o primeiro evento (SET NX com prazo) e o INCR conta dentro dela; os três comandos vão
 * numa transação (MULTI), então dois pedidos ao mesmo tempo nunca leem o mesmo número.
 */

export type WindowCount = { count: number; resetAt: number };

type Memory = Map<string, WindowCount>;
const registry = globalThis as typeof globalThis & { __mmWindows?: Memory };
const memory = (registry.__mmWindows ??= new Map());

const redisKey = (key: string) => `mm:janela:${key}`;

function prune(now: number) {
  if (memory.size < 1_000) return;
  for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
}

function memoryHit(key: string, windowMs: number, now: number): WindowCount {
  prune(now);
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowMs };
    memory.set(key, fresh);
    return { ...fresh };
  }
  entry.count += 1;
  return { ...entry };
}

/** Conta mais um evento na janela de `key` e devolve o total (já com este) e quando a janela termina. */
export async function hitWindow(key: string, windowMs: number): Promise<WindowCount> {
  const now = Date.now();
  const k = redisKey(key);
  const reply = await withRedis((r) => r.multi().set(k, 0, { condition: "NX", expiration: { type: "PX", value: windowMs } }).incr(k).pTTL(k).execTyped());
  if (reply) {
    const [, count, ttl] = reply;
    return { count: Number(count), resetAt: now + Math.max(0, Number(ttl)) };
  }
  return memoryHit(key, windowMs, now);
}

/** Total atual da janela de `key`, sem contar nada (0 se a janela não existe ou já acabou). */
export async function peekWindow(key: string): Promise<WindowCount> {
  const now = Date.now();
  const k = redisKey(key);
  const reply = await withRedis((r) => r.multi().get(k).pTTL(k).execTyped());
  if (reply) {
    const [value, ttl] = reply;
    return value == null || Number(ttl) <= 0 ? { count: 0, resetAt: now } : { count: Number(value), resetAt: now + Number(ttl) };
  }
  const entry = memory.get(key);
  return !entry || entry.resetAt <= now ? { count: 0, resetAt: now } : { ...entry };
}

/** Zera a janela de `key` (login certo apaga as tentativas erradas). */
export async function clearWindow(key: string) {
  memory.delete(key);
  await withRedis((r) => r.del(redisKey(key)));
}
