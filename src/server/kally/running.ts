import "server-only";
import { withRedis } from "@/server/redis";

/**
 * Respostas da Kally em andamento por conversa salva. Numa conversa salva a geração continua no servidor mesmo
 * que a pessoa saia do app ou do site (a conexão cai, o texto segue sendo escrito e é gravado no fim); quem reabre
 * a conversa vê que a Kally ainda está escrevendo (GET da conversa → generating) e o app confere até ficar pronta.
 *
 * Parar de verdade (botão "Parar" ou conversa excluída): stopRunning cancela a geração no servidor, para não gastar
 * modelo à toa (pedido do dono do projeto, 11/11/2026). A parte já escrita fica gravada.
 *
 * Onde fica (Tarefa 7, 28/11/2026): o AbortController só existe no processo que está gerando, então fica na memória
 * dele. No Redis (quando há) vai um aviso "esta conversa está sendo escrita", com prazo curto (20 s) renovado a cada
 * 5 s enquanto a geração dura. Assim:
 *   - outra instância do site também sabe que a conversa está sendo escrita;
 *   - se o processo morrer no meio (reinício, publicação), o aviso some sozinho em até 20 s, em vez de a conversa
 *     ficar "escrevendo" por 30 min sem ninguém escrevendo;
 *   - "Parar" pedido em outra instância grava uma chave de parada, que o processo que gera vê no próximo batimento.
 * Validade máxima de 30 min, por segurança, como antes.
 */
type Entry = { at: number; cancel?: AbortController };
type Registry = { __kallyRunning?: Map<string, Entry>; __kallyRunningBeat?: ReturnType<typeof setInterval> };
const registry = globalThis as typeof globalThis & Registry;
const running = (registry.__kallyRunning ??= new Map<string, Entry>());
const TTL_MS = 30 * 60_000;
const BEAT_MS = 5_000;
const BEAT_TTL_MS = 20_000;

const runKey = (id: string) => `mm:kally:escrevendo:${id}`;
const stopKey = (id: string) => `mm:kally:parar:${id}`;

function expired(entry: Entry) {
  return Date.now() - entry.at > TTL_MS;
}

/** Renova o aviso de cada geração deste processo e atende pedidos de parada vindos de outras instâncias. */
async function beat() {
  if (!running.size) {
    clearInterval(registry.__kallyRunningBeat);
    registry.__kallyRunningBeat = undefined;
    return;
  }
  const ids = [...running.keys()];
  for (const id of ids) if (expired(running.get(id)!)) running.delete(id);
  const live = ids.filter((id) => running.has(id));
  if (!live.length) return;
  const stops = await withRedis(async (r) => {
    const multi = r.multi();
    for (const id of live) multi.set(runKey(id), "1", { expiration: { type: "PX", value: BEAT_TTL_MS } }).exists(stopKey(id));
    const replies = await multi.exec();
    return live.filter((_, i) => Number(replies[i * 2 + 1]) === 1);
  });
  for (const id of stops ?? []) {
    running.get(id)?.cancel?.abort();
    running.delete(id);
    void withRedis((r) => r.del([runKey(id), stopKey(id)]));
  }
}

export function markRunning(conversationId: string, cancel?: AbortController) {
  running.set(conversationId, { at: Date.now(), cancel });
  void withRedis((r) => r.multi().del(stopKey(conversationId)).set(runKey(conversationId), "1", { expiration: { type: "PX", value: BEAT_TTL_MS } }).exec());
  if (!registry.__kallyRunningBeat) {
    registry.__kallyRunningBeat = setInterval(() => void beat(), BEAT_MS);
    registry.__kallyRunningBeat.unref?.();
  }
}

export function markDone(conversationId: string) {
  running.delete(conversationId);
  void withRedis((r) => r.del(runKey(conversationId)));
}

export async function isRunning(conversationId: string) {
  const entry = running.get(conversationId);
  if (entry) {
    if (!expired(entry)) return true;
    running.delete(conversationId);
  }
  return (await withRedis((r) => r.exists(runKey(conversationId)))) === 1;
}

/** Para a resposta em andamento desta conversa (se houver), aqui ou em outra instância. true se havia algo para parar. */
export async function stopRunning(conversationId: string) {
  const entry = running.get(conversationId);
  if (entry) {
    entry.cancel?.abort();
    running.delete(conversationId);
    void withRedis((r) => r.del(runKey(conversationId)));
    return true;
  }
  // Em outra instância: deixa o pedido de parada; quem gera vê no próximo batimento (até 5 s).
  const elsewhere = await withRedis(async (r) => {
    if ((await r.exists(runKey(conversationId))) !== 1) return false;
    await r.set(stopKey(conversationId), "1", { expiration: { type: "PX", value: 60_000 } });
    await r.del(runKey(conversationId));
    return true;
  });
  return elsewhere === true;
}
