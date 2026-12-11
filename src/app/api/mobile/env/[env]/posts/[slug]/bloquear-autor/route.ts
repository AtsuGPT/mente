import { SLUG_PATTERN } from "@/lib/slug";
import { getPublishedPostBySlug } from "@/server/posts";
import { bloquearAutor } from "@/server/moderacao";
import { envAccess, error, json, requireUser } from "../../../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ env: string; slug: string }> };

/** Bloquear quem escreveu o pensamento (App Store 1.2): os pensamentos dessa conta somem para quem bloqueou. */
export async function POST(_request: Request, context: Context) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  const { slug } = await context.params;
  if (!SLUG_PATTERN.test(slug)) return error("Pensamento não encontrado.", 404);
  const post = await getPublishedPostBySlug(slug, access.scope);
  if (!post) return error("Pensamento não encontrado.", 404);
  if (!(await bloquearAutor(post.id, userId))) return error("Não dá para bloquear o autor deste pensamento.", 400);
  return json({ ok: true });
}

export { preflight as OPTIONS } from "../../../../../_lib/http";
