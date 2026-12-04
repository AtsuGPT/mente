import { apagarConta } from "@/server/conta";
import { error, json, readJson, requireUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Apagar a própria conta (App Store 5.1.1(v)). Pede a senha de novo: um celular destravado não basta. */
export async function POST(request: Request) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  const body = await readJson(request, 4096);
  if (body instanceof Response) return body;
  const result = await apagarConta(userId, body.senha);
  return result.ok ? json({ ok: true }) : error(result.error, result.status);
}

export { preflight as OPTIONS } from "../../_lib/http";
