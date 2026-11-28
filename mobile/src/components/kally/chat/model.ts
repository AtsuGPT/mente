import { Platform } from "react-native";
import { type ProgressStep } from "@/lib/progress-steps";
import type { KallyAttachment, KallyReview, KallySource } from "@/lib/types";
import { type KallyFile } from "@/components/kally-file-card";

/** Tela da Kally: tipos, constantes e configurações guardadas no aparelho (saíram de perguntar.tsx). */
export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: KallySource[];
  /** a Kally conferiu a resposta (verificador da Tarefa 4): quantos trechos corrigiu */
  verified?: { applied: number; sources: boolean };
  review?: KallyReview;
  /** texto colado para revisão (para aplicar as sugestões sem um post) */
  reviewSource?: string;
  attachmentName?: string;
  /** miniatura local da imagem anexada (só nesta sessão) */
  imageUri?: string;
  /** modo que a Kally usou nesta resposta */
  mode?: string;
  failed?: boolean;
  /** aviso do próprio app (ex.: /dev): não vai ao servidor nem ao histórico */
  local?: boolean;
  /** resposta gerada no Modo Desenvolvedor */
  dev?: boolean;
  /** modelo que respondeu e métricas do Ollama (só no Modo Desenvolvedor) */
  model?: string;
  stats?: DevStats;
  /** etapa em andamento antes do primeiro texto (ex.: "Procurando fontes para o seu post…") */
  status?: string;
  /** etapas acumuladas desta resposta (o que a Kally fez e quanto levou cada coisa) */
  steps?: ProgressStep[];
  /** quando a pergunta saiu e quando a resposta terminou (relógio do aparelho) */
  startedAt?: number;
  finishedAt?: number;
  /** o que a Kally guardou na memória a partir desta mensagem (conversa salva) */
  remembered?: string[];
  /** arquivos que a Kally gerou nesta resposta (PDF etc.), já prontos no servidor */
  files?: KallyFile[];
  /** pedido maior numa conversa temporária: a Kally oferece salvar (só salva com o sim da pessoa) */
  offerSave?: boolean;
  /** resposta à oferta: salva ou dispensada */
  saveAnswered?: "salva" | "dispensada";
  /** a conversa foi guardada nesta pasta pelo cartão da pasta (nome da pasta) */
  folderSaved?: string;
  /** mensagem da pessoa esperando a vez (enviada enquanto a Kally respondia) */
  queued?: boolean;
  /** resposta interrompida pelo botão Parar */
  stopped?: boolean;
  /** resposta ainda sendo escrita no servidor (a pessoa saiu e voltou, ou a conexão caiu): o app confere até chegar */
  waiting?: boolean;
};
export type DevStats = {
  loadSeconds?: number;
  tokensPerSecond?: number;
  outputTokens?: number;
  thinkingChars?: number;
  firstTextSeconds?: number | null;
  wallSeconds?: number;
  memory?: { totalGB: number; vramGB: number; cpuGB: number; context: number } | null;
  /** pipeline interpretador → executor (só para o administrador) */
  pipeline?: { interpreted: boolean; competence: string | null; interpreterSeconds: number; swapSeconds: number; queueSeconds: number; totalSeconds: number };
};
export type ReviewKind = "textual" | "intelectual";

export type PendingAttachment = {
  id: number;
  name: string;
  localUri?: string;
  isImage: boolean;
  status: "processing" | "ready" | "error";
  result?: KallyAttachment;
  error?: string;
  /** o arquivo, para salvar na base pessoal se a pessoa quiser */
  part?: Blob;
  saved?: "saving" | "saved" | "reused" | "error";
  saveError?: string;
};

export const ATTACH_LABEL: Record<KallyAttachment["kind"], string> = { pdf: "PDF", imagem: "imagem descrita", texto: "texto", docx: "Word", csv: "CSV", audio: "áudio transcrito" };

/**
 * Modo Desenvolvedor (só o administrador; o servidor confere): escolhe o modelo que responde tudo, inclusive comandos e
 * esforços que normalmente trocariam de modelo. Não mexe no prompt. Guardado neste aparelho.
 */
export type DevEngine = "qwen" | "20b" | "120b";
export type DevConfig = { active: boolean; engine: DevEngine };
export const DEV_ENGINES: { id: DevEngine; label: string; hint: string }[] = [
  { id: "120b", label: "GPT-OSS 120B", hint: "Kally 32, pela API" },
  { id: "20b", label: "GPT-OSS 20B", hint: "Kally 1.5, pela API" },
  { id: "qwen", label: "Qwen 8B", hint: "no PC (Ollama), o último recurso" },
];
export const DEV_ENGINE_LABEL = Object.fromEntries(DEV_ENGINES.map((e) => [e.id, e.label])) as Record<DevEngine, string>;
export const devEngineFrom = (text: string): DevEngine | null =>
  /^(120b?|32b?|kally ?32|remot\w*)$/i.test(text) ? "120b" : /^(20b?|1\.?5|kally ?1\.?5|api)$/i.test(text) ? "20b" : /^(qwen|8b?|local|pc)$/i.test(text) ? "qwen" : null;
export const DEV_KEY = "minha-mente.kally-dev.v1";
/** Como a Kally responde (para qualquer pessoa): o modelo e o esforço. Fica salvo no aparelho. */
export type AnswerConfig = { model: "auto" | "local" | "remote"; effort: "normal" | "aprofundado" | "maximo" };
export const ANSWER_KEY = "minha-mente.kally-resposta.v1";
export const ANSWER_DEFAULT: AnswerConfig = { model: "auto", effort: "normal" };
export const MODEL_LABEL: Record<AnswerConfig["model"], string> = { auto: "Automático", local: "Kally 1.5", remote: "Kally 32" };
export const EFFORT_LABEL: Record<AnswerConfig["effort"], string> = { normal: "Normal", aprofundado: "Aprofundado", maximo: "Máximo" };
/** Constante simples (a rolagem roda na UI thread, onde só valores capturados funcionam). */
export const IS_WEB = Platform.OS === "web";
export const DEV_OFF: DevConfig = { active: false, engine: "120b" };

export let counter = 0;
export const newId = () => `local-${Date.now()}-${counter++}`;
