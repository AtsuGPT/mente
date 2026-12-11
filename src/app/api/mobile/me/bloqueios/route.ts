import { listarBloqueios } from "@/server/moderacao";
import { json, requireUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Contas que a pessoa bloqueou. */
export async function GET() {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  return json({ bloqueios: await listarBloqueios(userId) });
}

export { preflight as OPTIONS } from "../../_lib/http";
