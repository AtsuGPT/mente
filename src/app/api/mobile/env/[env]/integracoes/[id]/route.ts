import { revokeKey } from "@/server/integrations/keys";
import { envAccess, error, json } from "../../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ env: string; id: string }> };

/** Revoga a chave (para de funcionar na hora; o registro fica). */
export async function DELETE(_request: Request, context: Context) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId) return error("Entre com sua conta para revogar a integração.", 401);
  const { id } = await context.params;
  return (await revokeKey(access.environment.id, access.userId, id)) ? json({ ok: true }) : error("Chave não encontrada.", 404);
}

export { preflight as OPTIONS } from "../../../../_lib/http";
