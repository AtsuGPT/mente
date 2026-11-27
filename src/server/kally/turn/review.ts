import "server-only";
import { canEditPost, type Access } from "@/server/environments";
import { getAdminPost, getPublishedPostBySlug } from "@/server/posts";
import { textField } from "./helpers";

export type ReviewTarget = { kind: "textual" | "intelectual"; text: string; postId: string | null; slug: string | null };

/**
 * Texto que a Kally vai revisar (modo Revisar): só o que esta pessoa pode ler. Pensamento pelo id (rascunho próprio ou
 * que ela pode editar), pelo slug (publicado e visível para ela), colado no pedido ou, no Automático, a própria mensagem
 * longa. Sem texto: null (a Kally pede, com naturalidade, que a pessoa cole ou escolha um pensamento).
 */
export async function reviewTarget(access: Access, raw: unknown, message: string): Promise<ReviewTarget | "nao-encontrado" | null> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = r.kind === "textual" ? "textual" : "intelectual";
  if (typeof r.postId === "string") {
    const post = await getAdminPost(r.postId, access.environment.id);
    if (!post || !canEditPost(access, post)) return "nao-encontrado";
    return { kind, text: `# ${post.title}

${post.content}`, postId: post.id, slug: post.slug };
  }
  if (typeof r.slug === "string") {
    const post = await getPublishedPostBySlug(r.slug, access.scope);
    if (!post) return "nao-encontrado";
    return { kind, text: `# ${post.title}

${post.content}`, postId: null, slug: post.slug };
  }
  if (textField(r.text, 20_000)) return { kind, text: textField(r.text, 20_000), postId: null, slug: null };
  // Automático/Revisar com o texto colado na própria mensagem.
  if (message.length > 400) return { kind, text: message, postId: null, slug: null };
  return null;
}
