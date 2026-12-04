import { closeSync, openSync, readSync, statfsSync, statSync } from "node:fs";
import path from "node:path";
import { avaliar, desfazerNaoEnviadas, type Estado, type Resultado } from "./alertas";
import { enviar, gravarJson, lerJson, registrar } from "./avisos";
import { lerEstadoBackup } from "./backup";
import type { Config } from "./config";
import { lerEstadoRestauracao } from "./restauracao";

/**
 * Monitor de saúde, rodado a cada 5 minutos por uma tarefa agendada. Fica FORA do site de propósito: se o Next cair,
 * um vigia que mora dentro dele cai junto e ninguém fica sabendo. Cada rodada confere tudo, compara com a rodada
 * anterior (monitor-estado.json) e só avisa o que mudou (alertas.ts).
 *
 *   site        a rota /api/saude responde 200 e o banco responde (local = o processo; público = o túnel)
 *   kally       taxa de erro nos últimos pedidos (logs/kally-perf.jsonl), sem contar os cancelados por quem perguntou
 *   erros       muitos erros no registro próprio (logs/erros.jsonl, servidor e app) nos últimos 15 minutos
 *   gasto       algum modelo passou de 80% do teto do dia (vem da rota de saúde, com o token)
 *   disco       espaço livre no disco do site e no dos backups
 *   backup      o último backup deu certo e tem menos de 26 h
 *   restauração o último teste de restauração deu certo e tem menos de 8 dias
 */
type Saude = { ok?: boolean; banco?: { ok: boolean; ms: number }; gasto?: { dia: string; modelos: { modelo: string; usd: number; limite: number }[] } };

const horas = (ms: number) => (ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);

export async function verificarSites(config: Config, fetcher: typeof fetch = fetch) {
  const resultados: Resultado[] = [];
  let detalhe: Saude | null = null;
  for (const site of config.sites) {
    const chave = `site:${site.nome}`;
    const titulo = site.nome === "local" ? "o site não responde" : `o site não abre pelo endereço ${site.nome}`;
    try {
      const r = await fetcher(site.url, {
        headers: config.saudeToken ? { "x-saude-token": config.saudeToken } : {},
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
      const corpo = (await r.json().catch(() => ({}))) as Saude;
      if (r.status === 200 && corpo.ok) {
        resultados.push({ chave, ok: true, titulo, detalhe: `${site.url} respondeu (banco em ${corpo.banco?.ms ?? "?"} ms)` });
        if (corpo.gasto && !detalhe) detalhe = corpo;
      } else {
        const banco = corpo.banco && !corpo.banco.ok ? "; o banco não respondeu" : "";
        resultados.push({ chave, ok: false, titulo, detalhe: `${site.url} respondeu ${r.status}${banco}`, falhasParaAvisar: config.limites.siteFalhasSeguidas });
      }
    } catch (e) {
      resultados.push({ chave, ok: false, titulo, detalhe: `${site.url}: ${(e as Error).message}`, falhasParaAvisar: config.limites.siteFalhasSeguidas });
    }
  }
  return { resultados, saude: detalhe };
}

export function verificarGasto(config: Config, saude: Saude | null): Resultado[] {
  if (!saude?.gasto) return [];
  return saude.gasto.modelos
    .filter((m) => m.limite > 0)
    .map((m) => {
      const fracao = m.usd / m.limite;
      return {
        chave: `gasto:${m.modelo}`,
        ok: fracao < config.limites.gastoFracao,
        titulo: `gasto da Kally perto do teto (${m.modelo})`,
        detalhe: `US$ ${m.usd.toFixed(2)} de US$ ${m.limite.toFixed(2)} hoje (${Math.round(fracao * 100)}%); no teto, o modelo sai até amanhã`,
        avisarVolta: false,
      };
    });
}

type Pedido = { at?: string; error?: string | null };
type ErroDoRegistro = { at?: string; origem?: string; assinatura?: string; mensagem?: string; onde?: string };

/** Lê só o fim de um registro JSONL (os últimos ~256 KB): os arquivos crescem sem parar e o monitor roda a cada 5 minutos. */
export function ultimasLinhas<T>(arquivo: string, bytes = 256 * 1024): T[] {
  try {
    const tamanho = statSync(arquivo).size;
    const inicio = Math.max(0, tamanho - bytes);
    const buffer = Buffer.alloc(tamanho - inicio);
    const fd = openSync(arquivo, "r");
    try {
      readSync(fd, buffer, 0, buffer.length, inicio);
    } finally {
      closeSync(fd);
    }
    const linhas = buffer.toString("utf8").split("\n");
    if (inicio > 0) linhas.shift(); // a primeira linha pode ter sido cortada no meio
    return linhas.flatMap((l) => {
      try {
        return l.trim() ? [JSON.parse(l) as T] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function verificarKally(config: Config, pedidos: Pedido[], agora: Date): Resultado {
  const { kallyJanelaMinutos, kallyJanelaPedidos, kallyMinPedidos, kallyTaxaErro } = config.limites;
  const recentes = pedidos
    .filter((p) => p.at && agora.getTime() - Date.parse(p.at) <= kallyJanelaMinutos * 60_000)
    .filter((p) => !/cancelad/i.test(p.error ?? ""))
    .slice(-kallyJanelaPedidos);
  const erros = recentes.filter((p) => p.error);
  const taxa = recentes.length ? erros.length / recentes.length : 0;
  const ok = recentes.length < kallyMinPedidos || taxa <= kallyTaxaErro;
  const exemplos = [...new Set(erros.map((p) => String(p.error).slice(0, 80)))].slice(0, 2).join("; ");
  return {
    chave: "kally",
    ok,
    titulo: "a Kally está errando muito",
    detalhe: `${erros.length} de ${recentes.length} pedidos com erro na última hora${exemplos ? ` (${exemplos})` : ""}`,
  };
}

export function verificarErros(config: Config, registros: ErroDoRegistro[], agora: Date): Resultado {
  const recentes = registros.filter((r) => r.at && agora.getTime() - Date.parse(r.at) <= 15 * 60_000);
  const porAssinatura = new Map<string, { n: number; exemplo: string }>();
  for (const r of recentes) {
    const grupo = porAssinatura.get(r.assinatura ?? "?") ?? { n: 0, exemplo: `${r.origem}: ${(r.mensagem ?? "").slice(0, 70)} (${r.onde})` };
    grupo.n += 1;
    porAssinatura.set(r.assinatura ?? "?", grupo);
  }
  const principais = [...porAssinatura.values()].sort((a, b) => b.n - a.n).slice(0, 2).map((g) => `${g.n}× ${g.exemplo}`);
  return {
    chave: "erros",
    ok: recentes.length < config.limites.errosEm15Min,
    titulo: "muitos erros no site ou no app",
    detalhe: `${recentes.length} erros em 15 min${principais.length ? `: ${principais.join("; ")}` : ""}`,
  };
}

export function verificarDisco(config: Config, livrePorPasta: (pasta: string) => number = livre): Resultado[] {
  const unidades = new Map<string, string>();
  for (const pasta of [config.repo, config.pastaBackups]) unidades.set(path.parse(path.resolve(pasta)).root.toUpperCase(), pasta);
  return [...unidades.entries()].map(([raiz, pasta]) => {
    const gb = livrePorPasta(pasta) / 1024 ** 3;
    return {
      chave: `disco:${raiz}`,
      ok: gb >= config.limites.discoMinimoGB,
      titulo: `disco ${raiz} quase cheio`,
      detalhe: `${gb.toFixed(1)} GB livres (mínimo ${config.limites.discoMinimoGB} GB); com o disco cheio o banco para de gravar`,
    };
  });
}

function livre(pasta: string) {
  const s = statfsSync(pasta);
  return s.bavail * s.bsize;
}

export function verificarBackups(config: Config, agora: Date): Resultado[] {
  const t = agora.getTime();
  const b = lerEstadoBackup(config);
  const r = lerEstadoRestauracao(config);
  const backup: Resultado = { chave: "backup", ok: true, titulo: "o backup do banco falhou", detalhe: b?.detalhe ?? "" };
  if (!b) Object.assign(backup, { ok: false, detalhe: "nenhum backup registrado ainda (a tarefa agendada está rodando?)" });
  else if (!b.ok) Object.assign(backup, { ok: false, detalhe: b.detalhe });
  else if (!b.ultimoOk || t - Date.parse(b.ultimoOk) > config.limites.backupHorasMax * 3_600_000)
    Object.assign(backup, { ok: false, titulo: "o backup do banco está atrasado", detalhe: `o último deu certo há ${b.ultimoOk ? horas(t - Date.parse(b.ultimoOk)) : "?"}` });

  const teste: Resultado = { chave: "restauracao", ok: true, titulo: "o teste de restauração do backup falhou", detalhe: r?.detalhe ?? "" };
  if (!r) Object.assign(teste, { ok: false, detalhe: "nenhum teste de restauração registrado ainda" });
  else if (!r.ok) Object.assign(teste, { ok: false, detalhe: r.detalhe });
  else if (t - Date.parse(r.quando) > config.limites.restauracaoDiasMax * 86_400_000)
    Object.assign(teste, { ok: false, titulo: "o teste de restauração está atrasado", detalhe: `o último rodou há ${horas(t - Date.parse(r.quando))}` });
  return [backup, teste];
}

export const arquivoEstadoMonitor = (config: Config) => path.join(config.pastaEstado, "monitor-estado.json");

export async function rodarMonitor(config: Config, agora = new Date(), fetcher: typeof fetch = fetch) {
  const { resultados: sites, saude } = await verificarSites(config, fetcher);
  const resultados = [
    ...sites,
    ...verificarGasto(config, saude),
    verificarKally(config, ultimasLinhas<Pedido>(path.join(config.repo, "logs", "kally-perf.jsonl")), agora),
    verificarErros(config, ultimasLinhas<ErroDoRegistro>(path.join(config.repo, "logs", "erros.jsonl")), agora),
    ...verificarDisco(config),
    ...verificarBackups(config, agora),
  ];
  const anterior = lerJson<Estado>(arquivoEstadoMonitor(config), {});
  const { estado, mensagens } = avaliar(anterior, resultados, agora, config.limites.lembreteHoras);
  const falharam = await enviar(config, mensagens, fetcher);
  gravarJson(arquivoEstadoMonitor(config), desfazerNaoEnviadas(estado, anterior, falharam));
  const problemas = resultados.filter((r) => !r.ok);
  registrar(config, `monitor: ${resultados.length - problemas.length}/${resultados.length} ok${problemas.length ? ` — com problema: ${problemas.map((p) => p.chave).join(", ")}` : ""}`);
  return { resultados, mensagens, falharam };
}
