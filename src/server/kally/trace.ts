import "server-only";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";

/**
 * Inspetor de contexto (Kally inteligente, 10/12/2026): o rastro de cada resposta, por componente do prompt (histórico,
 * pensamentos, documentos, internet, memória, exemplos, guias de estudo, regras), com quantos itens e quantos
 * caracteres entraram e o que ficou de fora. Serve para responder "por que a Kally disse isso?" sem adivinhar.
 *
 * Privacidade: os metadados (contagens, títulos, ids, tamanhos) ficam sempre; o TEXTO do prompt (content) só no
 * servidor de avaliação (KALLY_EVAL=1). Tudo expira em 14 dias (a limpeza roda junto com a gravação, no máximo 1×/hora).
 * Lê só a dona da conversa ou o dev da plataforma (rota GET /kally/[id]/contexto).
 */

export const TRACE_DAYS = 14;
const DAY = 86_400_000;
const CONTENT_MAX = 20_000;

export type TraceComponent = {
  /** historico | pensamentos | documentos | internet | memoria | exemplos | guia | regras | anexo | pergunta */
  name: string;
  items: number;
  chars: number;
  /** Títulos, ids ou rótulos curtos do que entrou (nunca o texto). */
  labels?: string[];
  /** Quantos candidatos ficaram de fora (filtro de nota, fontes reduzidas, histórico cortado). */
  dropped?: number;
};

export type TraceInput = {
  mode: string;
  competence: string | null;
  kind: string | null;
  route: string;
  model: string | null;
  skill: string | null;
  grill: boolean;
  history: { role: string; content: string }[];
  historyUsed?: number;
  posts: { title: string; kind?: string; score?: number }[];
  postsFound: number;
  documents: { title: string; text: string }[];
  web: { title: string; url: string; snippet: string }[];
  webUsed: number;
  memories: { text: string }[];
  examples: { id: string }[];
  guide: { name: string; text: string | null }[];
  rules: { name: string; text: string }[];
  attachmentChars: number;
  message: string;
  prompt: { role: string; content: string }[];
  proof: Record<string, unknown> | null;
};

export type TraceData = {
  v: 1;
  mode: string;
  competence: string | null;
  kind: string | null;
  route: string;
  model: string | null;
  skill: string | null;
  grill: boolean;
  promptMessages: number;
  promptChars: number;
  components: TraceComponent[];
  proof: Record<string, unknown> | null;
};

const len = (s: string | null | undefined) => (s ? s.length : 0);
const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Monta o rastro (puro, testável). content = o prompt inteiro, só quando a avaliação pede. */
export function buildTrace(input: TraceInput, withContent: boolean): { data: TraceData; content: { role: string; content: string }[] | null } {
  const historyUsed = Math.min(input.historyUsed ?? input.history.length, input.history.length);
  const kept = input.history.slice(input.history.length - historyUsed);
  const components: TraceComponent[] = [
    { name: "historico", items: kept.length, chars: kept.reduce((n, m) => n + m.content.length, 0), dropped: input.history.length - kept.length },
    { name: "pensamentos", items: input.posts.length, chars: 0, labels: input.posts.map((p) => `${short(p.title)}${p.score !== undefined ? ` (${p.score.toFixed(2)})` : ""}`), dropped: Math.max(0, input.postsFound - input.posts.length) },
    { name: "documentos", items: input.documents.length, chars: input.documents.reduce((n, d) => n + d.text.length, 0), labels: input.documents.map((d) => short(d.title)) },
    { name: "internet", items: input.webUsed, chars: input.web.slice(0, input.webUsed).reduce((n, w) => n + w.snippet.length, 0), labels: input.web.slice(0, input.webUsed).map((w) => short(w.url, 120)), dropped: Math.max(0, input.web.length - input.webUsed) },
    { name: "memoria", items: input.memories.length, chars: input.memories.reduce((n, m) => n + m.text.length, 0) },
    { name: "exemplos", items: input.examples.length, chars: 0, labels: input.examples.map((e) => e.id) },
    ...input.guide.filter((g) => g.text).map((g) => ({ name: `guia:${g.name}`, items: 1, chars: len(g.text) })),
    ...input.rules.filter((r) => r.text).map((r) => ({ name: `regras:${r.name}`, items: 1, chars: r.text.length })),
    ...(input.attachmentChars ? [{ name: "anexo", items: 1, chars: input.attachmentChars }] : []),
    { name: "pergunta", items: 1, chars: input.message.length },
  ];
  const data: TraceData = {
    v: 1,
    mode: input.mode,
    competence: input.competence,
    kind: input.kind,
    route: input.route,
    model: input.model,
    skill: input.skill,
    grill: input.grill,
    promptMessages: input.prompt.length,
    promptChars: input.prompt.reduce((n, m) => n + m.content.length, 0),
    // Componente vazio não ocupa espaço no rastro (só os que entraram ou que tiveram algo cortado).
    components: components.filter((c) => c.items > 0 || (c.dropped ?? 0) > 0),
    proof: input.proof,
  };
  const content = withContent ? input.prompt.map((m) => ({ role: m.role, content: m.content.slice(0, CONTENT_MAX) })) : null;
  return { data, content };
}

/** O texto do prompt só é guardado no servidor de avaliação. */
export const traceKeepsContent = () => process.env.KALLY_EVAL === "1";

type Registry = { __kallyTraceSweep?: number };
const registry = globalThis as typeof globalThis & Registry;

/** Grava o rastro de uma resposta. Nunca derruba a resposta: falha vira aviso no log. */
export async function saveTrace(input: { environmentId: string; userId: string; conversationId: string | null; trace: TraceInput }) {
  try {
    const { data, content } = buildTrace(input.trace, traceKeepsContent());
    const now = Date.now();
    await db.kallyTurnTrace.create({
      data: { environmentId: input.environmentId, userId: input.userId, conversationId: input.conversationId, data: data as unknown as Prisma.InputJsonValue, ...(content ? { content } : {}), expiresAt: new Date(now + TRACE_DAYS * DAY) },
    });
    if (!registry.__kallyTraceSweep || now - registry.__kallyTraceSweep > 3_600_000) {
      registry.__kallyTraceSweep = now;
      await db.kallyTurnTrace.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
    }
  } catch (cause) {
    console.warn("Kally rastro:", cause instanceof Error ? cause.message : cause);
  }
}

/**
 * Rastros de uma conversa, do mais novo ao mais antigo. A dona vê os dela; o dev da plataforma vê os de qualquer
 * pessoa do ambiente. Conversa de outra pessoa (sem ser o dev): null, como se não existisse.
 */
export async function conversationTraces(input: { environmentId: string; userId: string; conversationId: string; platformDev: boolean; limit?: number }) {
  const conversation = await db.kallyConversation.findFirst({ where: { id: input.conversationId, environmentId: input.environmentId }, select: { userId: true } });
  if (!conversation || (conversation.userId !== input.userId && !input.platformDev)) return null;
  return db.kallyTurnTrace.findMany({
    where: { conversationId: input.conversationId, environmentId: input.environmentId, expiresAt: { gt: new Date() } },
    select: { id: true, createdAt: true, expiresAt: true, data: true, content: true },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(input.limit ?? 20, 1), 100),
  });
}
