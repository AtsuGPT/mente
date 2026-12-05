import { createHash, randomBytes } from "node:crypto";

/**
 * Formato das chaves de integração (MCP): "mm_" + 32 bytes aleatórios em base64url. O banco guarda só o SHA-256;
 * o prefixo (primeiros caracteres) serve para a pessoa reconhecer a chave na lista. Sem banco: testável.
 */
export const KEY_PREFIX = "mm_";
const KEY_PATTERN = /^mm_[A-Za-z0-9_-]{43}$/;

export function newKey(): { key: string; prefix: string; hash: string } {
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  return { key, prefix: key.slice(0, 9), hash: hashKey(key) };
}

export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Lê "Authorization: Bearer mm_…" e devolve a chave só se tiver o formato certo. */
export function keyFromAuthorization(header: string | null): string | null {
  if (!header?.startsWith("Bearer ")) return null;
  const key = header.slice(7).trim();
  return KEY_PATTERN.test(key) ? key : null;
}
