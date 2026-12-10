import { conversationTraces } from "@/server/kally/trace";
import { envAccess, error, json } from "../../../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ env: string; id: string }> };

/**
 * Inspetor de contexto (trace.ts): o que entrou no prompt de cada resposta desta conversa, por componente, e o que ficou
 * de fora. Só a dona da conversa ou o dev da plataforma; ?limite=N (1 a 100, padrão 20). O texto do prompt só aparece
 * se foi guardado (servidor de avaliação).
 */
export async function GET(request: Request, context: Context) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId) return error("Entre com sua conta para ver o contexto da Kally.", 401);
  const limit = Number(new URL(request.url).searchParams.get("limite")) || undefined;
  const traces = await conversationTraces({ environmentId: access.environment.id, userId: access.userId, conversationId: (await context.params).id, platformDev: access.platformDev, limit });
  return traces ? json({ traces }) : error("Conversa não encontrada.", 404);
}

export { preflight as OPTIONS } from "../../../../../_lib/http";
