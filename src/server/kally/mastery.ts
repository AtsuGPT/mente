import type { Dimension, Independence } from "./assess";

/**
 * Domínio multidimensional (Kally inteligente, 10/12/2026). Sem banco e sem modelo: recebe as evidências de um conceito
 * e devolve o estado. O banco guarda as evidências (KallyLearningEvent) e uma cópia deste resultado para listar rápido.
 *
 * Cada dimensão (compreensão, recuperação, aplicação, transferência) é uma proporção de sucesso com incerteza (Beta):
 *   α = 1 + Σ peso·nota   β = 1 + Σ peso·(1 − nota)
 * O peso de uma evidência = independência × dificuldade × confiança medida do corretor. Começar em Beta(1,1) faz um
 * acerto isolado mexer pouco, e "evidência suficiente" exige peso acumulado E incerteza pequena — o sistema diz "ainda
 * não sei" em vez de inventar uma porcentagem.
 *
 * Retenção é derivada: as mesmas evidências, só as que vieram dias depois da anterior do mesmo conceito.
 * Quiz de múltipla escolha mede reconhecimento: conta pouco e só em recuperação.
 */

export type Evidence = {
  dimension: Dimension;
  /** 0 a 1 */
  score: number;
  independence: Independence;
  /** 1 fácil, 2 médio, 3 difícil */
  difficulty: number;
  /** concordância medida do corretor para o tipo de sonda (assess.ts GRADER_AGREEMENT); quiz conferido = 1 */
  confidence: number;
  at: Date;
  /** quiz de múltipla escolha (reconhecimento) */
  multipleChoice?: boolean;
};

export type DimState = { mean: number | null; low: number | null; high: number | null; weight: number; n: number; enough: boolean };
export type Stage = "exploracao" | "pendente" | "demonstrado";
export type MasteryState = {
  dims: Record<Dimension | "retencao", DimState>;
  stage: Stage;
  /** síntese visual (0 não avaliado, 1 exposto, 2 compreende, 3 aplica sozinho, 4 transfere) — nunca a fonte de verdade */
  level: 0 | 1 | 2 | 3 | 4;
  /** compatível com o rótulo antigo (mapa, cartão de progresso, app) */
  mastery: "estudando" | "dificuldade" | "dominado";
  /** o que falta para comprovar, em linguagem de produto */
  missing: string[];
};

const INDEPENDENCE_WEIGHT: Record<Independence, Record<Dimension, number>> = {
  independente: { compreensao: 1, recuperacao: 1, aplicacao: 1, transferencia: 1 },
  pista: { compreensao: 0.5, recuperacao: 0.4, aplicacao: 0.5, transferencia: 0.5 },
  // Com consulta: não mede lembrar; mede um pouco aplicar com material.
  consulta: { compreensao: 0.3, recuperacao: 0, aplicacao: 0.5, transferencia: 0.3 },
  acompanhada: { compreensao: 0.1, recuperacao: 0.1, aplicacao: 0.1, transferencia: 0.1 },
  reproduzida: { compreensao: 0, recuperacao: 0, aplicacao: 0, transferencia: 0 },
};
const DIFFICULTY_WEIGHT = (d: number) => (d <= 1 ? 0.8 : d >= 3 ? 1.25 : 1);
/** Um quiz de múltipla escolha inteiro vale isto (em recuperação), qualquer que seja o número de questões. */
const MULTIPLE_CHOICE_WEIGHT = 0.5;
/** Evidência suficiente: peso acumulado e desvio da Beta. */
const ENOUGH_WEIGHT = 1.6;
const ENOUGH_SD = 0.2;
/** Intervalo para valer como "depois de um tempo" (retenção). */
const RETENTION_GAP_DAYS = 2;
const DAY = 86_400_000;

export const DIMS: Dimension[] = ["compreensao", "recuperacao", "aplicacao", "transferencia"];
export const DIM_LABEL: Record<Dimension | "retencao", string> = { compreensao: "compreensão", recuperacao: "lembrar sem consultar", aplicacao: "aplicar sozinho", transferencia: "usar em situação nova", retencao: "reter com o tempo" };

export function weightOf(e: Evidence): number {
  if (e.multipleChoice) return e.dimension === "recuperacao" ? MULTIPLE_CHOICE_WEIGHT * e.confidence : 0;
  return INDEPENDENCE_WEIGHT[e.independence][e.dimension] * DIFFICULTY_WEIGHT(e.difficulty) * e.confidence;
}

function beta(evidence: Evidence[]): DimState {
  let a = 1;
  let b = 1;
  let weight = 0;
  let n = 0;
  for (const e of evidence) {
    const w = weightOf(e);
    if (w <= 0) continue;
    const s = Math.min(1, Math.max(0, e.score));
    a += w * s;
    b += w * (1 - s);
    weight += w;
    n++;
  }
  if (!n) return { mean: null, low: null, high: null, weight: 0, n: 0, enough: false };
  const mean = a / (a + b);
  const sd = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
  const r = (x: number) => Math.round(x * 100) / 100;
  return { mean: r(mean), low: r(Math.max(0, mean - 1.28 * sd)), high: r(Math.min(1, mean + 1.28 * sd)), weight: r(weight), n, enough: weight >= ENOUGH_WEIGHT && sd <= ENOUGH_SD };
}

/** Evidências dadas dias depois da anterior (do mesmo conceito): a base da retenção. */
export function retentionEvidence(evidence: Evidence[]): Evidence[] {
  const sorted = [...evidence].sort((x, y) => x.at.getTime() - y.at.getTime());
  return sorted.filter((e, i) => i > 0 && !e.multipleChoice && e.dimension !== "compreensao" && (e.at.getTime() - sorted[i - 1].at.getTime()) / DAY >= RETENTION_GAP_DAYS);
}

// Forte: dois acertos sozinhos, em dificuldade média, já bastam (Beta(2,9; 1): média 0,74, limite inferior 0,49). Antes
// (média ≥ 0,75 e inferior ≥ 0,5) eram precisos três por dimensão, seis respostas para comprovar: na bancada de 10/12
// quem sabia nunca chegava lá numa conversa de estudo. Um erro no meio ainda segura (Beta(2,9; 1,95): média 0,6).
const strong = (d: DimState) => d.enough && (d.mean ?? 0) >= 0.7 && (d.low ?? 0) >= 0.45;
const weak = (d: DimState) => d.enough && (d.mean ?? 1) < 0.45;

export function masteryState(input: { evidence: Evidence[]; explanations: number; activeMisconceptions: number }): MasteryState {
  const dims = Object.fromEntries(DIMS.map((d) => [d, beta(input.evidence.filter((e) => e.dimension === d))])) as Record<Dimension, DimState>;
  const all = { ...dims, retencao: beta(retentionEvidence(input.evidence).map((e) => ({ ...e, dimension: "recuperacao" as Dimension }))) };
  const strongDims = DIMS.filter((d) => strong(dims[d]));
  // Demonstrado: duas dimensões fortes, uma delas de uso (aplicar ou transferir) ou as duas de entender e lembrar, e
  // nenhuma concepção equivocada ativa. Quiz de múltipla escolha sozinho nunca chega aqui (peso baixo, só recuperação).
  // Uma dimensão comprovadamente fraca (ex.: entende mas não aplica) também impede.
  const demonstrated = strongDims.length >= 2 && input.activeMisconceptions === 0 && !DIMS.some((d) => weak(dims[d]));
  const anyProbe = input.evidence.some((e) => !e.multipleChoice);
  const stage: Stage = demonstrated ? "demonstrado" : anyProbe || input.explanations >= 2 || input.evidence.length ? "pendente" : "exploracao";
  const ok = (d: Dimension) => strong(dims[d]) || (dims[d].enough && (dims[d].mean ?? 0) >= 0.7);
  const level = (ok("transferencia") ? 4 : ok("aplicacao") ? 3 : ok("compreensao") || ok("recuperacao") ? 2 : input.explanations > 0 || input.evidence.length ? 1 : 0) as MasteryState["level"];
  const mastery = demonstrated ? "dominado" : DIMS.some((d) => weak(dims[d])) || input.activeMisconceptions > 0 ? "dificuldade" : "estudando";
  const missing = demonstrated
    ? []
    : DIMS.filter((d) => !strong(dims[d]))
        .slice(0, 2)
        .map((d) => (dims[d].n ? `${DIM_LABEL[d]}: ${dims[d].enough ? "abaixo do esperado" : "ainda poucas evidências"}` : `${DIM_LABEL[d]}: sem evidência`));
  return { dims: all, stage, level, mastery, missing };
}

/**
 * Revisão espaçada por estabilidade (substitui 1/3/7 dias fixos): a estabilidade (dias) cresce quando a pessoa lembra
 * sozinha e encolhe quando erra; ajuda recebida cresce menos, e conceito em que ela erra muito cresce mais devagar.
 * A importância do conceito (quantos outros dependem dele) muda a prioridade da sugestão, não o intervalo.
 */
export function nextStability(input: { stability: number; score: number; independence: Independence; errorRate: number }): number {
  const s = Math.max(0.5, input.stability || 1);
  if (input.score < 0.6) return Math.max(0.5, Math.round(s * 0.35 * 10) / 10);
  const help = input.independence === "independente" ? 1 : input.independence === "pista" ? 0.6 : 0.35;
  const growth = 1 + (0.6 + 1.4 * input.score) * help * (1 - 0.4 * Math.min(1, Math.max(0, input.errorRate)));
  return Math.min(180, Math.round(s * growth * 10) / 10);
}

export const reviewAt = (stability: number, from = new Date()) => new Date(from.getTime() + Math.max(0.5, stability) * DAY);
