import "server-only";
import { clearWindow, hitWindow, peekWindow } from "@/server/window-counter";

/**
 * Limitador das tentativas de login e dos cadastros. Desde a Tarefa 7 (28/11/2026) fica no Redis quando há
 * (src/server/window-counter.ts): vale para todas as instâncias e não zera quando o site é publicado de novo. Sem
 * Redis, em memória, como antes.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/**
 * Cadastros por IP na janela: 5 por padrão. REGISTER_MAX_PER_WINDOW permite subir o limite temporariamente (ex.:
 * para criar as contas de uma simulação) sem afrouxar a proteção do login, que continua com MAX_ATTEMPTS.
 */
function maxFor(key: string) {
  if (!key.startsWith("register:")) return MAX_ATTEMPTS;
  const configured = Number(process.env.REGISTER_MAX_PER_WINDOW);
  return Number.isInteger(configured) && configured > 0 ? configured : MAX_ATTEMPTS;
}

const windowKey = (key: string) => `login:${key}`;

export async function checkLoginAllowed(key: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { count, resetAt } = await peekWindow(windowKey(key));
  if (count >= maxFor(key)) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) };
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function registerLoginFailure(key: string) {
  await hitWindow(windowKey(key), WINDOW_MS);
}

export async function clearLoginFailures(key: string) {
  await clearWindow(windowKey(key));
}
