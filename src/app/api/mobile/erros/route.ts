import { z } from "zod";
import { registrarErro } from "@/server/erros";
import { clientIp, json, readJson } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { preflight as OPTIONS } from "../_lib/http";

/**
 * Erros do app (mobile/src/lib/erros.ts). Aceita sem conta (um erro na tela de login também importa) e não grava quem
 * mandou: nem conta, nem IP. O IP só serve, em memória, para o limite por aparelho (20 a cada 10 minutos), que segura um
 * app em laço ou alguém enchendo o registro. Acima do limite, responde 204 do mesmo jeito: o app não tem o que fazer.
 */
const Corpo = z.object({
  mensagem: z.string().max(1_000),
  pilha: z.string().max(4_000).nullish(),
  tela: z.string().max(200),
  plataforma: z.enum(["ios", "android", "web"]),
  fatal: z.boolean().default(false),
  versao: z.string().max(40).nullish(),
});

const JANELA_MS = 10 * 60_000;
const MAX_POR_JANELA = 20;
const porIp = new Map<string, { inicio: number; n: number }>();

function permitido(ip: string, agora = Date.now()) {
  if (porIp.size > 2_000) porIp.clear();
  const atual = porIp.get(ip);
  if (!atual || agora - atual.inicio > JANELA_MS) {
    porIp.set(ip, { inicio: agora, n: 1 });
    return true;
  }
  atual.n += 1;
  return atual.n <= MAX_POR_JANELA;
}

export async function POST(request: Request) {
  const body = await readJson(request, 8_192);
  if (body instanceof Response) return body;
  const dados = Corpo.safeParse(body);
  if (!dados.success) return json({ error: "Pedido inválido." }, { status: 400 });
  if (permitido(clientIp(request))) {
    const d = dados.data;
    registrarErro({
      origem: "app",
      mensagem: d.mensagem,
      pilha: d.pilha ?? null,
      onde: d.tela,
      detalhe: `${d.plataforma}${d.fatal ? " fatal" : ""}`,
      versao: d.versao ?? null,
    });
  }
  return new Response(null, { status: 204 });
}
