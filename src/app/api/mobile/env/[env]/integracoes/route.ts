import { createKey, listKeys } from "@/server/integrations/keys";
import { envAccess, error, json, readJson, type EnvContext } from "../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Chaves de integração (MCP) da própria pessoa neste ambiente. Ninguém mais lista, cria ou revoga. */
export async function GET(_request: Request, context: EnvContext) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId || access.role === "DEV") return error("Entre com sua conta neste ambiente para ver as integrações.", 401);
  return json({ keys: await listKeys(access.environment.id, access.userId) });
}

/** Cria uma chave. A resposta traz a chave inteira uma única vez; depois só o começo dela aparece. */
export async function POST(request: Request, context: EnvContext) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId || access.role === "DEV") return error("Entre com sua conta neste ambiente para criar uma integração.", 401);
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const name = typeof body.name === "string" ? body.name : "";
  const result = await createKey(access.environment.id, access.userId, name);
  if ("error" in result) return error(result.error, 422);
  return json(result, { status: 201 });
}

export { preflight as OPTIONS } from "../../../_lib/http";
