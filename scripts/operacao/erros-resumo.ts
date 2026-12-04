import path from "node:path";
import type { Config } from "./config";
import { ultimasLinhas } from "./monitor";

/**
 * Resumo do registro de erros (logs/erros.jsonl e o anterior, erros.1.jsonl), agrupado pela assinatura: o mesmo
 * problema aparece numa linha só, com quantas vezes aconteceu e quando foi a última. É a leitura do dia a dia até o
 * painel do administrador ganhar essa parte (o Atsu faz o painel depois).
 *
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts erros 24
 */
type Registro = { at: string; origem: string; assinatura: string; mensagem: string; onde: string; detalhe?: string };
export type Grupo = { assinatura: string; vezes: number; origem: string; onde: string; mensagem: string; ultima: string; detalhe: string };

export function agrupar(registros: Registro[], agora: Date, horas: number): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const r of registros) {
    if (!r.at || agora.getTime() - Date.parse(r.at) > horas * 3_600_000) continue;
    const g = grupos.get(r.assinatura);
    if (g) {
      g.vezes += 1;
      if (r.at > g.ultima) g.ultima = r.at;
    } else {
      grupos.set(r.assinatura, { assinatura: r.assinatura, vezes: 1, origem: r.origem, onde: r.onde, mensagem: r.mensagem, ultima: r.at, detalhe: r.detalhe ?? "" });
    }
  }
  return [...grupos.values()].sort((a, b) => b.vezes - a.vezes || b.ultima.localeCompare(a.ultima));
}

export function resumoDeErros(config: Config, horas = 24, agora = new Date()): string {
  const logs = path.join(config.repo, "logs");
  const registros = [
    ...ultimasLinhas<Registro>(path.join(logs, "erros.1.jsonl"), 6 * 1024 * 1024),
    ...ultimasLinhas<Registro>(path.join(logs, "erros.jsonl"), 6 * 1024 * 1024),
  ];
  const grupos = agrupar(registros, agora, horas);
  if (!grupos.length) return `Nenhum erro nas últimas ${horas} h.`;
  const total = grupos.reduce((a, g) => a + g.vezes, 0);
  const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return [
    `${total} erros em ${grupos.length} grupos nas últimas ${horas} h:`,
    ...grupos.map((g) => `  ${String(g.vezes).padStart(4)}×  [${g.origem}] ${g.onde}  ${g.detalhe}\n         ${g.mensagem.slice(0, 160)}\n         última: ${hora(g.ultima)}  (assinatura ${g.assinatura})`),
  ].join("\n");
}
