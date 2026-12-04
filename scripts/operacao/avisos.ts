import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config";
import type { Mensagem } from "./alertas";

/**
 * Saída da operação: o registro em texto (operacao.log), o estado em JSON e o envio pelo ntfy.
 *
 * O ntfy recebe um POST na raiz do servidor com JSON ({ topic, title, message, priority, tags }); o JSON leva acentos
 * sem o problema dos cabeçalhos HTTP. Quem assina o tópico no app do ntfy recebe a notificação no celular. O nome do
 * tópico funciona como senha (quem souber, lê): por isso ele é longo e aleatório, e as mensagens nunca levam dado de
 * ninguém, só o que quebrou.
 */
export function registrar(config: Config, texto: string) {
  try {
    mkdirSync(config.pastaEstado, { recursive: true });
    appendFileSync(path.join(config.pastaEstado, "operacao.log"), `${new Date().toISOString()} ${texto}\n`, "utf8");
  } catch {
    // sem registro em arquivo, a saída do processo ainda aparece no histórico da tarefa agendada
  }
  console.log(texto);
}

export function lerJson<T>(arquivo: string, padrao: T): T {
  try {
    return JSON.parse(readFileSync(arquivo, "utf8")) as T;
  } catch {
    return padrao;
  }
}

/** Grava num temporário e renomeia: uma queda no meio nunca deixa o estado pela metade. */
export function gravarJson(arquivo: string, dados: unknown) {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  writeFileSync(`${arquivo}.tmp`, JSON.stringify(dados, null, 2), "utf8");
  renameSync(`${arquivo}.tmp`, arquivo);
}

const PRIORIDADE = { alta: 5, normal: 3, baixa: 2 } as const;
const ETIQUETA = { alta: ["rotating_light"], normal: ["information_source"], baixa: ["white_check_mark"] } as const;

/** Envia; devolve as mensagens que NÃO chegaram (para tentar de novo na próxima rodada). */
export async function enviar(config: Config, mensagens: Mensagem[], fetcher: typeof fetch = fetch): Promise<Mensagem[]> {
  const falharam: Mensagem[] = [];
  for (const m of mensagens) {
    registrar(config, `aviso (${m.prioridade}): ${m.titulo} — ${m.texto}`);
    if (!config.ntfy.topico) {
      falharam.push(m);
      continue;
    }
    try {
      const r = await fetcher(config.ntfy.servidor.replace(/\/+$/, "") + "/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: config.ntfy.topico,
          title: `Minha Mente: ${m.titulo}`,
          message: m.texto,
          priority: PRIORIDADE[m.prioridade],
          tags: ETIQUETA[m.prioridade],
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`ntfy respondeu ${r.status}`);
    } catch (e) {
      registrar(config, `o aviso não saiu: ${(e as Error).message}`);
      falharam.push(m);
    }
  }
  return falharam;
}
