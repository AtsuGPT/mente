import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { apiLimitUsd, spendSummary } from "@/server/ai/spend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Saúde do site, para o monitor (scripts/operacao/monitor.ts). Pública e mínima: diz só se o processo e o banco
 * respondem. Com o cabeçalho x-saude-token igual a SAUDE_TOKEN, acrescenta o gasto do dia por modelo e o teto de cada
 * um (lidos pelas funções de spend.ts, sem tocar no armazenamento). Sem SAUDE_TOKEN configurado, o detalhe nunca sai.
 *
 * 503 quando o banco não responde: para quem vigia, um site que abre mas não lê o banco está fora do ar.
 */
function tokenConfere(request: Request) {
  const esperado = process.env.SAUDE_TOKEN;
  const recebido = request.headers.get("x-saude-token");
  if (!esperado || !recebido) return false;
  // Compara os resumos (mesmo tamanho) em tempo constante: o tempo da resposta não entrega o token aos poucos.
  const a = createHash("sha256").update(esperado).digest();
  const b = createHash("sha256").update(recebido).digest();
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const inicio = Date.now();
  let bancoOk = true;
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    bancoOk = false;
  }
  const corpo: Record<string, unknown> = { ok: bancoOk, banco: { ok: bancoOk, ms: Date.now() - inicio } };
  if (tokenConfere(request)) {
    const gasto = spendSummary();
    corpo.gasto = {
      dia: gasto.day,
      modelos: Object.entries(gasto.models).map(([modelo, v]) => ({ modelo, usd: v.usd, pedidos: v.requests, limite: apiLimitUsd(modelo) })),
    };
  }
  return Response.json(corpo, { status: bancoOk ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
