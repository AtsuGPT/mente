import "server-only";
import type { AiMessage } from "@/server/ai";
import type { WebResult } from "@/server/web-search";

/** Auxiliares de um pedido à Kally (saíram da rota em 27/11, sem mudança de comportamento). */

// Pedido de resposta curta ("explica rapidinho", "resumido"): sem o interpretador, a profundidade era sempre média e
// o Dudu recebeu seis seções com exercícios quando pediu a segunda lei de Newton "rapidinho" (simulação, rodada 1).
export const BRIEF = /\b(rapidinho|rapidamente|r[aá]pido|resumid[oa]|resumindo|curt[oa]|curtinh[oa]|em poucas palavras|s[oó] o b[aá]sico|sem enrola[cç][aã]o|direto ao ponto|em uma frase)\b/i;

/** A mensagem cita o nome (ou sobrenome) de quem escreveu o post. */
export function namesAuthor(message: string, author: string | null | undefined) {
  if (!author) return false;
  const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const text = ` ${fold(message).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return fold(author).split(/[^\p{L}\p{N}]+/u).some((w) => w.length >= 3 && text.includes(` ${w} `));
}

/**
 * Quanto um pedido grande espera a GPU ligar antes de ir para o 8B (KALLY_REMOTE_WAIT_MS, padrão 6 min; "0" desliga
 * a espera). Em 10/11 a instância levou ~5 min do pedido até a primeira resposta remota.
 */
export const remoteWaitMs = () => {
  const v = Number(process.env.KALLY_REMOTE_WAIT_MS);
  return process.env.KALLY_REMOTE_WAIT_MS !== undefined && process.env.KALLY_REMOTE_WAIT_MS !== "" && Number.isFinite(v) && v >= 0 ? v : 360_000;
};

/**
 * Resposta cortada pelo limite de tokens (finish_reason/done_reason "length"): a Kally continua de onde parou, sem
 * repetir. Antes, a frase terminava no meio e passava por completa. No máximo MAX_CONTINUATIONS vezes por resposta.
 */
export const MAX_CONTINUATIONS = 2;
export function continueFrom(base: AiMessage[], written: string): AiMessage[] {
  const tail = written.length > 6_000 ? written.slice(-6_000) : written;
  return [
    ...base,
    { role: "assistant", content: tail },
    { role: "user", content: "Continue exatamente de onde você parou (mesmo que seja no meio de uma frase, tabela ou lista), sem repetir nada do que já escreveu, sem introdução e sem comentar que está continuando. Termine a resposta normalmente." },
  ];
}

/** Até 3 sites das fontes, para a etapa dizer de onde vem a base: ", como g1.globo.com, cdc.gov e uol.com.br". */
export function siteNames(web: WebResult[], prefix = ", como ") {
  const names = [...new Set(web.map((w) => { try { return new URL(w.url).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean))].slice(0, 3);
  if (!names.length) return "";
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
  return prefix.startsWith(",") ? `${prefix}${list}` : `${prefix}${list}.`;
}

// Limite por pessoa, em memória: protege o provedor de IA de uso excessivo.
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_PER_WINDOW = 40;
export const usage = new Map<string, { count: number; resetAt: number }>();
export function allowed(userId: string) {
  const now = Date.now();
  const entry = usage.get(userId);
  if (!entry || entry.resetAt <= now) {
    usage.set(userId, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

/** Texto de um campo do pedido: aparado e com teto de tamanho ("" se não for texto). */
export const textField = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Assunto de um pedido de post para a busca na internet: sem o pedido em volta ("faz um post completo, com fontes,
 * sobre …"). Sem "sobre/a respeito de", tira só o verbo e o "post" do começo.
 */
export function postTopic(message: string) {
  const about = message.match(/\b(?:sobre|a respeito d[eoa]s?|acerca d[eoa]s?|falando d[eoa]s?)\s+([\s\S]{8,})$/i);
  const topic = about ? about[1] : message.replace(/^[\s\S]{0,80}?\b(post|pensamento|texto|publica[cç][aã]o)\b[^,:]*[,:]?\s*/i, "");
  return (topic.trim() || message).slice(0, 300);
}

/**
 * Conversa salva retomada depois de um tempo (a pessoa saiu e voltou no outro dia): a Kally sabe que houve uma pausa e
 * continua o trabalho de onde parou, com naturalidade, em vez de agir como se a última mensagem fosse de agora ou
 * começar do zero. Menos de 6 horas de pausa: nada muda.
 */
export function resumedNote(lastAt?: Date | string) {
  if (!lastAt) return null;
  const hours = (Date.now() - new Date(lastAt).getTime()) / 3_600_000;
  if (!Number.isFinite(hours) || hours < 6) return null;
  const days = Math.round(hours / 24);
  const gap = hours < 20 ? `${Math.round(hours)} horas` : days <= 1 ? "um dia (a conversa é de ontem)" : `${days} dias`;
  return `RETOMADA: a pessoa voltou a esta conversa depois de ${gap}. Continue o trabalho de onde vocês pararam, usando o que já foi conversado acima. Se ajudar, lembre em uma frase onde a conversa estava; não repita o que já foi dito e não se apresente de novo.`;
}
