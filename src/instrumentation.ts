import type { Instrumentation } from "next";

/**
 * Erros do servidor vão para o registro próprio (src/server/erros.ts → logs/erros.jsonl). O Next chama isto para todo
 * erro que ele captura: páginas, rotas de API, ações e o proxy. Só no runtime Node (o registro usa o disco).
 */
export const onRequestError: Instrumentation.onRequestError = async (erro, pedido, contexto) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registrarErroDoServidor } = await import("@/server/erros");
  registrarErroDoServidor(erro, pedido, contexto);
};
