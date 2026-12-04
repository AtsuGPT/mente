import { useSyncExternalStore } from "react";
import { Alert } from "./alert";
import { deleteItem, getItem, setItem } from "./secure-storage";

/**
 * Permissão para mandar dados à IA de outras empresas (App Store, diretriz 5.1.2(i); LGPD, art. 7º, I e art. 33).
 *
 * A Kally responde com modelos que rodam fora daqui: o pedido vai à OpenRouter (EUA), que repassa ao provedor do
 * modelo. Antes do primeiro envio, o app explica isso e pergunta. Sem "Permitir", nada sai: nem a pergunta, nem o
 * anexo, nem o resumo de um pensamento. A resposta fica guardada neste aparelho, por conta, e pode ser retirada em Conta.
 *
 * O servidor confere o cabeçalho `x-consentimento-ia` nas rotas de IA do app e recusa (428) sem ele: um app antigo ou
 * um caminho esquecido não manda nada sem a permissão.
 *
 * Quando mudar o texto de um jeito que importe (outro provedor, outro país, outro uso), suba a VERSAO: todo mundo é
 * perguntado de novo.
 */

export const VERSAO_CONSENTIMENTO_IA = "1";
export const CABECALHO_CONSENTIMENTO_IA = "x-consentimento-ia";

export const TITULO_CONSENTIMENTO_IA = "A Kally usa IA de outras empresas";
export const TEXTO_CONSENTIMENTO_IA =
  "Para responder, o que você manda à Kally vai para a OpenRouter, nos Estados Unidos, que repassa ao provedor do " +
  "modelo (hoje OpenAI, DeepSeek e Anthropic). Isso inclui suas perguntas, textos, fotos, áudios transcritos e " +
  "anexos, e os trechos dos seus pensamentos e documentos que a Kally usa como contexto.\n\n" +
  "Sem a sua permissão, nada disso é enviado e a Kally fica desligada. Você pode mudar isso quando quiser em Conta.";

const RECUSA = "A Kally precisa da sua permissão para enviar o pedido ao provedor de IA. Você pode permitir em Conta.";

type Estado = "sim" | "nao" | "desconhecido";

let conta = "visitante";
let estado: Estado = "desconhecido";
let carregado: Promise<void> | null = null;
let pedindo: Promise<void> | null = null;
const ouvintes = new Set<() => void>();

const chave = () => `minha-mente.consentimento-ia.v${VERSAO_CONSENTIMENTO_IA}.${conta}`;

function mudar(novo: Estado) {
  estado = novo;
  for (const ouvir of ouvintes) ouvir();
}

function carregar() {
  carregado ??= getItem(chave())
    .then((valor) => mudar(valor === "sim" ? "sim" : valor === "nao" ? "nao" : "desconhecido"))
    .catch(() => mudar("desconhecido"));
  return carregado;
}

/** A conta da sessão (o auth chama quando entra ou sai alguém): cada conta responde por si. */
export function definirContaDoConsentimento(userId: string | null) {
  const nova = userId ?? "visitante";
  if (nova === conta) return;
  conta = nova;
  carregado = null;
  pedindo = null;
  mudar("desconhecido");
  void carregar();
}

export async function permitirIa() {
  await setItem(chave(), "sim");
  mudar("sim");
}

export async function recusarIa() {
  await setItem(chave(), "nao");
  mudar("nao");
}

/** Esquece a resposta (ao apagar a conta). */
export async function esquecerConsentimento() {
  await deleteItem(chave()).catch(() => undefined);
  mudar("desconhecido");
}

/** Cabeçalho que diz ao servidor que a pessoa permitiu; vazio se não permitiu. */
export function cabecalhoConsentimentoIa(): Record<string, string> {
  return estado === "sim" ? { [CABECALHO_CONSENTIMENTO_IA]: VERSAO_CONSENTIMENTO_IA } : {};
}

/**
 * Chame antes de qualquer envio à IA. Resolve se a pessoa já permitiu ou permite agora; se ela recusar, lança um erro
 * com uma frase que as telas já mostram. Quem recusou antes é perguntado de novo (ela tentou usar a Kally de novo).
 */
export async function garantirConsentimentoIa(): Promise<void> {
  await carregar();
  if (estado === "sim") return;
  pedindo ??= new Promise<void>((resolve, reject) => {
    Alert.alert(TITULO_CONSENTIMENTO_IA, TEXTO_CONSENTIMENTO_IA, [
      {
        text: "Agora não",
        style: "cancel",
        onPress: () => {
          void recusarIa();
          reject(new Error(RECUSA));
        },
      },
      {
        text: "Permitir",
        onPress: () => {
          permitirIa().then(resolve, reject);
        },
      },
    ]);
  }).finally(() => {
    pedindo = null;
  });
  return pedindo;
}

/** Para a tela Conta: o estado atual, atualizado quando muda. */
export function useConsentimentoIa(): Estado {
  return useSyncExternalStore(
    (ouvir) => {
      ouvintes.add(ouvir);
      void carregar();
      return () => ouvintes.delete(ouvir);
    },
    () => estado,
    () => estado,
  );
}
