/**
 * Catálogo de modelos do roteador LPF (Tarefa 2, decisões do dono do projeto em 27/11/2026). Todos pelo OpenRouter
 * (mesmo endereço e chave da Kally 32). O modelo local fica fora por enquanto.
 *
 *   econômica  o mais barato que dá conta do dia a dia
 *   complexa   custo-benefício; três papéis com dois titulares cada (os dois disputam cada pedido pelo LPF; "reserva"
 *              não é estepe)
 *   externa    fronteira, qualidade acima de custo, só pedidos enormes (começa em modo registro: KALLY_EXTERNAL)
 *
 * Preços em US$ por milhão de tokens (entrada, saída), da lista pública do OpenRouter em 27/11/2026. O custo cobrado de
 * verdade vem de usage.cost em cada resposta; estes números servem para o roteador estimar e para o spend.ts quando a
 * API não informa o custo.
 *
 * KALLY_LPF_OFF="id1,id2" tira modelos da disputa sem mudar o código.
 */

export type Tier = "economica" | "complexa" | "externa";
/** geral = conversa e raciocínio; codigo = programação e contas; documento = contexto longo */
export type Role = "geral" | "codigo" | "documento";
/** Como pedir mais ou menos raciocínio (ai.ts remoteReasoning). */
export type Reasoning = "effort" | "toggle";

export type CatalogModel = {
  id: string;
  label: string;
  tier: Tier;
  roles: Role[];
  price: [number, number];
  /** janela de contexto em tokens */
  context: number;
  reasoning: Reasoning;
  /** por que está aqui (aparece no painel e no relatório) */
  why: string;
};

const M = 1_000;

export const CATALOG: CatalogModel[] = [
  // ——— econômica
  { id: "openai/gpt-oss-20b", label: "Kally 1.5", tier: "economica", roles: ["geral"], price: [0.03, 0.13], context: 131 * M, reasoning: "effort", why: "o mais barato que conversa bem; já é a Kally 1.5" },
  // ——— complexa: geral e raciocínio
  { id: "openai/gpt-oss-120b", label: "Kally 32", tier: "complexa", roles: ["geral"], price: [0.05, 0.25], context: 131 * M, reasoning: "effort", why: "a Kally 32 de hoje; o mais barato da camada" },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna", tier: "complexa", roles: ["geral"], price: [0.1, 0.5], context: 1_050 * M, reasoning: "effort", why: "geração mais nova, rápida e barata; outro provedor" },
  // ——— complexa: código e contas
  { id: "deepseek/deepseek-v4.1-flash-1017", label: "Kally Coding", tier: "complexa", roles: ["codigo"], price: [0.15, 0.6], context: 1_048 * M, reasoning: "toggle", why: "o Kally Coding de hoje (60/60 nas contas difíceis de 15/11)" },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", tier: "complexa", roles: ["codigo"], price: [0.1, 0.5], context: 1_000 * M, reasoning: "effort", why: "mais barato que o DeepSeek e forte em código" },
  // ——— complexa: documento e contexto longo (no lugar do Qwen 32B da Vast; o 120B tem 131 mil de janela)
  { id: "qwen/qwen3.8-flash", label: "Qwen 3.8 Flash", tier: "complexa", roles: ["documento"], price: [0.15, 0.47], context: 1_000 * M, reasoning: "effort", why: "1 milhão de tokens de janela pelo preço do Coding" },
  { id: "z-ai/glm-5.3-flash", label: "GLM 5.3 Flash", tier: "complexa", roles: ["documento"], price: [0.15, 0.5], context: 1_048 * M, reasoning: "effort", why: "mesma janela e preço; outro provedor" },
  // ——— externa: só pedidos enormes
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon", tier: "externa", roles: ["documento"], price: [2, 10], context: 1_048 * M, reasoning: "effort", why: "documento enorme: janela de 1 milhão, preço de Sonnet" },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", tier: "externa", roles: ["documento", "codigo"], price: [2, 10], context: 1_000 * M, reasoning: "effort", why: "o mais forte em código nessa faixa; também documento" },
  { id: "openai/gpt-6-sol", label: "GPT-6 Sol", tier: "externa", roles: ["codigo"], price: [2, 10], context: 1_050 * M, reasoning: "effort", why: "mesmo preço do Sonnet; outro provedor" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", tier: "externa", roles: ["geral"], price: [4, 20], context: 1_000 * M, reasoning: "effort", why: "raciocínio máximo antes do salto de preço" },
  { id: "openai/gpt-5.6-terra", label: "GPT-5.6 Terra", tier: "externa", roles: ["geral"], price: [2, 12], context: 1_050 * M, reasoning: "effort", why: "raciocínio de fronteira mais barato que o Opus" },
];

/** Só por escolha manual (fora do automático pelo preço). */
export const MANUAL_ONLY: CatalogModel[] = [
  { id: "openai/gpt-6-astra", label: "GPT-6 Astra", tier: "externa", roles: ["geral", "codigo", "documento"], price: [10, 50], context: 1_050 * M, reasoning: "effort", why: "o topo da OpenAI; 2,5× o Opus" },
];

/**
 * Professora (23/12/2026): modelos que podem dar as respostas de estudo com KALLY_TUTOR_MODEL (tutor.ts). Fora da disputa do
 * LPF, que escolhe pelo preço. Preços e índice geral de inteligência (Artificial Analysis) da lista pública do OpenRouter em
 * 23/12/2026; no mesmo índice, o DeepSeek de hoje (1017) tem 31. O índice é geral: ensinar bem em português só a bancada diz.
 */
export const TUTORS: CatalogModel[] = [
  { id: "deepseek/deepseek-v4.1-flash-1214", label: "DeepSeek V4.1 Flash (dez.)", tier: "complexa", roles: ["geral"], price: [0.019, 0.13], context: 1_048 * M, reasoning: "toggle", why: "índice 38; a versão nova do modelo de hoje, mais barata" },
  { id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra", tier: "externa", roles: ["geral"], price: [1, 5], context: 1_050 * M, reasoning: "effort", why: "índice 47 pela metade do preço do Sonnet" },
  { id: "google/gemini-helium", label: "Gemini Helium", tier: "externa", roles: ["geral"], price: [1.5, 7.5], context: 1_048 * M, reasoning: "effort", why: "índice 55, 25% mais barato que o Sonnet" },
  { id: "anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6", tier: "externa", roles: ["geral"], price: [2, 10], context: 1_000 * M, reasoning: "effort", why: "índice 59, o mais alto até US$ 2 por milhão de entrada" },
];

export function catalogModel(id: string): CatalogModel | undefined {
  return [...CATALOG, ...MANUAL_ONLY, ...TUTORS].find((m) => m.id === id);
}

/** Modelos em disputa agora (sem os desligados por KALLY_LPF_OFF). */
export function activeCatalog(): CatalogModel[] {
  const off = new Set((process.env.KALLY_LPF_OFF || "").split(",").map((s) => s.trim()).filter(Boolean));
  return CATALOG.filter((m) => !off.has(m.id));
}

/** Custo estimado de um pedido em US$. */
export const estimateUsd = (m: Pick<CatalogModel, "price">, promptTokens: number, outputTokens: number) => (promptTokens * m.price[0] + outputTokens * m.price[1]) / 1e6;
