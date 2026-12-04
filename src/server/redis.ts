import "server-only";
import { createClient } from "redis";

/**
 * Redis do Minha Mente (Tarefa 7, 28/11/2026): estado curto que precisa sobreviver a uma publicação e valer igual para
 * todas as instâncias do site — limites por pessoa e por IP, tentativas de login, conversas em andamento e gasto do dia.
 *
 * O Redis nunca é obrigatório. Sem REDIS_URL (testes, dev sem Docker) ou com ele fora do ar, redis() devolve null e
 * cada módulo usa a própria memória, como antes. Por isso os comandos falham rápido (sem fila enquanto reconecta e com
 * prazo curto): um Redis lento não pode segurar uma resposta da Kally.
 *
 * Todas as chaves começam com "mm:" e têm prazo de validade; nada aqui é dado que precise de backup.
 */

/** Prazo de cada comando: acima disso a chamada falha e o código cai para a memória. */
const COMMAND_TIMEOUT_MS = 400;

const make = (url: string) =>
  createClient({
    url,
    disableOfflineQueue: true,
    commandOptions: { timeout: COMMAND_TIMEOUT_MS },
    socket: {
      connectTimeout: 1_500,
      // Tenta de novo para sempre, com espera crescente até 5 s: o Redis volta sozinho quando o container sobe.
      reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 5_000),
    },
  });
type Client = ReturnType<typeof make>;
type Entry = { client: Client; firstWait: Promise<void> | null };
type Registry = { __mmRedis?: Entry | null; __mmRedisLoggedAt?: number };
const registry = globalThis as typeof globalThis & Registry;

function log(error: unknown) {
  // Um aviso por minuto no máximo: com o Redis fora, cada tentativa de reconexão gera um erro.
  const now = Date.now();
  if (now - (registry.__mmRedisLoggedAt ?? 0) < 60_000) return;
  registry.__mmRedisLoggedAt = now;
  console.warn(`[redis] indisponível, usando a memória: ${error instanceof Error ? error.message : String(error)}`);
}

function start() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  const client = make(url);
  client.on("error", log);
  const entry: Entry = { client, firstWait: null };
  const ready = client.connect().then(
    () => undefined,
    (error) => log(error),
  );
  entry.firstWait = Promise.race([ready, new Promise<void>((r) => setTimeout(r, 1_500).unref?.())]).then(() => {
    entry.firstWait = null;
  });
  return entry;
}

/**
 * O cliente pronto para uso, ou null (sem REDIS_URL, ainda conectando ou fora do ar). Quem recebe null usa a memória.
 * A primeira chamada espera a conexão por até ~1,5 s; depois disso nunca espera.
 */
export async function redis(): Promise<Client | null> {
  if (registry.__mmRedis === undefined) registry.__mmRedis = start();
  const entry = registry.__mmRedis;
  if (!entry) return null;
  // Com o Redis fora do ar, connect() fica tentando para sempre: só a primeira espera (todas as chamadas que chegarem
  // juntas no início do processo) dura até 1,5 s; depois, Redis fora = memória na hora, sem atraso nenhum.
  if (!entry.client.isReady && entry.firstWait) await entry.firstWait;
  return entry.client.isReady ? entry.client : null;
}

/** Executa um comando no Redis; null se não houver Redis ou o comando falhar (aí vale a memória). */
export async function withRedis<T>(fn: (client: Client) => Promise<T>): Promise<T | null> {
  const client = await redis();
  if (!client) return null;
  try {
    return await fn(client);
  } catch (error) {
    log(error);
    return null;
  }
}

/** Dia de hoje no horário de Brasília (AAAA-MM-DD), usado nas chaves do gasto do dia. */
export const brasiliaDay = (at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(at);

/** Fecha a conexão (testes e scripts, para o processo poder terminar). */
export async function closeRedis() {
  const entry = registry.__mmRedis;
  registry.__mmRedis = undefined;
  if (entry?.client.isOpen) await entry.client.close();
}
