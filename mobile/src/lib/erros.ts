import { Platform } from "react-native";
import Constants from "expo-constants";
import { API_URL } from "./config";

/**
 * Registro de erros do app: manda ao servidor (/api/mobile/erros → logs/erros.jsonl) os erros que derrubam uma tela ou
 * escapam sem tratamento. Vai só o erro, a TELA (os segmentos da rota, como "(app)/post/[slug]", nunca o valor do slug),
 * a plataforma e a versão. Nada do que a pessoa digitou, nem quem ela é. Na App Store isso entra no rótulo de privacidade
 * como "Diagnóstico: dados de falha", não ligado à identidade.
 *
 * Mandar nunca pode virar outro erro: falhas de rede são engolidas, o mesmo erro não sai duas vezes em 1 minuto e cada
 * abertura do app manda no máximo 10.
 */
let telaAtual = "inicio";
let enviados = 0;
const recentes = new Map<string, number>();

/** Chamado pelo layout raiz a cada troca de tela. */
export function definirTela(segmentos: string[]) {
  telaAtual = segmentos.join("/") || "inicio";
}

export function reportarErro(erro: unknown, fatal = false) {
  try {
    const e = erro instanceof Error ? erro : new Error(typeof erro === "string" ? erro : "erro sem mensagem");
    const chave = `${e.message}|${telaAtual}`;
    const agora = Date.now();
    if (enviados >= 10 || agora - (recentes.get(chave) ?? 0) < 60_000) return;
    recentes.set(chave, agora);
    enviados += 1;
    void fetch(`${API_URL}/api/mobile/erros`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mensagem: e.message.slice(0, 1_000),
        pilha: e.stack?.slice(0, 4_000) ?? null,
        tela: telaAtual.slice(0, 200),
        plataforma: Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web",
        fatal,
        versao: Constants.expoConfig?.version ?? null,
      }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // o registro de erros nunca derruba o app
  }
}

type ErrorUtilsGlobal = {
  getGlobalHandler(): (erro: unknown, fatal?: boolean) => void;
  setGlobalHandler(handler: (erro: unknown, fatal?: boolean) => void): void;
};

let instalado = false;

/**
 * Captura o que escapa sem tratamento. No celular, o ErrorUtils do React Native (mantendo o tratador anterior, que mostra
 * a tela vermelha no desenvolvimento). Na web, os eventos "error" e "unhandledrejection" da janela.
 */
export function instalarCapturaDeErros() {
  if (instalado) return;
  instalado = true;
  if (Platform.OS === "web") {
    if (typeof window === "undefined") return;
    window.addEventListener("error", (ev) => reportarErro(ev.error ?? ev.message));
    window.addEventListener("unhandledrejection", (ev) => reportarErro(ev.reason));
    return;
  }
  const utils = (globalThis as unknown as { ErrorUtils?: ErrorUtilsGlobal }).ErrorUtils;
  if (!utils) return;
  const anterior = utils.getGlobalHandler();
  utils.setGlobalHandler((erro, fatal) => {
    reportarErro(erro, !!fatal);
    anterior(erro, fatal);
  });
}
