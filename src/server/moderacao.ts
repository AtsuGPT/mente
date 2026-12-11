import "server-only";
import { db } from "@/lib/db";

/**
 * Moderação do que as pessoas publicam (App Store, diretriz 1.2: filtro, denúncia, bloqueio e contato publicado).
 *
 * - Filtro: `conteudoBarrado()` recusa ao salvar um pensamento com termos de ódio ou ofensa grave (validation.ts).
 * - Denúncia: quem denuncia deixa de ver o pensamento na hora. A denúncia avisa o administrador pelo ntfy
 *   (MODERACAO_NTFY_TOPICO) e entra na fila de `listarDenuncias()`. A Apple espera resposta em até 24 h.
 * - Bloqueio: quem bloqueia deixa de ver os pensamentos da outra conta em todos os ambientes.
 * Tudo some com a conta (onDelete: Cascade em Report e Block).
 */

export { conteudoBarrado } from "./filtro-conteudo";

export const MOTIVOS = ["spam", "ofensivo", "assedio", "ilegal", "outro"] as const;
export type Motivo = (typeof MOTIVOS)[number];

/** O que some só para quem lê: autores que ela bloqueou e pensamentos que ela denunciou. */
export async function ocultosPara(userId: string | null): Promise<{ hiddenAuthorIds?: string[]; hiddenPostIds?: string[] }> {
  if (!userId) return {};
  // Roda em toda leitura de ambiente: se a migração da moderação ainda não rodou, segue sem ocultar em vez de derrubar o app.
  const [bloqueios, denuncias] = await Promise.all([
    db.block.findMany({ where: { blockerId: userId }, select: { blockedId: true } }),
    db.report.findMany({ where: { reporterId: userId }, select: { postId: true } }),
  ]).catch((cause: unknown) => {
    console.error("[moderacao] ocultosPara falhou (migração 20261211000000_moderacao aplicada?)", cause);
    return [[], []] as [{ blockedId: string }[], { postId: string }[]];
  });
  return {
    ...(bloqueios.length ? { hiddenAuthorIds: bloqueios.map((b) => b.blockedId) } : {}),
    ...(denuncias.length ? { hiddenPostIds: denuncias.map((d) => d.postId) } : {}),
  };
}

/** Aviso ao administrador. Sem dado de ninguém: só que chegou uma denúncia (o tópico do ntfy funciona como senha). */
async function avisar() {
  const topico = process.env.MODERACAO_NTFY_TOPICO?.trim();
  if (!topico) return;
  const servidor = (process.env.MODERACAO_NTFY_SERVIDOR?.trim() || "https://ntfy.sh").replace(/\/+$/, "");
  try {
    await fetch(servidor, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: topico, title: "Minha Mente: nova denúncia", message: "Abra Conta › Denúncias no app. A Apple espera resposta em até 24 h.", priority: 4, tags: ["warning"] }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // a denúncia já foi gravada e aparece na fila; o aviso é só um atalho
  }
}

export async function denunciar(postId: string, reporterId: string, motivo: string, detalhe: string) {
  const reason: Motivo = (MOTIVOS as readonly string[]).includes(motivo) ? (motivo as Motivo) : "outro";
  const details = detalhe.trim().slice(0, 1000);
  await db.report.upsert({
    where: { postId_reporterId: { postId, reporterId } },
    create: { postId, reporterId, reason, details },
    update: { reason, details, outcome: null, resolvedAt: null },
  });
  await avisar();
}

/** Bloqueia o autor de um pensamento. Devolve false quando não há autor ou é a própria pessoa. */
export async function bloquearAutor(postId: string, blockerId: string) {
  const post = await db.post.findUnique({ where: { id: postId }, select: { authorId: true } });
  if (!post?.authorId || post.authorId === blockerId) return false;
  await db.block.upsert({
    where: { blockerId_blockedId: { blockerId, blockedId: post.authorId } },
    create: { blockerId, blockedId: post.authorId },
    update: {},
  });
  return true;
}

export async function listarBloqueios(blockerId: string) {
  const rows = await db.block.findMany({
    where: { blockerId },
    select: { createdAt: true, blocked: { select: { id: true, username: true, displayName: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({ ...r.blocked, desde: r.createdAt }));
}

export async function desbloquear(blockerId: string, blockedId: string) {
  await db.block.deleteMany({ where: { blockerId, blockedId } });
}

/* ----------------------- Fila do administrador ----------------------- */

/** Só o administrador da plataforma (conta do .env, a mesma regra de isPlatformDev em environments.ts). */
export async function podeModerar(userId: string | null) {
  if (!userId) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { legacyKind: true } });
  return user?.legacyKind === "ADMIN";
}

/** Denúncias abertas, as mais antigas primeiro, com o pensamento para decidir sem sair da tela. */
export async function listarDenuncias() {
  const rows = await db.report.findMany({
    where: { resolvedAt: null },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      reason: true,
      details: true,
      createdAt: true,
      post: {
        select: {
          id: true,
          title: true,
          content: true,
          status: true,
          environment: { select: { name: true } },
          author: { select: { username: true, displayName: true } },
        },
      },
    },
  });
  return rows.map((r) => ({ ...r, post: { ...r.post, content: r.post.content.slice(0, 2000) } }));
}

/**
 * "ocultar" tira o pensamento do ar para todos (volta a rascunho: o autor ainda o vê e pode editar) e fecha todas as
 * denúncias dele; "manter" fecha só esta.
 */
export async function resolverDenuncia(id: string, acao: "ocultar" | "manter") {
  const report = await db.report.findUnique({ where: { id }, select: { postId: true } });
  if (!report) return false;
  const now = new Date();
  if (acao === "ocultar") {
    await db.$transaction([
      db.post.update({ where: { id: report.postId }, data: { status: "DRAFT" } }),
      db.report.updateMany({ where: { postId: report.postId, resolvedAt: null }, data: { outcome: "ocultado", resolvedAt: now } }),
    ]);
  } else {
    await db.report.update({ where: { id }, data: { outcome: "mantido", resolvedAt: now } });
  }
  return true;
}
