import "server-only";
import { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { completeChat, embedDocuments, embedProfile } from "@/server/ai";
import { remoteConfig } from "@/server/ai/remote";
import { graderChain } from "./assess";
import { cosineScore, sameDims, vectorParam } from "@/server/vectors";

/**
 * Identidade e relações dos conceitos (Kally inteligente, 10/12/2026).
 *
 * Antes, o assunto era a chave do título normalizado (topicKey): "Lei de Ohm", "Associação de resistores" e "Série e
 * paralelo" viravam três tópicos soltos, e quem fez três quizzes do mesmo estudo nunca juntava evidência num lugar só.
 *
 * Agora, quando um título novo aparece: (1) o vetor do título acha candidatos entre os conceitos da pessoa (cosseno ≥
 * CANDIDATE_MIN); (2) um modelo decide, para cada candidato, se é o mesmo assunto, parte dele, pré-requisito, relacionado
 * ou diferente. O vetor sozinho não basta: medido em 25 pares, "juros compostos × juros simples" (0,913) e "corrente ×
 * tensão" (0,903) ficam acima de pares que são o mesmo assunto (0,708). A decisão do modelo vira aresta
 * (KallyConceptLink, origem "kally"): os pré-requisitos nascem aqui, moles, com confiança, e nunca bloqueiam nada.
 */

const CANDIDATE_MIN = 0.66;
const MAX_CANDIDATES = 6;

type Who = { environmentId: string; userId: string };
export type Relation = "mesmo" | "parte_de" | "contem" | "prerequisito_do_novo" | "depende_do_novo" | "relacionado" | "diferente";

export async function titleVector(title: string): Promise<number[] | null> {
  try {
    const [v] = await embedDocuments([title.slice(0, 120)]);
    return v ?? null;
  } catch {
    return null;
  }
}

export async function saveVector(topicId: string, vector: number[]) {
  await db.$executeRaw`UPDATE "KallyLearningTopic" SET "vector" = ${vectorParam(vector)}, "embedModel" = ${embedProfile().model} WHERE "id" = ${topicId}`;
}

/** Conceitos da pessoa parecidos com o título (pelo vetor), do mais parecido ao menos. */
export async function candidates(who: Who, vector: number[], excludeId?: string): Promise<{ id: string; title: string; score: number }[]> {
  const rows = await db.$queryRaw<{ id: string; title: string; score: number }[]>`
    SELECT "id", "title", ${cosineScore('"vector"', vector)} AS "score"
    FROM "KallyLearningTopic"
    WHERE "environmentId" = ${who.environmentId} AND "userId" = ${who.userId} AND "vector" IS NOT NULL AND ${sameDims('"vector"', vector)}
      ${excludeId ? Prisma.sql`AND "id" <> ${excludeId}` : Prisma.empty}
    ORDER BY "score" DESC
    LIMIT ${MAX_CANDIDATES}`;
  return rows.map((r) => ({ ...r, score: Number(r.score) })).filter((r) => r.score >= CANDIDATE_MIN);
}

const RELATION_SYSTEM = [
  "Você organiza os assuntos que um estudante estuda. Recebe um assunto NOVO e assuntos EXISTENTES do estudante. Para cada existente, diga a relação com o novo:",
  "- mesmo: é o mesmo assunto com outro nome (\"associação de resistores\" e \"resistores em série e paralelo\"; \"funções recursivas\" e \"recursão\").",
  "- parte_de: o novo é uma parte/subtópico do existente (novo \"fase clara\", existente \"fotossíntese\").",
  "- contem: o existente é uma parte do novo.",
  "- prerequisito_do_novo: é preciso saber o existente para aprender o novo (existente \"frações\", novo \"derivadas\").",
  "- depende_do_novo: o novo é pré-requisito do existente.",
  "- relacionado: assuntos vizinhos que se ajudam, sem dependência forte (\"mitose\" e \"meiose\").",
  "- diferente: sem relação útil.",
  "Atenção: conceitos que costumam ser confundidos NÃO são o mesmo assunto (\"juros simples\" × \"juros compostos\", \"corrente\" × \"tensão\", \"mitose\" × \"meiose\"). Na dúvida entre mesmo e outra relação, não escolha mesmo.",
  "confianca: 0 a 1. Responda só JSON: {\"relacoes\":[{\"id\":\"…\",\"relacao\":\"…\",\"confianca\":0.8}]}",
].join("\n");

const RELATIONS: Relation[] = ["mesmo", "parte_de", "contem", "prerequisito_do_novo", "depende_do_novo", "relacionado", "diferente"];

/** O modelo decide a relação do título novo com cada candidato. Sem modelo no ar: nada (o tópico nasce sozinho). */
export async function relate(title: string, existing: { id: string; title: string }[]): Promise<{ id: string; relation: Relation; confidence: number }[]> {
  if (!existing.length || !remoteConfig().enabled) return [];
  for (const t of graderChain()) {
    try {
      const raw = await completeChat(
        [
          { role: "system", content: RELATION_SYSTEM },
          { role: "user", content: `NOVO: ${title}\nEXISTENTES:\n${existing.map((e) => `- id ${e.id}: ${e.title}`).join("\n")}` },
        ],
        // O mesmo modelo do corretor: o principal falhava com JSON longo na bancada (tests/bench-grade.ts).
        { ...t, json: true, temperature: 0, maxTokens: 1_200, timeoutMs: 30_000 },
      );
      const data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { relacoes?: { id?: unknown; relacao?: unknown; confianca?: unknown }[] };
      const ids = new Set(existing.map((e) => e.id));
      return (data.relacoes ?? [])
        .filter((r) => typeof r.id === "string" && ids.has(r.id) && RELATIONS.includes(r.relacao as Relation))
        .map((r) => ({ id: r.id as string, relation: r.relacao as Relation, confidence: Math.min(1, Math.max(0, Number(r.confianca) || 0.5)) }));
    } catch (cause) {
      console.warn("Kally conceitos:", cause instanceof Error ? cause.message : cause);
    }
  }
  return [];
}

/** O mesmo assunto, se o modelo disser com confiança (≥ 0,7). */
export function sameAs(relations: { id: string; relation: Relation; confidence: number }[]): string | null {
  const best = relations.filter((r) => r.relation === "mesmo" && r.confidence >= 0.7).sort((a, b) => b.confidence - a.confidence)[0];
  return best?.id ?? null;
}

/** Grava as arestas de um conceito novo com os existentes (pré-requisito, parte de, relacionado). */
export async function saveLinks(newId: string, relations: { id: string; relation: Relation; confidence: number }[]) {
  const rows: { fromId: string; toId: string; kind: string; confidence: number }[] = [];
  for (const r of relations) {
    if (r.relation === "prerequisito_do_novo") rows.push({ fromId: r.id, toId: newId, kind: "prerequisito", confidence: r.confidence });
    else if (r.relation === "depende_do_novo") rows.push({ fromId: newId, toId: r.id, kind: "prerequisito", confidence: r.confidence });
    else if (r.relation === "parte_de") rows.push({ fromId: newId, toId: r.id, kind: "parte_de", confidence: r.confidence });
    else if (r.relation === "contem") rows.push({ fromId: r.id, toId: newId, kind: "parte_de", confidence: r.confidence });
    else if (r.relation === "relacionado") rows.push({ fromId: newId, toId: r.id, kind: "relacionado", confidence: r.confidence });
  }
  for (const row of rows) {
    await db.kallyConceptLink.upsert({ where: { fromId_toId_kind: { fromId: row.fromId, toId: row.toId, kind: row.kind } }, update: { confidence: row.confidence }, create: { ...row, origin: "kally" } }).catch(() => undefined);
  }
  return rows.length;
}

/**
 * Pré-requisito fraco de um conceito: um pré-requisito (aresta com confiança ≥ 0,6) em que a pessoa tem dificuldade ou
 * uma concepção equivocada ativa — a hipótese de causa raiz que o motor pedagógico usa.
 */
export async function weakPrerequisite(topicId: string): Promise<string | null> {
  const links = await db.kallyConceptLink.findMany({
    where: { toId: topicId, kind: "prerequisito", confidence: { gte: 0.6 } },
    select: { from: { select: { title: true, mastery: true, misconceptions: { where: { status: { in: ["hipotese", "confirmada"] } }, select: { label: true } } } } },
  });
  const weak = links.find((l) => l.from.mastery === "dificuldade" || l.from.misconceptions.length);
  return weak ? `${weak.from.title}${weak.from.misconceptions[0] ? ` (${weak.from.misconceptions[0].label})` : ""}` : null;
}

/** Conceitos relacionados com evidência (para prática intercalada). */
export async function relatedPracticed(topicId: string): Promise<string[]> {
  const links = await db.kallyConceptLink.findMany({
    where: { OR: [{ fromId: topicId }, { toId: topicId }], kind: { in: ["relacionado", "prerequisito"] } },
    select: { from: { select: { id: true, title: true, stage: true } }, to: { select: { id: true, title: true, stage: true } } },
    take: 8,
  });
  return links.map((l) => (l.from.id === topicId ? l.to : l.from)).filter((t) => t.stage !== "exploracao").map((t) => t.title).slice(0, 3);
}
