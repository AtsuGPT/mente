import type { GenerationStats } from "@/server/ai";
import type { RouteDecision } from "@/server/kally/router";
import type { LpfDecision } from "@/server/kally/lpf";
import type { CatalogModel } from "@/server/ai/catalog";

/**
 * Estado mutável de um turno da Kally (um pedido e a resposta dele). Antes eram variáveis soltas da rota que as funções
 * de geração (runLocal, runRemote, runDeep) mudavam por fora; agora vivem num objeto só, que a rota e turn/generate.ts
 * compartilham e que o registro de desempenho lê no fim.
 */
export type DeepReport = { effort: string; parts: number; target: string; retried: number; dropped: number; skipped: number; trimmed: number; ms: number };

export type TurnState = {
  /** onde responde e por quê (o roteador decide; quedas e a espera da GPU mudam) */
  route: RouteDecision;
  /** por que a resposta caiu do modelo escolhido para outro, se caiu */
  remoteFallback: string | null;
  /** escolha do roteador LPF (KALLY_ROUTER=lpf), com os candidatos e o registro da camada externa */
  lpf: LpfDecision | null;
  /** a escolha do LPF vale neste pedido (KALLY_ROUTER=lpf); senão é só sombra no registro */
  lpfApplied: boolean;
  /** a professora (tutor.ts) dá esta resposta de estudo; volta a null se ela falhar antes do 1º texto */
  tutor: CatalogModel | null;
  /** o modelo que deveria responder (antes de qualquer queda) */
  intended: string | null;
  /** o texto já mandado à pessoa */
  answer: string;
  continuations: number;
  deepReport: DeepReport | null;
  postReview: { applied: number; proposed: number; ms: number; ok: boolean } | null;
  /** o modelo que gerou de fato */
  modelName: string | null;
  stats: GenerationStats | null;
  /** quando o 1º texto chegou à pessoa (ms desde 1970; 0 = ainda não) */
  firstText: number;
};

export function newTurn(): TurnState {
  return { route: { target: "local", reason: "fora do pipeline" }, remoteFallback: null, lpf: null, lpfApplied: false, tutor: null, intended: null, answer: "", continuations: 0, deepReport: null, postReview: null, modelName: null, stats: null, firstText: 0 };
}
