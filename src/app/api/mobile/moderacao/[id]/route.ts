import { podeModerar, resolverDenuncia } from "@/server/moderacao";
import { error, json, readJson, requireUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Resolver uma denúncia: { acao: "ocultar" | "manter" }. Só o administrador da plataforma. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  if (!(await podeModerar(userId))) return error("Só o administrador resolve denúncias.", 403);
  const { id } = await context.params;
  const body = await readJson(request, 1024);
  if (body instanceof Response) return body;
  if (body.acao !== "ocultar" && body.acao !== "manter") return error("Ação inválida.", 400);
  return (await resolverDenuncia(id, body.acao)) ? json({ ok: true }) : error("Denúncia não encontrada.", 404);
}

export { preflight as OPTIONS } from "../../_lib/http";
