/**
 * Cliente das baterias de avaliação (Kally inteligente, 10/12/2026): fala com um site de teste pela API do app e com o
 * OpenRouter (aluno simulado e juiz). Só para sites de teste com o banco de avaliação (tests/eval/preparar.ts).
 */
import "dotenv/config";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const BENCH_DIR = process.env.BENCH_DIR ?? "./bench";
const PASS = () => readFileSync(path.join(BENCH_DIR, "senha.txt"), "utf8").trim();
export const ENV = "treinamento-kally";

export async function login(base: string, username: string): Promise<string> {
  const r = await fetch(`${base}/api/mobile/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: PASS() }) });
  const token = ((await r.json()) as { token?: string }).token;
  if (!token) throw new Error(`login falhou para ${username} (${r.status})`);
  return token;
}

export type KallyReply = { text: string; conversationId: string | null; ms: number; firstMs: number | null; events: Record<string, unknown>[] };

export async function kally(base: string, token: string, body: Record<string, unknown>): Promise<KallyReply> {
  const started = Date.now();
  const r = await fetch(`${base}/api/mobile/env/${ENV}/kally`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-consentimento-ia": "1" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(600_000),
  });
  if (!r.ok || !r.body) throw new Error(`Kally ${r.status}: ${(await r.text()).slice(0, 200)}`);
  let text = "";
  let conversationId: string | null = null;
  let firstMs: number | null = null;
  const events: Record<string, unknown>[] = [];
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      if (!block.startsWith("data: ")) continue;
      const ev = JSON.parse(block.slice(6)) as Record<string, unknown>;
      events.push(Object.fromEntries(Object.entries(ev).filter(([k]) => k !== "text")));
      if (typeof ev.text === "string") {
        if (firstMs === null && ev.text.trim()) firstMs = Date.now() - started;
        text += ev.text;
      }
      if (typeof ev.replace === "string") text = ev.replace;
      if (typeof ev.conversationId === "string") conversationId = ev.conversationId;
      if (typeof ev.error === "string") throw new Error(`Kally: ${ev.error}`);
    }
  }
  return { text, conversationId, ms: Date.now() - started, firstMs, events };
}

export async function progress(base: string, token: string): Promise<Record<string, unknown>[]> {
  const r = await fetch(`${base}/api/mobile/env/${ENV}/kally/progresso`, { headers: { authorization: `Bearer ${token}` } });
  return (((await r.json()) as { topics?: Record<string, unknown>[] }).topics ?? []);
}

export async function clearProgress(base: string, token: string) {
  await fetch(`${base}/api/mobile/env/${ENV}/kally/progresso`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
}

/** Custo acumulado das chamadas de aluno e juiz (o da Kally fica no registro do site). */
export const llmSpend = { usd: 0, calls: 0 };

/**
 * EVAL_LLM=cli (T-008, 10/12/2026): aluno e juiz pelo Claude Code headless (`claude -p`), na assinatura, sem gastar
 * crédito do OpenRouter. Mesmo prompt; muda só o transporte. O CLI não aceita temperatura (usa a padrão) e roda isolado
 * (sem ferramentas, configurações, MCP nem comandos). No máximo 3 chamadas ao mesmo tempo (limite de 5 horas da assinatura);
 * erro de limite interrompe a bancada em vez de cair no OpenRouter.
 */
const CLI_MODELS: Record<string, string> = { "anthropic/claude-haiku-5.5": "haiku", "anthropic/claude-sonnet-5.5": "sonnet" };
const cliSlots = { free: 3, queue: [] as (() => void)[] };
export class CliLimitError extends Error {}
async function viaCli(model: string, messages: { role: "system" | "user" | "assistant"; content: string }[], opts: { json?: boolean }): Promise<string> {
  const alias = CLI_MODELS[model];
  if (!alias) throw new Error(`EVAL_LLM=cli não conhece o modelo ${model}`);
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const rest = messages.filter((m) => m.role !== "system");
  const prompt = (rest.length === 1 ? rest[0].content : rest.map((m) => `${m.role === "user" ? "USUÁRIO" : "ASSISTENTE"}: ${m.content}`).join("\n\n")) +
    (opts.json ? "\n\nResponda só com o objeto JSON, sem texto antes ou depois e sem bloco de código." : "");
  if (cliSlots.free > 0) cliSlots.free--;
  else await new Promise<void>((ok) => cliSlots.queue.push(ok));
  try {
    let last = "";
    for (let attempt = 0; attempt < 4; attempt++) {
      const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const child = spawn("claude", ["-p", "--model", alias, "--output-format", "json", "--system-prompt", system || "Você é um assistente.", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"], { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), 180_000);
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (code) => (clearTimeout(timer), resolve({ code, stdout, stderr })));
        child.stdin.end(prompt);
      });
      const data = parseJson<{ result?: string; is_error?: boolean; api_error?: string; total_cost_usd?: number }>(out.stdout);
      const text = data?.result ?? "";
      if (data?.is_error || !text.trim()) {
        last = `${data?.api_error ?? ""} ${text || out.stderr || out.stdout}`.slice(0, 300);
        if (/limit|rate|quota|usage/i.test(last)) throw new CliLimitError(`CLI no limite da assinatura: ${last}`);
        await new Promise((ok) => setTimeout(ok, 3_000 * (attempt + 1)));
        continue;
      }
      llmSpend.calls++;
      if (opts.json && !parseJson(text)) {
        last = `sem JSON: ${text.slice(0, 200)}`;
        continue;
      }
      return text;
    }
    throw new Error(`CLI falhou 4 vezes (${model}): ${last}`);
  } finally {
    const next = cliSlots.queue.shift();
    if (next) next();
    else cliSlots.free++;
  }
}

/** Chamada ao OpenRouter (aluno simulado e juiz), ou ao Claude Code headless com EVAL_LLM=cli. */
export async function llm(model: string, messages: { role: "system" | "user" | "assistant"; content: string }[], opts: { json?: boolean; maxTokens?: number; temperature?: number } = {}): Promise<string> {
  if (process.env.EVAL_LLM === "cli") return viaCli(model, messages, opts);
  const key = process.env.KALLY_VLLM_API_KEY || process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("sem chave do OpenRouter (KALLY_VLLM_API_KEY)");
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, max_tokens: (opts.maxTokens ?? 1_200) + 4_000, reasoning: { effort: "low" }, temperature: opts.temperature ?? 0.7, usage: { include: true }, ...(opts.json ? { response_format: { type: "json_object" } } : {}) }),
      signal: AbortSignal.timeout(180_000),
    }).catch((e) => e as Error);
    if (r instanceof Error || !r.ok) {
      last = r instanceof Error ? r.message : `${r.status} ${(await r.text()).slice(0, 300)}`;
      await new Promise((ok) => setTimeout(ok, 3_000 * (attempt + 1)));
      continue;
    }
    const data = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { cost?: number } };
    llmSpend.calls++;
    llmSpend.usd += data.usage?.cost ?? 0;
    const content = data.choices?.[0]?.message?.content ?? "";
    if (content.trim()) return content;
    last = `resposta vazia: ${JSON.stringify(data).slice(0, 300)}`;
  }
  throw new Error(`OpenRouter falhou 4 vezes (${model}): ${last}`);
}

export function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
  } catch {
    return null;
  }
}

/** Quizzes ```quiz da resposta: tema, perguntas e opções (a certa marcada), como o app lê. */
export type Quiz = { tema: string; questions: { prompt: string; options: { text: string; right: boolean }[] }[] };
export function quizzesIn(text: string): Quiz[] {
  const out: Quiz[] = [];
  for (const m of text.matchAll(/```quiz\n([\s\S]*?)```/g)) {
    const tema = m[1].match(/^\s*tema\s*:\s*(.+)$/im)?.[1].trim() ?? "";
    const questions: Quiz["questions"] = [];
    for (const line of m[1].split("\n")) {
      const t = line.trim();
      if (t.startsWith("?")) questions.push({ prompt: t.slice(1).trim(), options: [] });
      else if ((t.startsWith("- ") || t.startsWith("* ")) && questions.length) questions.at(-1)!.options.push({ text: t.slice(2).trim(), right: t.startsWith("*") });
    }
    if (questions.length) out.push({ tema, questions });
  }
  return out;
}
