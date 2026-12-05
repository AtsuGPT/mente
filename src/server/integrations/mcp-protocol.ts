import { z } from "zod";

/**
 * Núcleo do servidor MCP do Mente (05/12/2026): JSON-RPC 2.0 sobre HTTP, sem estado (cada POST é independente;
 * sem SSE nem sessão). Só o necessário para um cliente MCP descobrir e chamar ferramentas. Sem banco e sem Next:
 * as ferramentas chegam prontas (mcp-tools.ts), o que deixa o protocolo testável.
 */

export const SERVER_INFO = { name: "mente", title: "Mente", version: "1.0.0" };
/** Versões do protocolo que este servidor entende; responde com a do cliente quando ela está aqui. */
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

export type McpTool<A = unknown> = {
  name: string;
  title: string;
  description: string;
  args: z.ZodType<A>;
  /** Devolve o texto mostrado ao cliente. Lançar ToolError vira resposta com isError, não erro de protocolo. */
  run: (args: A) => Promise<string>;
};

export class ToolError extends Error {}

type RpcId = string | number | null;
type RpcResponse = { jsonrpc: "2.0"; id: RpcId; result?: unknown; error?: { code: number; message: string } };

const ok = (id: RpcId, result: unknown): RpcResponse => ({ jsonrpc: "2.0", id, result });
const fail = (id: RpcId, code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

export function toolList(tools: McpTool[]) {
  return tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: z.toJSONSchema(t.args, { target: "draft-7" }) }));
}

/**
 * Trata uma mensagem JSON-RPC. Devolve a resposta, ou null para notificações (sem id), que o HTTP responde com 202.
 */
export async function handleMessage(message: unknown, tools: McpTool[]): Promise<RpcResponse | null> {
  if (!message || typeof message !== "object" || (message as { jsonrpc?: unknown }).jsonrpc !== "2.0") {
    return fail(null, -32600, "Requisição JSON-RPC inválida.");
  }
  const { id, method, params } = message as { id?: RpcId; method?: unknown; params?: Record<string, unknown> };
  if (id === undefined) return null; // notificação (ex.: notifications/initialized)
  if (typeof method !== "string") return fail(id, -32600, "Requisição JSON-RPC inválida.");

  switch (method) {
    case "initialize": {
      const asked = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Mente é o sistema de notas da pessoa. Use guardar_memoria para fatos curtos e duradouros sobre ela (preferências, objetivos, contexto) " +
          "e criar_pensamento para textos, notas e conhecimento mais longos (ficam privados, em rascunho). Busque antes de criar para não duplicar.",
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: toolList(tools) });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params?.name);
      if (!tool) return fail(id, -32602, `Ferramenta desconhecida: ${String(params?.name)}`);
      const parsed = tool.args.safeParse(params?.arguments ?? {});
      if (!parsed.success) {
        const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "argumentos"}: ${i.message}`).join("; ");
        return ok(id, { content: [{ type: "text", text: `Argumentos inválidos. ${detail}` }], isError: true });
      }
      try {
        return ok(id, { content: [{ type: "text", text: await tool.run(parsed.data) }], isError: false });
      } catch (cause) {
        if (cause instanceof ToolError) return ok(id, { content: [{ type: "text", text: cause.message }], isError: true });
        throw cause;
      }
    }
    default:
      return fail(id, -32601, `Método não suportado: ${method}`);
  }
}
