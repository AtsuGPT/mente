import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Configuração da operação (backup, teste de restauração e monitor). Fica FORA do repositório, em
 * C:\Users\satan\minha-mente-servicos\operacao.json (ou no caminho de MM_OPERACAO_CONFIG), porque guarda segredos:
 * a chave que cifra a cópia no OneDrive, o tópico do ntfy e o token da rota de saúde. O registrar-tarefas.ps1 cria
 * o arquivo na primeira vez.
 *
 * O banco vem do DATABASE_URL (do ambiente ou, se não houver, do .env do repositório), do mesmo jeito que o
 * publicar.ps1 descobre o arquivo: assim o backup acompanha o banco que o site usa, inclusive quando ele virar Postgres.
 */
export type Config = {
  /** Checkout que o site usa (logs/, .env, prisma/schema.prisma). */
  repo: string;
  /** Onde ficam os backups locais e as fichas (.json). */
  pastaBackups: string;
  /** Cópia fora do PC (pasta do OneDrive ou de um SSD externo). Vazio = sem cópia fora. */
  pastaFora: string;
  /** Chave AES-256 em base64 (32 bytes). Guarde também no gerenciador de senhas: sem ela a cópia do OneDrive não abre. */
  chave: string;
  /** Onde o monitor e o teste guardam o estado e o registro (operacao.log). */
  pastaEstado: string;
  ntfy: { servidor: string; topico: string };
  /** Endereços da rota de saúde: o local (o processo) e o público (o túnel). */
  sites: { nome: string; url: string }[];
  /** Mesmo valor de SAUDE_TOKEN no .env do site; libera o detalhe (gasto). Vazio = o monitor não confere o gasto. */
  saudeToken: string;
  /** Pasta do pg_dump/pg_restore/psql, quando o banco for Postgres (vazio = os do PATH). */
  pgBin: string;
  limites: Limites;
};

export type Limites = {
  /** Falhas seguidas da rota de saúde antes de avisar (uma queda de 5 s durante a publicação não conta). */
  siteFalhasSeguidas: number;
  /** Fração de erros nos últimos pedidos da Kally que dispara o aviso. */
  kallyTaxaErro: number;
  /** Mínimo de pedidos na janela para a taxa valer alguma coisa. */
  kallyMinPedidos: number;
  kallyJanelaPedidos: number;
  kallyJanelaMinutos: number;
  /** Fração do teto diário de um modelo que dispara o aviso de gasto. */
  gastoFracao: number;
  discoMinimoGB: number;
  /** Erros registrados (servidor + app, logs/erros.jsonl) em 15 minutos que disparam o aviso. */
  errosEm15Min: number;
  /** Idade máxima do último backup e do último teste de restauração. */
  backupHorasMax: number;
  restauracaoDiasMax: number;
  /** De quanto em quanto tempo repetir um aviso que continua valendo. */
  lembreteHoras: number;
};

export const LIMITES_PADRAO: Limites = {
  siteFalhasSeguidas: 2,
  kallyTaxaErro: 0.2,
  kallyMinPedidos: 5,
  kallyJanelaPedidos: 20,
  kallyJanelaMinutos: 60,
  gastoFracao: 0.8,
  discoMinimoGB: 10,
  errosEm15Min: 5,
  backupHorasMax: 26,
  restauracaoDiasMax: 8,
  lembreteHoras: 6,
};

/**
 * A pasta fora do PC está alcançável agora? A pasta-mãe precisa existir: num disco removível (SSD externo)
 * desconectado, o ponto de montagem some e a cópia é pulada, em vez de falhar ou cair no disco do próprio PC.
 */
export function foraConectada(config: Pick<Config, "pastaFora">): boolean {
  return !!config.pastaFora && existsSync(path.dirname(config.pastaFora));
}

export const CAMINHO_PADRAO = "C:\\Users\\satan\\minha-mente-servicos\\operacao.json";

export function carregarConfig(caminho = process.env.MM_OPERACAO_CONFIG || CAMINHO_PADRAO): Config {
  const bruto = JSON.parse(readFileSync(caminho, "utf8")) as Partial<Config>;
  if (!bruto.repo || !bruto.pastaBackups || !bruto.pastaEstado) throw new Error(`${caminho}: faltam repo, pastaBackups ou pastaEstado`);
  return {
    repo: bruto.repo,
    pastaBackups: bruto.pastaBackups,
    pastaFora: bruto.pastaFora ?? "",
    chave: bruto.chave ?? "",
    pastaEstado: bruto.pastaEstado,
    ntfy: { servidor: bruto.ntfy?.servidor || "https://ntfy.sh", topico: bruto.ntfy?.topico ?? "" },
    sites: bruto.sites ?? [],
    saudeToken: bruto.saudeToken ?? "",
    pgBin: bruto.pgBin ?? "",
    limites: { ...LIMITES_PADRAO, ...(bruto.limites ?? {}) },
  };
}

/** DATABASE_URL do ambiente ou da linha DATABASE_URL do .env do repositório (só lê; nunca escreve). */
export function urlDoBanco(repo: string): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = readFileSync(path.join(repo, ".env"), "utf8");
  const linha = env.split(/\r?\n/).find((l) => /^\s*DATABASE_URL\s*=/.test(l));
  if (!linha) throw new Error("DATABASE_URL não encontrado no .env");
  return linha.replace(/^\s*DATABASE_URL\s*=\s*/, "").trim().replace(/^["']|["']$/g, "");
}
