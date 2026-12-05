import { accessFromKey } from "@/server/integrations/keys";
import { handleMessage } from "@/server/integrations/mcp-protocol";
import { mcpTools } from "@/server/integrations/mcp-tools";
import { hitWindow } from "@/server/window-counter";
import { clientIp } from "../mobile/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Servidor MCP do Mente (Streamable HTTP, sem estado). Autenticação: "Authorization: Bearer mm_…", uma chave de
 * integração criada pela pessoa no app (Ambiente → Integrações). A chave vale para um ambiente e age em nome dela.
 */

const PER_MINUTE = 120;
const MAX_BYTES = 512_000;

const rpcError = (status: number, code: number, message: string, headers: HeadersInit = {}) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { "Cache-Control": "no-store", ...headers } });

export async function POST(request: Request) {
  // Antes de olhar a chave: tentativas com chave errada também contam (por IP).
  const window = await hitWindow(`mcp:${clientIp(request)}`, 60_000);
  if (window.count > PER_MINUTE) {
    return rpcError(429, -32000, "Muitas requisições. Espere um minuto.", { "Retry-After": String(Math.ceil((window.resetAt - Date.now()) / 1000)) });
  }

  const access = await accessFromKey(request.headers.get("authorization"));
  if (!access?.userId) {
    return rpcError(401, -32001, "Chave de integração ausente, inválida ou revogada.", { "WWW-Authenticate": 'Bearer realm="mente"' });
  }

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return rpcError(413, -32600, "Requisição grande demais.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return rpcError(400, -32700, "JSON inválido.");
  }

  const tools = mcpTools(access);
  const messages = Array.isArray(body) ? body : [body];
  const responses = [];
  for (const message of messages) {
    try {
      const response = await handleMessage(message, tools);
      if (response) responses.push(response);
    } catch (cause) {
      console.error("MCP:", cause);
      const id = (message as { id?: string | number })?.id ?? null;
      responses.push({ jsonrpc: "2.0", id, error: { code: -32603, message: "Erro interno." } });
    }
  }
  if (!responses.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? responses : responses[0], { headers: { "Cache-Control": "no-store" } });
}

/** Sem stream do servidor para o cliente: o transporte Streamable HTTP aceita 405 aqui. */
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
