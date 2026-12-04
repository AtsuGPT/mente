import "server-only";
import { db } from "@/lib/db";
import type { MemberRole } from "@/generated/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { checkLoginAllowed, clearLoginFailures, registerLoginFailure } from "@/lib/auth/rate-limit";
import { apagarArquivosDe } from "@/server/artifacts/files";
import { DEFAULT_ENVIRONMENT_ID } from "@/server/scope";

/**
 * Apagar a própria conta, de dentro do app (App Store, diretriz 5.1.1(v); LGPD, art. 18, VI).
 *
 * O que some: a conta, as participações, os pensamentos e artefatos que a pessoa criou, as conversas e memórias da
 * Kally, a base de documentos, o perfil "Como a Kally te conhece", os favoritos e os arquivos gerados que ainda estavam
 * para baixar. Os ambientes que ela criou: se ela era a única participante, o ambiente some junto; se havia outras
 * pessoas, ele passa para a mais antiga entre as de papel mais alto, e o conteúdo dos outros continua lá.
 * O que fica, sem o nome dela: as versões que ela escreveu em artefatos de outras pessoas e os convites que criou
 * (o banco já troca o autor por "ninguém" nesses dois casos).
 *
 * Tudo acontece numa transação só: ou apaga tudo, ou nada.
 */

const RANK: Record<MemberRole, number> = { OWNER: 3, ADMIN: 2, MEMBER: 1, VIEWER: 0 };

export type Herdeiro = { userId: string; role: MemberRole; createdAt: Date };
export type Destino = { environmentId: string; acao: "apagar" } | { environmentId: string; acao: "passar"; para: string };

/**
 * O que fazer com cada ambiente da pessoa: apagar (ninguém mais participa) ou passar para alguém.
 * Herdeiro: o papel mais alto e, no empate, quem entrou primeiro. Função pura, para ser testada sem banco.
 */
export function destinoDosAmbientes(ambientes: { id: string; outros: Herdeiro[] }[]): Destino[] {
  return ambientes.map(({ id, outros }) => {
    const [primeiro] = [...outros].sort((a, b) => RANK[b.role] - RANK[a.role] || a.createdAt.getTime() - b.createdAt.getTime());
    return primeiro ? { environmentId: id, acao: "passar", para: primeiro.userId } : { environmentId: id, acao: "apagar" };
  });
}

type Falha = { ok: false; status: number; error: string };

export async function apagarConta(userId: string, senha: unknown): Promise<{ ok: true } | Falha> {
  // Limite por conta: um token roubado não vira um jeito de adivinhar a senha.
  const chave = `apagar:${userId}`;
  const permitido = await checkLoginAllowed(chave);
  if (!permitido.allowed) {
    return { ok: false, status: 429, error: `Muitas tentativas. Tente novamente em ${Math.max(1, Math.ceil(permitido.retryAfterSeconds / 60))} min.` };
  }

  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true, legacyKind: true } });
  if (!user) return { ok: false, status: 401, error: "Sessão expirada. Entre novamente." };
  if (user.legacyKind || !user.passwordHash) {
    return { ok: false, status: 400, error: "Esta conta é configurada no servidor do site e não pode ser apagada pelo app." };
  }
  const texto = String(senha ?? "");
  if (texto.length < 1 || texto.length > 1024 || !(await verifyPassword(texto, user.passwordHash))) {
    await registerLoginFailure(chave);
    // 403, não 401: o app trata 401 como sessão expirada e desconectaria a pessoa por errar a senha.
    return { ok: false, status: 403, error: "Senha incorreta." };
  }
  await clearLoginFailures(chave);

  const ambientes = await db.environment.findMany({
    where: { ownerId: userId },
    select: { id: true, members: { where: { userId: { not: userId } }, select: { userId: true, role: true, createdAt: true } } },
  });
  if (ambientes.some((a) => a.id === DEFAULT_ENVIRONMENT_ID)) {
    return { ok: false, status: 400, error: "Esta conta é dona do ambiente principal do site e não pode ser apagada pelo app." };
  }
  const destinos = destinoDosAmbientes(ambientes.map((a) => ({ id: a.id, outros: a.members })));
  const apagar = destinos.filter((d) => d.acao === "apagar").map((d) => d.environmentId);
  const passar = destinos.filter((d): d is Extract<Destino, { acao: "passar" }> => d.acao === "passar");

  // Pensamentos que somem: os dela em qualquer lugar e todos os dos ambientes que somem (o banco não apaga pensamentos
  // nem pastas junto com o ambiente, por segurança, então é preciso apagar antes). Os trechos indexados pela Kally vão junto.
  const posts = await db.post.findMany({ where: { OR: [{ authorId: userId }, { environmentId: { in: apagar } }] }, select: { id: true } });
  const postIds = posts.map((p) => p.id);

  await db.$transaction([
    ...passar.flatMap((d) => [
      db.environment.update({ where: { id: d.environmentId }, data: { ownerId: d.para } }),
      db.membership.update({ where: { environmentId_userId: { environmentId: d.environmentId, userId: d.para } }, data: { role: "OWNER" } }),
    ]),
    db.kallyChunk.deleteMany({ where: { OR: [{ userId }, { kind: "post", refId: { in: postIds } }] } }),
    db.post.deleteMany({ where: { id: { in: postIds } } }),
    db.artifact.deleteMany({ where: { authorId: userId } }),
    // Pastas também não somem junto com o ambiente; o resto (convites, conversas, artefatos) o banco apaga em cascata.
    db.category.deleteMany({ where: { environmentId: { in: apagar } } }),
    db.environment.deleteMany({ where: { id: { in: apagar } } }),
    db.user.delete({ where: { id: userId } }),
  ]);

  await apagarArquivosDe(userId).catch(() => undefined);
  return { ok: true };
}
