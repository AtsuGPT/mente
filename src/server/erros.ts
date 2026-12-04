import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Registro próprio de erros (Tarefa 10; decisão do Atsu em 28/11: sem serviço externo). Uma linha JSON por erro em
 * logs/erros.jsonl, do servidor (instrumentation.ts → onRequestError) e do app (/api/mobile/erros).
 *
 * Privacidade (LGPD e rótulo de privacidade da App Store, categoria "Diagnóstico"): o registro guarda o erro, onde ele
 * aconteceu e a versão, e NUNCA quem estava usando. Sem id de conta, sem IP, sem texto digitado. Antes de gravar, a
 * mensagem e a pilha passam por `limpar()`, que troca e-mails, tokens e números longos por marcadores. Um erro do Prisma
 * ou do fetch às vezes cita um valor do pedido; é isso que a limpeza pega.
 *
 * Cada erro ganha uma "assinatura" (o mesmo erro com números diferentes tem a mesma assinatura), para contar quantas vezes
 * o mesmo problema aconteceu em vez de ler 300 linhas iguais.
 */
export type Origem = "servidor" | "app";

export type ErroRegistrado = {
  at: string;
  origem: Origem;
  assinatura: string;
  mensagem: string;
  pilha: string | null;
  /** Servidor: rota do arquivo (/api/mobile/env/[env]/kally). App: a tela (segmentos do expo-router, sem valores). */
  onde: string;
  /** Servidor: método e tipo (route, render, action). App: plataforma e se derrubou a tela. */
  detalhe: string;
  versao: string | null;
};

const ARQUIVO = () => path.join(process.cwd(), "logs", "erros.jsonl");
/** Acima disso o arquivo vira erros.1.jsonl (o anterior some): o registro nunca enche o disco. */
const TAMANHO_MAX = 5 * 1024 * 1024;
/** Teto de gravações por minuto, para uma enxurrada (um laço quebrado, alguém abusando da rota do app) não travar o disco. */
const MAX_POR_MINUTO = 60;

export function limpar(texto: string, max: number): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<jwt>")
    .replace(/\b(Bearer|token|senha|password|key|secret)(["'\s:=]+)[^\s"',;]+/gi, "$1$2<oculto>")
    .replace(/\b(sk|pk|rk)-[\w-]{10,}/g, "<chave>")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "<token>")
    .replace(/\b\d{6,}\b/g, "<número>")
    .slice(0, max);
}

/** Mensagem "genérica": números, ids e textos entre aspas viram curingas, para agrupar o mesmo erro. */
function forma(mensagem: string) {
  return mensagem
    .replace(/(["'`]).*?\1/g, "…")
    .replace(/\b[0-9a-f]{8,}\b/gi, "#")
    .replace(/\d+/g, "#")
    .slice(0, 200);
}

/** Primeira linha da pilha que é código nosso (não do node_modules nem do Node). */
function primeiroQuadro(pilha: string | null) {
  const linha = pilha
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith("at ") && !/node_modules|node:internal|\(native\)/.test(l));
  return linha?.replace(/:\d+:\d+\)?$/, "") ?? "";
}

export function assinatura(origem: Origem, mensagem: string, pilha: string | null, onde: string) {
  return createHash("sha1").update(`${origem}|${forma(mensagem)}|${primeiroQuadro(pilha)}|${onde}`).digest("hex").slice(0, 12);
}

type Registry = { __mmErros?: { inicio: number; gravados: number; suprimidos: number } };
const registry = globalThis as typeof globalThis & Registry;

export function registrarErro(
  e: { origem: Origem; mensagem: string; pilha?: string | null; onde: string; detalhe?: string; versao?: string | null },
  arquivo = ARQUIVO(),
  agora = new Date(),
): ErroRegistrado | null {
  const janela = (registry.__mmErros ??= { inicio: agora.getTime(), gravados: 0, suprimidos: 0 });
  if (agora.getTime() - janela.inicio > 60_000) {
    if (janela.suprimidos) console.error(`[erros] ${janela.suprimidos} erros não registrados no último minuto (teto de ${MAX_POR_MINUTO})`);
    Object.assign(janela, { inicio: agora.getTime(), gravados: 0, suprimidos: 0 });
  }
  if (janela.gravados >= MAX_POR_MINUTO) {
    janela.suprimidos += 1;
    return null;
  }
  janela.gravados += 1;

  const mensagem = limpar(e.mensagem || "(sem mensagem)", 500);
  const pilha = e.pilha ? limpar(e.pilha.split("\n").slice(0, 12).join("\n"), 2000) : null;
  const onde = limpar(e.onde.split("?")[0], 200);
  const registro: ErroRegistrado = {
    at: agora.toISOString(),
    origem: e.origem,
    assinatura: assinatura(e.origem, mensagem, pilha, onde),
    mensagem,
    pilha,
    onde,
    detalhe: limpar(e.detalhe ?? "", 200),
    versao: e.versao ? limpar(e.versao, 40) : null,
  };
  try {
    mkdirSync(path.dirname(arquivo), { recursive: true });
    try {
      if (statSync(arquivo).size > TAMANHO_MAX) renameSync(arquivo, arquivo.replace(/\.jsonl$/, ".1.jsonl"));
    } catch {
      // ainda não existe
    }
    appendFileSync(arquivo, JSON.stringify(registro) + "\n", "utf8");
  } catch (falha) {
    // o registro nunca derruba nada; a saída do processo (site.log) ainda mostra o erro
    console.error("[erros] não consegui gravar:", (falha as Error).message);
  }
  return registro;
}

/**
 * Falha que o próprio código pegou e tratou (a pessoa recebe "tente de novo"), mas que precisa aparecer no registro:
 * o onRequestError só vê o que escapa sem tratamento.
 */
export function registrarFalha(onde: string, causa: unknown) {
  const e = causa instanceof Error ? causa : new Error(String(causa));
  return registrarErro({ origem: "servidor", mensagem: e.message, pilha: e.stack ?? null, onde, detalhe: "tratado", versao: process.env.MM_VERSAO ?? null });
}

/** Erro do servidor, a partir do que o Next entrega ao onRequestError. */
export function registrarErroDoServidor(
  erro: unknown,
  pedido: { path: string; method: string },
  contexto: { routePath?: string; routeType?: string },
) {
  const e = erro instanceof Error ? erro : new Error(String(erro));
  const digest = typeof erro === "object" && erro && "digest" in erro ? ` digest=${String((erro as { digest: unknown }).digest)}` : "";
  return registrarErro({
    origem: "servidor",
    mensagem: e.message,
    pilha: e.stack ?? null,
    onde: contexto.routePath || pedido.path,
    detalhe: `${pedido.method} ${contexto.routeType ?? ""}${digest}`.trim(),
    versao: process.env.MM_VERSAO ?? null,
  });
}
