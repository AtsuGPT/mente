/** Filtro de conteúdo da moderação (moderacao.ts). Puro, sem banco: a validação usa no salvar. */

/**
 * Termos barrados no título e no texto. Lista curta e conservadora (ofensas graves e incitação), comparada
 * por palavra inteira, sem acento e sem diferenciar maiúsculas: o filtro pega o óbvio e a denúncia cuida do resto.
 * Termos que aparecem em material de estudo (história, citações) ficam de fora de propósito.
 * Para mudar, edite aqui; MODERACAO_TERMOS_EXTRA (separados por vírgula) acrescenta termos sem mexer no código.
 */
const TERMOS_BASE = [
  "macaco imundo",
  "viado nojento",
  "sapatao nojenta",
  "traveco",
  "nigger",
  "faggot",
  "vai se matar",
  "kys",
];

function semAcento(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function termos() {
  const extra = (process.env.MODERACAO_TERMOS_EXTRA ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  return [...TERMOS_BASE, ...extra].map(semAcento);
}

const escapar = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** true quando o texto tem um termo barrado (palavra inteira). */
export function conteudoBarrado(texto: string): boolean {
  const alvo = semAcento(texto);
  return termos().some((termo) => new RegExp(`(^|[^a-z0-9])${escapar(termo)}($|[^a-z0-9])`).test(alvo));
}
