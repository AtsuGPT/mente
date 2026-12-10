import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { ROLES, type Role } from "./role";
import { db } from "@/lib/db";
import {
  ACCESS_COOKIE,
  SESSION_COOKIE,
  verifyAccessToken,
  verifyMobileToken,
  verifySessionToken,
  signMobileToken,
  type MobilePayload,
  type SessionPayload,
} from "./token";

/** Token do app para a pessoa, com a versão de sessão atual dela (login e cadastro). */
export async function issueMobileToken(userId: string, secret: string): Promise<string> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { sessionVersion: true } });
  return signMobileToken({ uid: userId, sv: user?.sessionVersion ?? 0 }, secret);
}

/** Sair de todos os aparelhos: os tokens já emitidos para a pessoa deixam de valer. */
export async function revokeMobileSessions(userId: string): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
}

/** Pessoa do app mobile ("Authorization: Bearer"). Memoizado por requisição. */
export const getMobileUser = cache(async (): Promise<MobilePayload | null> => {
  const authorization = (await headers()).get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const payload = await verifyMobileToken(authorization.slice(7).trim(), process.env.SESSION_SECRET);
  if (!payload) return null;
  // A conta precisa continuar existindo, e o token precisa ser da versão de sessão atual (sair revoga os anteriores).
  const user = await db.user.findUnique({ where: { id: payload.uid }, select: { sessionVersion: true } });
  return user && user.sessionVersion === (payload.sv ?? 0) ? payload : null;
});

/**
 * Papel do app no site, só para LER o ambiente original ("mente"): participantes
 * contam como INTIMO (veem os privados), os demais como convidado. Nunca ADMIN:
 * as ações de administração do site exigem o cookie de sessão.
 */
const getMobileSiteRole = cache(async (): Promise<Role | null> => {
  const user = await getMobileUser();
  if (!user) return null;
  const member = await db.membership.findUnique({
    where: { environmentId_userId: { environmentId: "mente", userId: user.uid } },
    select: { id: true },
  });
  return member ? ROLES.INTIMATE : ROLES.GUEST;
});

/** Sessão atual (ou null). Memoizada por requisição. */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const jar = await cookies();
  const session = await verifySessionToken(jar.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET);
  if (!session) return null;
  // O e-mail da sessão precisa continuar sendo o do administrador configurado.
  return session.email === process.env.ADMIN_EMAIL ? session : null;
});

export const getAccessRole = cache(async (): Promise<Role | null> => {
  const jar = await cookies();
  const role =
    (await verifyAccessToken(jar.get(ACCESS_COOKIE)?.value, process.env.SESSION_SECRET)) ??
    (await getMobileSiteRole());
  if (!role) return null;
  if (role === "ADMIN") return (await getSession()) ? role : null;
  return role;
});
