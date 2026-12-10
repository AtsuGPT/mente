import "server-only";
import { db } from "@/lib/db";
import { copiedShare, DIMENSION_OF, expectedFor, gradeAnswer, GRADER_AGREEMENT, makeProbe, type Grade, type Independence, type ProbeKind, type WorkDiagnosis } from "./assess";
import { classifyReply, probeDifficulty, type ReplyKind } from "./gate";
import { masteryState, nextStability, reviewAt, type Evidence, type MasteryState } from "./mastery";
import type { Dimension } from "./assess";

/**
 * Comprovação de aprendizagem no banco (Kally inteligente, 10/12/2026): liga as peças puras (assess, gate, mastery) às
 * tabelas. Uma conversa tem no máximo uma sonda aberta; a próxima mensagem da pessoa pode respondê-la, pedir pista,
 * recusar ou falar de outra coisa (aí a sonda espera e expira depois de 3 mensagens).
 */

type Who = { environmentId: string; userId: string };
const DAY = 86_400_000;
// A pergunta vale para a mensagem seguinte: se a pessoa seguiu para outra coisa, ela expira (bancada de 10/12: esperando
// três mensagens, uma pergunta ignorada travava as sondas seguintes enquanto a pessoa pedia quiz ou fazia outra conta).
const EXPIRE_AFTER = 1;

export type OpenProbe = NonNullable<Awaited<ReturnType<typeof openProbe>>>;

export async function openProbe(conversationId: string | null) {
  if (!conversationId) return null;
  return db.kallyProbe.findFirst({ where: { conversationId, status: "aberta" }, orderBy: { createdAt: "desc" }, include: { topic: { select: { id: true, title: true } } } });
}

/** Evidências do banco no formato do mastery.ts. Quiz antigo (sem os campos novos) vale como múltipla escolha. */
export function evidenceOf(events: { kind: string; dimension: string | null; score: number | null; independence: string | null; difficulty: number | null; confidence: number | null; multipleChoice: boolean; correct: number | null; total: number | null; createdAt: Date }[]): Evidence[] {
  const out: Evidence[] = [];
  for (const e of events) {
    if (e.kind === "sonda" && e.dimension && e.score !== null) {
      out.push({ dimension: e.dimension as Dimension, score: e.score, independence: (e.independence ?? "independente") as Independence, difficulty: e.difficulty ?? 2, confidence: e.confidence ?? 0.7, at: e.createdAt });
    } else if (e.kind === "quiz" && e.total) {
      out.push({ dimension: "recuperacao", score: (e.correct ?? 0) / e.total, independence: "independente", difficulty: 2, confidence: e.confidence ?? 0.6, at: e.createdAt, multipleChoice: true });
    }
  }
  return out;
}

const ACTIVE = ["hipotese", "confirmada"];

/** Recalcula o estado do conceito a partir das evidências e grava a cópia (estágio, nível, dimensões, rótulo antigo). */
export async function recompute(topicId: string): Promise<MasteryState | null> {
  const topic = await db.kallyLearningTopic.findUnique({
    where: { id: topicId },
    select: { explanations: true, stability: true, events: { orderBy: { createdAt: "asc" } }, misconceptions: { where: { status: { in: ACTIVE } }, select: { id: true } } },
  });
  if (!topic) return null;
  const state = masteryState({ evidence: evidenceOf(topic.events), explanations: topic.explanations, activeMisconceptions: topic.misconceptions.length });
  await db.kallyLearningTopic.update({ where: { id: topicId }, data: { stage: state.stage, level: state.level, dims: state.dims as object, mastery: state.mastery } });
  return state;
}

export function stateFromRow(row: { dims: unknown; stage: string; level: number; mastery: string }): MasteryState | null {
  const dims = row.dims as MasteryState["dims"] | null;
  if (!dims || !("compreensao" in dims)) return null;
  return { dims, stage: row.stage as MasteryState["stage"], level: row.level as MasteryState["level"], mastery: row.mastery as MasteryState["mastery"], missing: [] };
}

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["a", "o", "e", "de", "do", "da", "que", "acha", "como", "se", "um", "uma", "em", "no", "na", "os", "as", "com", "por", "para", "pra", "mesma", "mesmo", "coisa"]);
const words = (t: string) => new Set(norm(t).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
/** Duas hipóteses são a mesma se dividem metade das palavras com conteúdo. */
export function sameMisconception(a: string, b: string) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.min(x.size, y.size) >= 0.5;
}

/** Registra (ou reforça) uma hipótese de concepção equivocada; a segunda ocorrência a torna ativa. */
export async function noteMisconception(topicId: string, label: string, evidenceId: string) {
  const all = await db.kallyMisconception.findMany({ where: { topicId } });
  const same = all.find((m) => m.status !== "descartada" && sameMisconception(m.label, label));
  if (same) {
    const hits = same.hits + 1;
    const ev = [...((same.evidence as string[]) ?? []), evidenceId].slice(-10);
    await db.kallyMisconception.update({ where: { id: same.id }, data: { hits, evidence: ev, status: same.status === "candidata" && hits >= 2 ? "hipotese" : same.status } });
    return same.id;
  }
  const key = norm(label).slice(0, 80) || "sem-rotulo";
  const created = await db.kallyMisconception.upsert({ where: { topicId_key: { topicId, key } }, update: { hits: { increment: 1 } }, create: { topicId, key, label: label.slice(0, 120), evidence: [evidenceId] } });
  return created.id;
}

/** Hipótese ativa a testar (a mais sustentada), ou a candidata com mais ocorrências se não houver ativa. */
export async function activeMisconception(topicId: string): Promise<{ id: string; label: string; status: string } | null> {
  const select = { id: true, label: true, status: true } as const;
  const orderBy = [{ hits: "desc" as const }, { updatedAt: "desc" as const }];
  // A candidata também conta (era o que este comentário prometia e o código não fazia): na bancada de 10/12, em 8
  // mensagens a mesma crença raramente aparecia duas vezes, a hipótese nunca ficava ativa e a Kally não atacava a
  // confusão (C5 2/2 → 0/2). A pergunta de diagnóstico continua exigindo hipótese (route.ts).
  return (
    (await db.kallyMisconception.findFirst({ where: { topicId, status: { in: ["hipotese", "confirmada"] } }, orderBy, select })) ??
    (await db.kallyMisconception.findFirst({ where: { topicId, status: "candidata" }, orderBy, select }))
  );
}

export type ReplyOutcome =
  | { kind: "tentativa"; grade: Grade | null; independence: Independence; attemptNumber: number; probe: OpenProbe; state: MasteryState | null; recentErrors: number; copied: number }
  | { kind: "pista"; probe: OpenProbe; hints: number }
  | { kind: "recusa"; probe: OpenProbe }
  | { kind: "outra"; probe: OpenProbe; expired: boolean };

/** Parte da resposta em sequências de 4 palavras tiradas das respostas da Kally (bancada de 10/12: com 5 palavras e 0,5,
 * quem trocava uma ou duas palavras passava como resposta própria). */
const COPIED = 0.4;
const PARTLY_COPIED = 0.3;

// "Olhei de novo" (conferiu a própria conta) não é consulta: só olhar EM algum lugar.
const CONSULTED = /\b((olhei|vi) (no|na|em|nas|nos)|consultei|pesquisei|procurei|no (livro|caderno|material|google)|na (internet|apostila))\b/i;

/** Decide a independência da tentativa: cópia do que a Kally disse, com pista, com consulta ou sozinha. */
export function independenceOf(input: { answer: string; previousKally: string[]; hints: number; attempts: number; consulted: boolean }): Independence {
  const share = copiedShare(input.answer, input.previousKally);
  if (share >= COPIED) return "reproduzida";
  // Boa parte repetida, com algo próprio: conta pouco (peso de "acompanhada").
  if (share >= PARTLY_COPIED) return "acompanhada";
  if (input.consulted) return "consulta";
  if (input.hints > 0 || input.attempts > 0) return "pista";
  return "independente";
}

/**
 * A pessoa escreveu com uma sonda aberta: classifica e registra. Na tentativa, corrige (antes da resposta da Kally, que
 * usa a correção para dar o retorno) e grava a evidência; o resto só atualiza a sonda.
 */
export async function handleProbeReply(input: { who: Who; probe: OpenProbe; message: string; history: { role: string; content: string }[]; conversationId: string; attachment: boolean; signal?: AbortSignal }): Promise<ReplyOutcome> {
  const { probe } = input;
  const kind: ReplyKind = classifyReply(input.message);
  if (kind === "recusa") {
    await db.$transaction([
      db.kallyProbe.update({ where: { id: probe.id }, data: { status: "recusada", answeredAt: new Date() } }),
      db.kallyLearningEvent.create({ data: { topicId: probe.topicId, kind: "recusa", probeKind: probe.kind, probeId: probe.id, conversationId: input.conversationId } }),
      db.kallyLearningTopic.update({ where: { id: probe.topicId }, data: { declinedAt: new Date() } }),
    ]);
    return { kind: "recusa", probe };
  }
  if (kind === "pista") {
    const hints = probe.hints + 1;
    await db.$transaction([
      db.kallyProbe.update({ where: { id: probe.id }, data: { hints } }),
      db.kallyLearningEvent.create({ data: { topicId: probe.topicId, kind: "pista", probeKind: probe.kind, probeId: probe.id, conversationId: input.conversationId } }),
    ]);
    return { kind: "pista", probe, hints };
  }
  const other = async (): Promise<ReplyOutcome> => {
    const waited = probe.waited + 1;
    const expired = waited >= EXPIRE_AFTER;
    await db.kallyProbe.update({ where: { id: probe.id }, data: { waited, ...(expired ? { status: "expirada" } : {}) } });
    return { kind: "outra", probe, expired };
  };
  if (kind === "outra") return other();

  // Tentativa. As respostas anteriores da Kally (sem a própria pergunta da sonda) servem para ver se é cópia.
  // Todas as respostas da Kally na conversa (não só as últimas): a cópia pode vir de uma explicação de antes.
  const previousKally = input.history.filter((m) => m.role === "assistant").map((m) => m.content.replace(probe.question, ""));
  const copied = copiedShare(input.message, previousKally);
  const independence = independenceOf({ answer: input.message, previousKally, hints: probe.hints, attempts: probe.attempts, consulted: input.attachment || CONSULTED.test(input.message) });
  const graded = await gradeAnswer({ kind: probe.kind as ProbeKind, topic: probe.topic.title, question: probe.question, expected: probe.expected, criteria: (probe.criteria as string[]) ?? [] }, input.message, undefined, input.signal);
  // O corretor viu que a mensagem não respondia a pergunta (resultado de quiz, pedido novo, correção da tutora): não é
  // evidência. Na bancada de 10/12, um aluno que sabia virou "dificuldade" com mensagens assim corrigidas como erradas.
  if (graded === "fora") return other();
  const grade = graded;
  const attemptNumber = probe.attempts + 1;
  if (!grade) {
    await db.kallyProbe.update({ where: { id: probe.id }, data: { attempts: attemptNumber, status: "respondida", answeredAt: new Date() } });
    return { kind: "tentativa", grade: null, independence, attemptNumber, probe, state: null, recentErrors: 0, copied };
  }
  const dimension = DIMENSION_OF[probe.kind as ProbeKind];
  const confidence = GRADER_AGREEMENT[probe.kind as ProbeKind] ?? 0.7;
  const event = await db.kallyLearningEvent.create({
    data: {
      topicId: probe.topicId,
      kind: "sonda",
      probeKind: probe.kind,
      dimension,
      independence,
      score: grade.score,
      difficulty: probe.difficulty,
      confidence,
      response: input.message.slice(0, 3_000),
      result: { verdict: grade.verdict, criteria: grade.criteria, errorType: grade.errorType, misconception: grade.misconception, prerequisite: grade.prerequisite, feedback: grade.feedback },
      grader: grade.grader,
      probeId: probe.id,
      conversationId: input.conversationId,
      detail: grade.verdict,
    },
  });
  // A sonda fecha com acerto ou depois da segunda tentativa; parcial/errado na primeira fica aberta para completar.
  const closes = grade.verdict === "certo" || attemptNumber >= 2 || independence === "reproduzida";
  await db.kallyProbe.update({ where: { id: probe.id }, data: { attempts: attemptNumber, ...(closes ? { status: "respondida", answeredAt: new Date() } : {}) } });

  // Concepção equivocada: nova hipótese ou reforço; a pergunta de diagnóstico confirma ou descarta a que testou.
  if (probe.kind === "diagnostico" && probe.misconceptionId) {
    const status = grade.verdict === "certo" ? "descartada" : grade.verdict === "errado" ? "confirmada" : null;
    if (status) await db.kallyMisconception.update({ where: { id: probe.misconceptionId }, data: { status } }).catch(() => undefined);
  }
  if (grade.misconception && independence !== "reproduzida") await noteMisconception(probe.topicId, grade.misconception, event.id);

  // Pré-requisito: o erro veio de um conceito mais básico → o conceito existe (ou nasce) com a aresta e a hipótese.
  if (grade.prerequisite && grade.verdict !== "certo") await notePrerequisite(input.who, probe.topicId, grade.prerequisite, grade.misconception || `erro de ${grade.prerequisite} em ${probe.topic.title}`, event.id).catch((e) => console.warn("Kally pré-requisito:", e));

  // Revisão espaçada por estabilidade (só nas dimensões de lembrar e usar).
  const topic = await db.kallyLearningTopic.findUnique({ where: { id: probe.topicId }, select: { stability: true, events: { where: { kind: "sonda" }, select: { score: true }, orderBy: { createdAt: "desc" }, take: 8 } } });
  const scores = topic?.events.map((e) => e.score ?? 0) ?? [];
  const errorRate = scores.length ? scores.filter((s) => s < 0.6).length / scores.length : 0;
  const recentErrors = (() => {
    let n = 0;
    for (const s of scores.slice(1)) {
      if (s < 0.6) n++;
      else break;
    }
    return n;
  })();
  if (topic && dimension !== "compreensao" && independence !== "reproduzida") {
    const stability = nextStability({ stability: topic.stability, score: grade.score, independence, errorRate });
    await db.kallyLearningTopic.update({ where: { id: probe.topicId }, data: { stability, nextReviewAt: reviewAt(stability), sinceEvidence: 0, lastStudiedAt: new Date() } });
  } else {
    await db.kallyLearningTopic.update({ where: { id: probe.topicId }, data: { sinceEvidence: 0, lastStudiedAt: new Date() } });
  }
  const state = await recompute(probe.topicId);
  return { kind: "tentativa", grade, independence, attemptNumber, probe, state, recentErrors, copied };
}

/** Conceito básico que causou o erro: acha ou cria o tópico, liga como pré-requisito (origem inferida) e anota a hipótese. */
async function notePrerequisite(who: Who, topicId: string, title: string, label: string, evidenceId: string) {
  const { resolveTopic } = await import("./learning");
  const found = await resolveTopic(who, title, null);
  if (!found || found.topic.id === topicId) return;
  await db.kallyConceptLink.upsert({
    where: { fromId_toId_kind: { fromId: found.topic.id, toId: topicId, kind: "prerequisito" } },
    update: { origin: "inferida", confidence: 0.75 },
    create: { fromId: found.topic.id, toId: topicId, kind: "prerequisito", origin: "inferida", confidence: 0.75 },
  });
  await noteMisconception(found.topic.id, label, evidenceId);
  await recompute(found.topic.id);
}

/**
 * Raciocínio que a pessoa mostrou sem ser perguntada, conferido (assess.ts diagnoseWork): não vira evidência de domínio,
 * mas a concepção equivocada e o pré-requisito ficam registrados como hipótese, como numa sonda. Devolve a concepção
 * (para a pergunta de diagnóstico poder confirmá-la ou descartá-la).
 */
export async function noteWork(who: Who, topicId: string, topicTitle: string, d: WorkDiagnosis, message: string, conversationId: string): Promise<{ id: string; label: string } | null> {
  const event = await db.kallyLearningEvent.create({ data: { topicId, kind: "raciocinio", detail: d.verdict, response: message.slice(0, 3_000), result: { verdict: d.verdict, tipo: d.kind, entende: d.understandsIdea, misconception: d.misconception, prerequisite: d.prerequisite, feedback: d.feedback }, conversationId } });
  if (d.verdict === "certo") return null;
  const misId = d.misconception ? await noteMisconception(topicId, d.misconception, event.id) : null;
  if (d.prerequisite) await notePrerequisite(who, topicId, d.prerequisite, d.misconception || `erro de ${d.prerequisite} em ${topicTitle}`, event.id).catch((e) => console.warn("Kally pré-requisito:", e));
  return misId ? { id: misId, label: d.misconception } : null;
}

/** Resultado de quiz com uma pergunta aberta: a pessoa seguiu para outra avaliação; a pergunta expira. */
export async function expireOpen(conversationId: string) {
  await db.kallyProbe.updateMany({ where: { conversationId, status: "aberta" }, data: { status: "expirada" } });
}

/** Cria a sonda (gerada à parte, sem ver a resposta da pessoa) e devolve o texto para acrescentar no fim da resposta. */
export async function createProbe(input: { who: Who; conversationId: string; topicId: string; topicTitle: string; kind: ProbeKind; recent: string; state: MasteryState | null; misconception: { id: string; label: string } | null; signal?: AbortSignal }): Promise<{ id: string; text: string; kind: ProbeKind } | null> {
  const probe = await makeProbe({ kind: input.kind, topic: input.topicTitle, recent: input.recent, misconception: input.misconception?.label ?? null, signal: input.signal });
  if (!probe) return null;
  const row = await db.kallyProbe.create({
    data: {
      environmentId: input.who.environmentId,
      userId: input.who.userId,
      conversationId: input.conversationId,
      topicId: input.topicId,
      kind: probe.kind,
      question: probe.question,
      expected: probe.expected,
      criteria: probe.criteria,
      difficulty: probeDifficulty(input.state),
      misconceptionId: input.kind === "diagnostico" ? (input.misconception?.id ?? null) : null,
    },
  });
  return { id: row.id, text: probeText(probe.kind, probe.question), kind: probe.kind };
}

/**
 * Sabatina (modo grill): a pergunta que a Kally acabou de fazer vira sonda, com o esperado escrito por outro modelo antes
 * de a pessoa responder. A resposta seguinte passa pelo mesmo caminho das outras sondas (handleProbeReply): correção,
 * independência, evidência e concepção equivocada. Uma sonda aberta anterior desta conversa expira (a sabatina seguiu).
 */
export async function recordGrillQuestion(input: { who: Who; conversationId: string; topicId: string; topicTitle: string; question: string; recent: string; state: MasteryState | null; signal?: AbortSignal }): Promise<{ id: string; kind: ProbeKind } | null> {
  const probe = await expectedFor({ question: input.question, topic: input.topicTitle, recent: input.recent, signal: input.signal });
  if (!probe) return null;
  const [, row] = await db.$transaction([
    db.kallyProbe.updateMany({ where: { conversationId: input.conversationId, status: "aberta" }, data: { status: "expirada" } }),
    db.kallyProbe.create({
      data: {
        environmentId: input.who.environmentId,
        userId: input.who.userId,
        conversationId: input.conversationId,
        topicId: input.topicId,
        kind: probe.kind,
        question: probe.question,
        expected: probe.expected,
        criteria: probe.criteria,
        difficulty: probeDifficulty(input.state),
      },
    }),
  ]);
  return { id: row.id, kind: probe.kind };
}

const LEAD: Record<ProbeKind, string> = {
  recuperacao: "Pra fixar, sem olhar aí em cima:",
  explicacao: "Me explica com as suas palavras:",
  problema: "Tenta sozinho:",
  transferencia: "Um desafio diferente:",
  diagnostico: "Uma pergunta rápida:",
};
export const probeText = (kind: ProbeKind, question: string) => `\n\n**${LEAD[kind]}** ${question}\n\n*Se não quiser responder agora, é só dizer.*`;

/** O que o gate precisa saber desta conversa e desta pessoa. */
export async function gateFacts(who: Who, conversationId: string | null, topicId: string | null) {
  const since = new Date(Date.now() - DAY);
  const [last, today, declinedHere, topic] = await Promise.all([
    conversationId ? db.kallyProbe.findFirst({ where: { conversationId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }) : null,
    db.kallyProbe.count({ where: { environmentId: who.environmentId, userId: who.userId, createdAt: { gte: since } } }),
    // Ignorar a pergunta (seguir para outra coisa sem responder) duas vezes também é recusa: não insistir.
    conversationId ? db.kallyProbe.count({ where: { conversationId, OR: [{ status: "recusada" }, { status: "expirada", attempts: 0, hints: 0 }] } }) : 0,
    topicId ? db.kallyLearningTopic.findUnique({ where: { id: topicId }, select: { declinedAt: true, nextReviewAt: true, sinceEvidence: true, dims: true, stage: true, level: true, mastery: true } }) : null,
  ]);
  const turnsSinceProbe = last && conversationId ? await db.kallyMessage.count({ where: { conversationId, role: "assistant", createdAt: { gt: last.createdAt } } }) : Infinity;
  return {
    turnsSinceProbe,
    probesToday: today,
    declinedOnce: declinedHere >= 1,
    declinedRecently: declinedHere >= 2 || !!(topic?.declinedAt && Date.now() - topic.declinedAt.getTime() < DAY),
    dueReview: !!(topic?.nextReviewAt && topic.nextReviewAt.getTime() <= Date.now() && topic.stage !== "exploracao"),
    sinceEvidence: topic?.sinceEvidence ?? 0,
    state: topic ? stateFromRow(topic) : null,
  };
}
