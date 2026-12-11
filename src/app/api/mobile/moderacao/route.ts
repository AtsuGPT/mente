import { listarDenuncias, podeModerar } from "@/server/moderacao";
import { error, json, requireUser } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fila de denúncias abertas. Só o administrador da plataforma. */
export async function GET() {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  if (!(await podeModerar(userId))) return error("Só o administrador vê as denúncias.", 403);
  return json({ denuncias: await listarDenuncias() });
}

export { preflight as OPTIONS } from "../_lib/http";
