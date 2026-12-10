import { revokeMobileSessions } from "@/lib/auth/session";
import { json, requireUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sair: invalida no servidor todos os tokens da pessoa (todos os aparelhos). Sem isso, um token copiado continuaria
 * valendo até expirar, mesmo depois de a pessoa sair.
 */
export async function POST() {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  await revokeMobileSessions(userId);
  return json({ ok: true });
}

export { preflight as OPTIONS } from "../../_lib/http";
