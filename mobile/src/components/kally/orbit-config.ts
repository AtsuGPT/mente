import type { KallyOrbitalState } from "./activity";

/**
 * Ajustes da órbita comuns aos dois motores de desenho: Skia no celular (orbital-skia) e Canvas 2D na web
 * (orbital-canvas). Mudar aqui muda os dois.
 */

export const SHAPE: Record<KallyOrbitalState, number> = { idle: 0, listening: 1, thinking: 2, responding: 3, speaking: 3, memory: 4, research: 5, docs: 6, post: 7, error: 8 };

export const STATE_LABEL: Record<KallyOrbitalState, string> = {
  idle: "Kally pronta",
  listening: "Kally escutando",
  thinking: "Kally preparando a resposta",
  memory: "Kally consultando suas memórias",
  research: "Kally pesquisando",
  docs: "Kally lendo o documento",
  post: "Kally escrevendo o rascunho",
  responding: "Kally respondendo",
  speaking: "Kally falando",
  error: "Kally: a resposta falhou",
};

/** Brilho do halo por desenho (idle, listening, thinking, responding, memory, research, docs, post, error). */
export const HALO = [0.45, 0.6, 0.85, 0.75, 0.6, 0.6, 0.6, 0.65, 0.25];
/** Raio da órbita em fração do tamanho (sobra espaço para o halo e o voo das partículas). */
export const RADIUS = 0.36;
/** Duração da troca: linhas acendem entre LINE_IN e as partículas somem até PART_OUT (s). */
export const LINE_IN = [0.8, 1.3] as const;
export const PART_OUT = [1.05, 1.6] as const;
/** Instante desenhado quando a órbita está parada (reduzir movimento, fora de foco). */
export const STILL_T = 2.2;

/**
 * No repouso já assentado (sem partículas), a órbita gira devagar. A grande (tela da Kally, entrar) roda a 60 quadros
 * por segundo para o giro sair liso (retoque de 27/11); as pequenas, a 30, e poupam bateria.
 */
export const IDLE_STEP = 1 / 30;
export const IDLE_STEP_LARGE = 1 / 90;

/** Menos partículas nos tamanhos pequenos: a forma continua legível e o quadro fica mais leve. */
export function particleCount(size: number) {
  "worklet";
  return size >= 180 ? 460 : size >= 110 ? 320 : 200;
}
