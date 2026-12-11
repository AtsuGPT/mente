import { SLUG_PATTERN } from "@/lib/slug";
import { getPublishedPostBySlug } from "@/server/posts";
import { denunciar } from "@/server/moderacao";
import { envAccess, error, json, readJson, requireUser } from "../../../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ env: string; slug: string }> };

/** Denunciar um pensamento (App Store 1.2): { motivo, detalhe }. Some na hora para quem denunciou. */
export async function POST(request: Request, context: Context) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  const { slug } = await context.params;
  if (!SLUG_PATTERN.test(slug)) return error("Pensamento não encontrado.", 404);
  const post = await getPublishedPostBySlug(slug, access.scope);
  if (!post) return error("Pensamento não encontrado.", 404);
  const body = await readJson(request, 4096);
  if (body instanceof Response) return body;
  await denunciar(post.id, userId, String(body.motivo ?? ""), String(body.detalhe ?? ""));
  return json({ ok: true });
}

export { preflight as OPTIONS } from "../../../../../_lib/http";
