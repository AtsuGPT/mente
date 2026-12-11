import { desbloquear } from "@/server/moderacao";
import { error, json, requireUser } from "../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Desbloquear uma conta. */
export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  const { userId: blockedId } = await context.params;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(blockedId)) return error("Conta não encontrada.", 404);
  await desbloquear(userId, blockedId);
  return json({ ok: true });
}

export { preflight as OPTIONS } from "../../../_lib/http";
