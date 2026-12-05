import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { hashKey, keyFromAuthorization, newKey } from "@/server/integrations/key-format";
import { handleMessage, ToolError, type McpTool } from "@/server/integrations/mcp-protocol";

const eco: McpTool = {
  name: "eco",
  title: "Eco",
  description: "Devolve o texto.",
  args: z.object({ texto: z.string().min(1) }) as z.ZodType<unknown>,
  run: async (args) => {
    const { texto } = args as { texto: string };
    if (texto === "falha") throw new ToolError("falhou de propósito");
    return texto;
  },
};
const rpc = (method: string, params?: unknown, id: number | undefined = 1) => ({ jsonrpc: "2.0", id, method, params });

test("chave nova tem formato, prefixo e hash coerentes", () => {
  const { key, prefix, hash } = newKey();
  assert.match(key, /^mm_[A-Za-z0-9_-]{43}$/);
  assert.equal(prefix, key.slice(0, 9));
  assert.equal(hash, hashKey(key));
  assert.notEqual(newKey().key, key);
});

test("Authorization só aceita Bearer com chave no formato certo", () => {
  const { key } = newKey();
  assert.equal(keyFromAuthorization(`Bearer ${key}`), key);
  assert.equal(keyFromAuthorization(key), null);
  assert.equal(keyFromAuthorization("Bearer mm_curta"), null);
  assert.equal(keyFromAuthorization(null), null);
});

test("initialize responde com a versão do cliente quando suportada, e a mais nova se não", async () => {
  const a = (await handleMessage(rpc("initialize", { protocolVersion: "2025-06-18" }), [eco])) as { result: { protocolVersion: string; capabilities: object } };
  assert.equal(a.result.protocolVersion, "2025-06-18");
  assert.ok("tools" in a.result.capabilities);
  const b = (await handleMessage(rpc("initialize", { protocolVersion: "1999-01-01" }), [eco])) as { result: { protocolVersion: string } };
  assert.equal(b.result.protocolVersion, "2025-11-25");
});

test("notificação não tem resposta", async () => {
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, [eco]), null);
});

test("tools/list traz o JSON Schema dos argumentos", async () => {
  const r = (await handleMessage(rpc("tools/list"), [eco])) as { result: { tools: { name: string; inputSchema: { type: string; properties: object } }[] } };
  assert.equal(r.result.tools[0].name, "eco");
  assert.equal(r.result.tools[0].inputSchema.type, "object");
  assert.ok("texto" in r.result.tools[0].inputSchema.properties);
});

test("tools/call: sucesso, argumento inválido e erro da ferramenta", async () => {
  const okR = (await handleMessage(rpc("tools/call", { name: "eco", arguments: { texto: "oi" } }), [eco])) as { result: { content: { text: string }[]; isError: boolean } };
  assert.deepEqual([okR.result.content[0].text, okR.result.isError], ["oi", false]);
  const bad = (await handleMessage(rpc("tools/call", { name: "eco", arguments: {} }), [eco])) as { result: { isError: boolean } };
  assert.equal(bad.result.isError, true);
  const err = (await handleMessage(rpc("tools/call", { name: "eco", arguments: { texto: "falha" } }), [eco])) as { result: { content: { text: string }[]; isError: boolean } };
  assert.deepEqual([err.result.content[0].text, err.result.isError], ["falhou de propósito", true]);
});

test("ferramenta e método desconhecidos viram erro JSON-RPC", async () => {
  const t = (await handleMessage(rpc("tools/call", { name: "nada" }), [eco])) as { error: { code: number } };
  assert.equal(t.error.code, -32602);
  const m = (await handleMessage(rpc("resources/list"), [eco])) as { error: { code: number } };
  assert.equal(m.error.code, -32601);
  const inv = (await handleMessage({ id: 1, method: "ping" }, [eco])) as { error: { code: number } };
  assert.equal(inv.error.code, -32600);
});
