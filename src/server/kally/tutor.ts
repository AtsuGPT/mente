import "server-only";
import { catalogModel, type CatalogModel } from "@/server/ai/catalog";
import { personLimitUsd, personSpentUsd } from "@/server/ai/person-spend";
import { overBudget } from "@/server/ai/spend";

/**
 * A professora (23/12/2026): nas respostas de estudo, um modelo mais capaz no lugar do DeepSeek. Motivo: na bancada de
 * 10/12 o gargalo do ensino era o modelo (31% das conversas com erro de conteúdo), não as instruções. O resto (papo,
 * interpretador, corretor, consertos) continua nos modelos baratos, e é isso que faz a conta caber por pessoa.
 *
 *   KALLY_TUTOR_MODEL             id de um modelo do catálogo (catalog.ts, TUTORS). Vazio (padrão): tudo como antes.
 *   KALLY_TUTOR_MAX_USD_PER_DAY   teto do dia, somando todas as pessoas (padrão US$ 2): protege a conta do OpenRouter.
 *
 * Passou do teto do dia ou do limite do mês da pessoa (person-spend.ts), ou o modelo falhou: a resposta sai do modelo de
 * antes, sem aviso de erro.
 */
export const tutorLimitUsd = () => {
  const v = Number(process.env.KALLY_TUTOR_MAX_USD_PER_DAY);
  return Number.isFinite(v) && v > 0 ? v : 2;
};

export function tutorModel(): CatalogModel | null {
  const id = (process.env.KALLY_TUTOR_MODEL || "").trim();
  if (!id) return null;
  const model = catalogModel(id);
  if (!model) console.warn(`KALLY_TUTOR_MODEL="${id}" não está no catálogo (catalog.ts): a professora fica desligada.`);
  return model ?? null;
}

/** Quem dá a resposta de estudo desta pessoa agora, ou por que não é a professora (vai para o registro). */
export async function pickTutor(userId: string, spentUsd: (id: string) => Promise<number> = personSpentUsd): Promise<{ model: CatalogModel | null; reason: string | null }> {
  const model = tutorModel();
  if (!model) return { model: null, reason: null };
  if (overBudget(model.id, tutorLimitUsd())) return { model: null, reason: "teto do dia da professora" };
  // Sem conseguir ler o gasto, vale o barato: o limite existe para a conta não fugir.
  const spent = await spentUsd(userId).catch(() => Number.POSITIVE_INFINITY);
  if (spent >= personLimitUsd()) return { model: null, reason: "limite do mês da pessoa" };
  return { model, reason: null };
}
