import "server-only";
import { db } from "@/lib/db";
import { isAccessError, resolveAccess, type Access } from "@/server/environments";
import { hashKey, keyFromAuthorization, newKey } from "./key-format";

/** Chaves ativas por pessoa e ambiente: o bastante para alguns computadores, pouco para virar um vazamento grande. */
const MAX_ACTIVE = 10;
/** Não regrava lastUsedAt a cada chamada: uma vez por minuto basta para a lista mostrar "usada agora". */
const TOUCH_EVERY_MS = 60_000;

export type IntegrationKeyRow = { id: string; name: string; prefix: string; lastUsedAt: Date | null; revokedAt: Date | null; createdAt: Date };
const rowSelect = { id: true, name: true, prefix: true, lastUsedAt: true, revokedAt: true, createdAt: true } as const;

export async function listKeys(environmentId: string, userId: string): Promise<IntegrationKeyRow[]> {
  return db.integrationKey.findMany({ where: { environmentId, userId }, select: rowSelect, orderBy: { createdAt: "desc" } });
}

/** Cria a chave e devolve o texto dela UMA vez (o banco só guarda o hash). */
export async function createKey(environmentId: string, userId: string, name: string): Promise<{ key: string; row: IntegrationKeyRow } | { error: string }> {
  const active = await db.integrationKey.count({ where: { environmentId, userId, revokedAt: null } });
  if (active >= MAX_ACTIVE) return { error: `Você já tem ${MAX_ACTIVE} chaves ativas neste ambiente. Revogue uma antes de criar outra.` };
  const { key, prefix, hash } = newKey();
  const row = await db.integrationKey.create({
    data: { environmentId, userId, name: name.trim().slice(0, 60) || "Integração", prefix, hash },
    select: rowSelect,
  });
  return { key, row };
}

export async function revokeKey(environmentId: string, userId: string, id: string): Promise<boolean> {
  const { count } = await db.integrationKey.updateMany({ where: { id, environmentId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  return count > 0;
}

/**
 * Acesso de quem chama com a chave: a mesma checagem de permissões do app (resolveAccess), de modo que sair do
 * ambiente ou perder um papel vale na hora para a integração também. Nulo = chave ausente, inválida ou revogada.
 */
export async function accessFromKey(authorization: string | null): Promise<Access | null> {
  const key = keyFromAuthorization(authorization);
  if (!key) return null;
  const found = await db.integrationKey.findUnique({ where: { hash: hashKey(key) }, select: { id: true, userId: true, environmentId: true, revokedAt: true, lastUsedAt: true } });
  if (!found || found.revokedAt) return null;
  const access = await resolveAccess(found.environmentId, found.userId);
  if (isAccessError(access)) return null;
  if (!found.lastUsedAt || Date.now() - found.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    void db.integrationKey.update({ where: { id: found.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return access;
}
