import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { activeCatalog, catalogModel, estimateUsd, type CatalogModel, type Role, type Tier } from "@/server/ai/catalog";
import { apiLimitUsd, overBudget } from "@/server/ai/spend";
import type { IntentKind } from "@/server/kally/intent-kinds";

/**
 * Roteador LPF — Lowest Price First (Tarefa 2). Para cada pedido, o modelo mais barato que dá conta:
 *
 *   1. classe do pedido (leve, conversa, estudo, prova, conta, código, post, revisão, análise) e o papel (geral, código,
 *      documento) que ela pede;
 *   2. camada mínima pela complexidade (econômica → complexa; externa só em pedidos enormes);
 *   3. entre os modelos da camada e do papel (todos titulares), o de menor custo esperado por acerto:
 *      preço dos tokens estimados ÷ chance de dar conta. É o "preço × tentativas": quem erra mais custa mais por
 *      resposta boa. A chance começa igual para todos (9 em 10) e se ajusta com o que acontece nos pedidos de verdade
 *      (recordOutcome: queda para outro modelo, erro, questão que precisou de conserto);
 *   4. modelo que cai abaixo de 8 em 10 numa classe sai da disputa dela; sem ninguém na camada, sobe uma camada.
 *      Fora do ar, com falha recente ou no teto do dia: fora da disputa naquele momento.
 *
 * Desligado por padrão: KALLY_ROUTER=lpf liga. A camada externa tem chave própria: KALLY_EXTERNAL=registro (padrão) só
 * anota no registro quando ela seria usada; "ligado" chama de verdade (e exige KALLY_EXTERNAL_MAX_USD_PER_DAY).
 */

export type TaskClass = "leve" | "conversa" | "estudo" | "prova" | "conta" | "codigo" | "post" | "revisao" | "analise";

export const lpfEnabled = () => process.env.KALLY_ROUTER === "lpf";
export const externalMode = (): "desligado" | "registro" | "ligado" => {
  const v = process.env.KALLY_EXTERNAL;
  return v === "ligado" || v === "desligado" ? v : "registro";
};

export type LpfSignals = {
  kind: IntentKind;
  competence: "estudo" | "post" | "analise" | null;
  mode: string;
  casual: boolean;
  /** pede código ou contas (remote-style: asksForCode/asksForMath) */
  code: boolean;
  math: boolean;
  /** raciocínio que modelos pequenos erram (router.ts HARD) */
  hard: boolean;
  deep: boolean;
  /** esforço escolhido pela pessoa no app */
  effort: "normal" | "aprofundado" | "maximo";
  brief: boolean;
  materialChars: number;
  sources: number;
  /** post com rascunho nesta resposta e post elaborado */
  draftsPost: boolean;
  bigPost: boolean;
  promptTokens: number;
};

const CLASS_OF: Record<IntentKind, TaskClass> = {
  casual: "leve", relato: "leve", pergunta: "conversa", continuacao: "conversa", ensino: "estudo", esclarecimento: "estudo", orientacao: "estudo",
  prova: "prova", programacao: "codigo", depuracao: "codigo", conta: "conta", publicacao: "post", revisao: "revisao", analise: "analise",
};

export function taskClass(s: Pick<LpfSignals, "kind" | "casual" | "code" | "math" | "competence" | "mode">): TaskClass {
  if (s.casual) return "leve";
  if (s.code) return "codigo";
  if (s.math && CLASS_OF[s.kind] !== "post") return "conta";
  if (s.competence === "post") return "post";
  if (s.competence === "analise") return "analise";
  if (s.mode === "revisar") return "revisao";
  return CLASS_OF[s.kind];
}

/** Tokens de saída esperados por classe (estimativa para o preço; o registro de produção mostra os reais). */
const OUTPUT_TOKENS: Record<TaskClass, number> = { leve: 150, conversa: 600, estudo: 1_400, prova: 1_200, conta: 900, codigo: 1_500, post: 900, revisao: 1_000, analise: 1_300 };

/** Pedido enorme: só aí a camada externa entra. Os limites podem mudar pelo .env sem mexer no código. */
export function hugeRequest(s: LpfSignals): string | null {
  const minChars = Number(process.env.KALLY_EXTERNAL_MIN_CHARS) || 40_000;
  const giantChars = Number(process.env.KALLY_EXTERNAL_GIANT_CHARS) || 120_000;
  if (s.materialChars >= giantChars) return `material gigante (${s.materialChars} caracteres)`;
  if (s.materialChars >= minChars && (s.deep || s.effort !== "normal")) return `material enorme (${s.materialChars} caracteres) com esforço profundo`;
  if (s.effort === "maximo" && s.sources >= 8 && (s.deep || s.hard)) return `esforço máximo com ${s.sources} fontes`;
  return null;
}

/** Camada mínima e papel, pela complexidade do pedido. */
export function floorOf(cls: TaskClass, s: LpfSignals): { tier: Tier; role: Role; reason: string } {
  const role: Role = s.promptTokens > 100_000 ? "documento" : cls === "codigo" || cls === "conta" ? "codigo" : "geral";
  if (role === "documento") return { tier: "complexa", role, reason: "contexto longo" };
  if (s.effort !== "normal") return { tier: "complexa", role, reason: `esforço ${s.effort}` };
  switch (cls) {
    case "leve":
      return { tier: "economica", role, reason: "papo" };
    case "conversa":
      return s.hard || (s.sources >= 4 && s.deep) ? { tier: "complexa", role, reason: "pergunta com raciocínio ou várias fontes" } : { tier: "economica", role, reason: "pergunta comum" };
    case "estudo":
      return s.deep || s.materialChars > 6_000 ? { tier: "complexa", role, reason: "estudo aprofundado" } : { tier: "economica", role, reason: "explicação comum" };
    case "post":
      return s.draftsPost && (s.bigPost || s.materialChars > 2_000) ? { tier: "complexa", role, reason: "post elaborado" } : { tier: "economica", role, reason: "post curto ou pergunta sobre o post" };
    default:
      return { tier: "complexa", role, reason: `classe ${cls}` };
  }
}

// ——— o que aconteceu nos pedidos de verdade (tabela KallyLpfScore no Postgres)
//
// A escolha do modelo lê da memória, sem esperar o banco. O banco é a fonte que sobrevive: ao subir, o processo carrega
// a tabela; cada resultado vai para ela 2 s depois (em lote), com acertos e falhas somados como incremento (assim duas
// instâncias não apagam a conta uma da outra) e as médias de tempo e tamanho gravadas como estão. A cada 5 min a
// memória é recarregada do banco. Na primeira vez, se a tabela está vazia, o antigo logs/kally-lpf.json é copiado
// para ela (uma vez só: depois de copiado, a tabela não está mais vazia).

type Score = { ok: number; fail: number; ms: number; out: number };
type Ledger = { models: Record<string, Partial<Record<TaskClass, Score>>> };
type Pending = Map<string, { model: string; cls: TaskClass; ok: number; fail: number }>;
const OLD_FILE = () => path.join(process.cwd(), "logs", "kally-lpf.json");
const RELOAD_MS = 5 * 60_000;
const registry = globalThis as typeof globalThis & {
  __kallyLpf?: Ledger;
  __kallyLpfPending?: Pending;
  __kallyLpfTimer?: ReturnType<typeof setTimeout>;
  __kallyLpfReload?: ReturnType<typeof setInterval>;
  __kallyLpfFailedAt?: Record<string, number>;
};

/** Os testes não abrem o banco (tests/setup-env.ts liga MM_TESTES). */
const persists = () => !process.env.MM_TESTES;

function ledger(): Ledger {
  if (!registry.__kallyLpf) {
    registry.__kallyLpf = { models: {} };
    if (persists()) {
      void load();
      registry.__kallyLpfReload = setInterval(() => void load(), RELOAD_MS);
      registry.__kallyLpfReload.unref?.();
    }
  }
  return registry.__kallyLpf;
}

async function load() {
  try {
    let rows = await db.kallyLpfScore.findMany();
    if (!rows.length) rows = await importOldFile();
    const l = registry.__kallyLpf!;
    for (const r of rows) {
      const cls = r.taskClass as TaskClass;
      const pending = registry.__kallyLpfPending?.get(`${r.model}
${cls}`);
      // O que ainda não foi gravado continua contando por cima do que veio do banco.
      (l.models[r.model] ??= {})[cls] = { ok: r.ok + (pending?.ok ?? 0), fail: r.fail + (pending?.fail ?? 0), ms: r.ms, out: r.out };
    }
  } catch (cause) {
    console.error("LPF: não consegui ler o aprendizado do banco:", cause instanceof Error ? cause.message : cause);
  }
}

async function importOldFile() {
  let old: Ledger;
  try {
    old = JSON.parse(readFileSync(OLD_FILE(), "utf8")) as Ledger;
  } catch {
    return [];
  }
  const data = Object.entries(old.models ?? {}).flatMap(([model, byClass]) =>
    Object.entries(byClass ?? {}).map(([taskClass, s]) => ({ model, taskClass, ok: s?.ok ?? 0, fail: s?.fail ?? 0, ms: s?.ms ?? 0, out: s?.out ?? 0 })),
  );
  if (data.length) await db.kallyLpfScore.createMany({ data, skipDuplicates: true });
  return db.kallyLpfScore.findMany();
}

function save(model: string, cls: TaskClass, ok: boolean) {
  if (!persists()) return;
  const pending = (registry.__kallyLpfPending ??= new Map());
  const key = `${model}
${cls}`;
  const entry = pending.get(key) ?? { model, cls, ok: 0, fail: 0 };
  entry[ok ? "ok" : "fail"] += 1;
  pending.set(key, entry);
  if (registry.__kallyLpfTimer) return;
  registry.__kallyLpfTimer = setTimeout(() => void flush(), 2_000);
  registry.__kallyLpfTimer.unref?.();
}

async function flush() {
  registry.__kallyLpfTimer = undefined;
  const pending = registry.__kallyLpfPending;
  if (!pending?.size) return;
  const batch = [...pending.values()];
  pending.clear();
  for (const p of batch) {
    const s = registry.__kallyLpf?.models[p.model]?.[p.cls];
    try {
      await db.kallyLpfScore.upsert({
        where: { model_taskClass: { model: p.model, taskClass: p.cls } },
        create: { model: p.model, taskClass: p.cls, ok: p.ok, fail: p.fail, ms: s?.ms ?? 0, out: s?.out ?? 0 },
        update: { ok: { increment: p.ok }, fail: { increment: p.fail }, ms: s?.ms ?? 0, out: s?.out ?? 0 },
      });
    } catch (cause) {
      // o registro nunca derruba a resposta; a conta continua na memória
      console.error("LPF: não consegui gravar o aprendizado:", cause instanceof Error ? cause.message : cause);
    }
  }
}

/** Prior: 9 acertos em 10 para todo modelo, até os pedidos reais mostrarem outra coisa. */
const PRIOR_OK = 9;
const PRIOR_FAIL = 1;
const MIN_SUCCESS = 0.8;

export function successRate(model: string, cls: TaskClass): number {
  const s = ledger().models[model]?.[cls];
  return ((s?.ok ?? 0) + PRIOR_OK) / ((s?.ok ?? 0) + (s?.fail ?? 0) + PRIOR_OK + PRIOR_FAIL);
}

/** Resultado de um pedido: entra na chance de dar conta, no tempo e no tamanho médio da resposta. */
export function recordOutcome(model: string, cls: TaskClass, outcome: { ok: boolean; ms?: number; outputTokens?: number }) {
  if (!catalogModel(model)) return;
  const l = ledger();
  const byClass = (l.models[model] ??= {});
  const s = (byClass[cls] ??= { ok: 0, fail: 0, ms: 0, out: 0 });
  if (outcome.ok) s.ok += 1;
  else {
    s.fail += 1;
    (registry.__kallyLpfFailedAt ??= {})[model] = Date.now();
  }
  // Médias móveis (pesam mais os pedidos recentes).
  if (outcome.ms) s.ms = s.ms ? Math.round(s.ms * 0.8 + outcome.ms * 0.2) : outcome.ms;
  if (outcome.outputTokens) s.out = s.out ? Math.round(s.out * 0.8 + outcome.outputTokens * 0.2) : outcome.outputTokens;
  save(model, cls, outcome.ok);
}

/** Falha nos últimos 2 minutos: fora da disputa por enquanto. */
const coolingDown = (model: string) => Date.now() - (registry.__kallyLpfFailedAt?.[model] ?? 0) < 120_000;

// ——— a escolha

export type Candidate = { id: string; usdPerSuccess: number; success: number; skipped?: string };
export type LpfDecision = {
  cls: TaskClass;
  tier: Tier;
  role: Role;
  model: CatalogModel;
  reason: string;
  candidates: Candidate[];
  /** pedido enorme: o que a camada externa faria (registro) ou fez (ligado) */
  external: { wanted: string; model: string | null; used: boolean } | null;
};

const TIERS: Tier[] = ["economica", "complexa", "externa"];

function pick(tier: Tier, role: Role, cls: TaskClass, s: LpfSignals, out: number): { best: CatalogModel | null; candidates: Candidate[] } {
  const candidates: Candidate[] = [];
  let best: CatalogModel | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const m of activeCatalog().filter((x) => x.tier === tier && x.roles.includes(role))) {
    const success = successRate(m.id, cls);
    const usd = estimateUsd(m, s.promptTokens, out);
    const c: Candidate = { id: m.id, usdPerSuccess: usd / success, success: Math.round(success * 100) / 100 };
    if (m.context < s.promptTokens + out) c.skipped = "contexto pequeno";
    else if (overBudget(m.id, apiLimitUsd(m.id))) c.skipped = "teto do dia";
    else if (coolingDown(m.id)) c.skipped = "falha recente";
    else if (success < MIN_SUCCESS) c.skipped = `dá conta em ${Math.round(success * 100)}%`;
    candidates.push(c);
    if (!c.skipped && c.usdPerSuccess < bestScore) [best, bestScore] = [m, c.usdPerSuccess];
  }
  return { best, candidates };
}

export function routeLpf(s: LpfSignals): LpfDecision | null {
  const cls = taskClass(s);
  const floor = floorOf(cls, s);
  const out = OUTPUT_TOKENS[cls];
  const huge = hugeRequest(s);
  let external: LpfDecision["external"] = null;
  if (huge && externalMode() !== "desligado") {
    const role: Role = cls === "codigo" || cls === "conta" ? "codigo" : s.materialChars >= 40_000 || floor.role === "documento" ? "documento" : "geral";
    const ext = pick("externa", role, cls, s, out);
    const use = externalMode() === "ligado" && !!ext.best;
    external = { wanted: huge, model: ext.best?.id ?? null, used: use };
    if (use && ext.best) return { cls, tier: "externa", role, model: ext.best, reason: `pedido enorme: ${huge}`, candidates: ext.candidates, external };
  }
  // Da camada mínima para cima (sem a externa, que só entra acima): a primeira com alguém que dá conta.
  const all: Candidate[] = [];
  for (const tier of TIERS.slice(TIERS.indexOf(floor.tier), 2)) {
    const r = pick(tier, floor.role, cls, s, out);
    all.push(...r.candidates);
    if (r.best) return { cls, tier, role: floor.role, model: r.best, reason: tier === floor.tier ? floor.reason : `${floor.reason}; ninguém da camada ${floor.tier} disponível`, candidates: all, external };
    // Papel documento sem ninguém: o geral da mesma camada, se a janela couber.
    if (floor.role === "documento") {
      const g = pick(tier, "geral", cls, s, out);
      all.push(...g.candidates);
      if (g.best) return { cls, tier, role: "geral", model: g.best, reason: `${floor.reason}; nenhum de documento disponível`, candidates: all, external };
    }
  }
  return null;
}

/** Resumo do que o roteador aprendeu (painel do administrador). */
export function lpfSummary() {
  return ledger().models;
}
