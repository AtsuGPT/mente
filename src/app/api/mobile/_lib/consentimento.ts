import "server-only";
import { error } from "./http";

/**
 * Rotas do app que mandam dados à IA de outras empresas (OpenRouter e os provedores dos modelos) só atendem com a
 * permissão da pessoa, que o app pede antes e manda no cabeçalho (mobile/src/lib/consentimento-ia.ts).
 * App Store, diretriz 5.1.2(i): avisar e ter permissão explícita antes de compartilhar dados pessoais com IA de terceiros.
 *
 * A versão tem de ser a mesma do app: quando o texto do aviso muda de um jeito que importe, as duas sobem juntas.
 */
export const VERSAO_CONSENTIMENTO_IA = "1";

export function exigirConsentimentoIa(request: Request): Response | null {
  if (request.headers.get("x-consentimento-ia") === VERSAO_CONSENTIMENTO_IA) return null;
  return error("Para usar a Kally, permita o envio ao provedor de IA (em Conta, no app).", 428, { codigo: "consentimento-ia" });
}
