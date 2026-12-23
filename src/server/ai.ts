import "server-only";
import { acquireRemoteSlot, codingConfig, codingServes, invalidateRemoteHealth, lightConfig, lightCoolingDown, noteCodingFailure, noteLightFailure, remoteConfig, remoteHeaders } from "@/server/ai/remote";
import { apiLimitUsd, codingLimitUsd, overBudget, recordSpend } from "@/server/ai/spend";

/**
 * Provedor de IA da Kally, configurado só no servidor (.env). O app nunca fala com o modelo diretamente: tudo passa
 * pelas rotas do backend, que conferem as permissões.
 *
 * Respostas: sempre pela API (remote.ts). Desde 28/11/2026 não há mais modelo de resposta no PC (decisão do dono do
 * projeto: "remover a Kally local por completo"). O pedido "local" (o dia a dia) vai à Kally 1.5 (KALLY_LIGHT_MODEL);
 * se ela falhar ou passar do teto do dia, à Kally 32 (KALLY_REMOTE_MODEL).
 *
 * O PC continua servindo só os embeddings da busca (embed, abaixo):
 *   AI_PROVIDER = "ollama" (padrão) | "openai" — onde estão os embeddings (/api/embed ou /v1/embeddings).
 *   AI_BASE_URL  endereço (sem barra no fim). Padrão: OLLAMA_BASE_URL ou o Ollama local.
 *   AI_API_KEY   chave, se o provedor exigir. Nunca é enviada ao app.
 *   AI_EMBED_MODEL   modelo de embeddings. Padrão: qwen3-embedding:0.6b (ver EMBED_PROFILES).
 *   AI_KEEP_ALIVE    quanto tempo o Ollama mantém o modelo de embeddings carregado (padrão 30m).
 *   AI_VISION_MODEL  modelo que lê imagens, pela API. Padrão: anthropic/claude-haiku-5.5.
 */

/** images: imagens em base64 (sem o prefixo data:), lidas pelo modelo de visão da API. */
export type AiMessage = { role: "system" | "user" | "assistant"; content: string; images?: string[] };
/** json pede resposta em JSON válido. */
export type AiOptions = {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  json?: boolean;
  /** Recebe as métricas da resposta (tokens e tempos), no fim do streaming. */
  onStats?: (stats: GenerationStats) => void;
  /**
   * "local" (padrão): a Kally 1.5 pela API, com a Kally 32 de reserva. "remote": a Kally 32. "coding": o Kally Coding.
   * "api": um modelo do catálogo do roteador LPF (catalog.ts) ou o de visão, no mesmo provedor da Kally 32.
   */
  target?: "local" | "remote" | "coding" | "api";
  /** target "api": o modelo e o jeito de pedir raciocínio dele. */
  api?: { model: string; reasoning: "effort" | "toggle"; limitUsd?: number };
  /** Cancela a resposta (a pessoa saiu ou o roteador desistiu do remoto). */
  signal?: AbortSignal;
  /** Liga (true) ou desliga (false) o raciocínio do modelo neste pedido; padrão: o do perfil. */
  think?: boolean;
  /** Streaming: silêncio máximo entre dois pedaços depois do primeiro (padrão 90 s). */
  idleMs?: number;
  /** Streaming: como a resposta terminou ("length" = cortada pelo limite de tokens; quem chama pode continuar). */
  onFinish?: (reason: FinishReason) => void;
  /** Pedido "local" no modo dev com o 20B: "only" = só a Kally 1.5, sem cair para a Kally 32. */
  light?: "only";
  /**
   * target "coding" (Kally Coding, artefatos e programação): "only" = sem cair para o modelo principal se ele falhar.
   * Sem isso, uma falha do Coding passa o pedido ao modelo principal (e o Coding fica de fora por 2 minutos).
   */
  coding?: "only";
};

export type FinishReason = "stop" | "length" | "other";

/**
 * Prazos do streaming. Antes, um teto TOTAL cortava respostas longas no meio da frase com o modelo escrevendo
 * normalmente. Agora o prazo vigia o silêncio: timeoutMs é o tempo até o primeiro pedaço, idleMs o silêncio máximo
 * depois dele, e STREAM_MAX_MS só uma rede de segurança.
 */
const STREAM_MAX_MS = 30 * 60_000;
const IDLE_MS = 90_000;
function streamWatchdog(firstMs: number, idleMs: number) {
  const controller = new AbortController();
  const fire = () => controller.abort(new DOMException("O modelo parou de responder.", "TimeoutError"));
  let timer = setTimeout(fire, firstMs);
  return {
    signal: controller.signal,
    touch: () => {
      clearTimeout(timer);
      timer = setTimeout(fire, idleMs);
    },
    stop: () => clearTimeout(timer),
  };
}
type Watchdog = ReturnType<typeof streamWatchdog>;

/** Métricas de uma resposta (tempos em segundos). */
export type GenerationStats = {
  model: string;
  loadSeconds: number;
  promptTokens: number;
  promptSeconds: number;
  outputTokens: number;
  outputSeconds: number;
  tokensPerSecond: number;
  totalSeconds: number;
  thinkingChars: number;
};

export class AiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Onde ficam os embeddings (o único uso do PC que sobrou). */
function config() {
  const provider = process.env.AI_PROVIDER === "openai" ? "openai" : "ollama";
  const fallbackUrl = provider === "ollama" ? process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434" : "";
  const baseUrl = (process.env.AI_BASE_URL || fallbackUrl).replace(/\/+$/, "");
  const apiKey = process.env.AI_API_KEY || "";
  return { provider, baseUrl, apiKey } as const;
}

/** Modelo que lê imagens anexadas (pela API, no provedor da Kally 32). */
export const visionApi = (): NonNullable<AiOptions["api"]> => ({ model: process.env.AI_VISION_MODEL || "anthropic/claude-haiku-5.5", reasoning: "effort" });

/**
 * Raciocínio pedido ao modelo. "effort": reasoning.effort, baixo nas conversas e alto quando a Kally pede raciocínio;
 * "toggle": sem "pensar", o raciocínio desligado; "qwen" (vLLM com Qwen3 híbrido): enable_thinking pelo template.
 */
type ApiProfile = Pick<ReturnType<typeof remoteConfig>, "baseUrl" | "apiKey" | "model" | "timeoutMs" | "noThink" | "reasoning" | "effortLow" | "effortHigh">;

function remoteReasoning(cfg: ApiProfile, think: boolean | undefined) {
  if (cfg.reasoning === "toggle") return think ?? !cfg.noThink ? { reasoning: { effort: cfg.effortHigh } } : { reasoning: { enabled: false } };
  if (cfg.reasoning === "effort") {
    const on = think ?? !cfg.noThink;
    return { reasoning: { effort: on ? cfg.effortHigh : cfg.effortLow } };
  }
  if (think !== undefined) return { chat_template_kwargs: { enable_thinking: think } };
  return cfg.noThink ? { chat_template_kwargs: { enable_thinking: false } } : {};
}

/**
 * profile "light": a Kally 1.5 pela API (lightConfig); "coding": o Kally Coding (codingConfig); "api": um modelo do
 * catálogo LPF ou o de visão. Os três sem vaga limitada e com teto de gasto próprio; só a Kally 32 ("main") tem vaga e
 * saúde.
 */
type RemoteProfile = "main" | "light" | "coding" | "api";
const PROFILE_LABEL: Record<RemoteProfile, string> = { main: "Kally 32:", light: "Kally 1.5:", coding: "Kally Coding:", api: "Kally (catálogo):" };

function apiProfile(api: NonNullable<AiOptions["api"]>): ApiProfile {
  const main = remoteConfig();
  return { baseUrl: main.baseUrl, apiKey: main.apiKey, model: api.model, timeoutMs: main.timeoutMs, noThink: true, reasoning: api.reasoning, effortLow: "low", effortHigh: "high" };
}

/** Tipo da imagem pelo começo do base64 (o formato que o modelo de visão precisa no data: URL). */
function imageMime(b64: string) {
  if (b64.startsWith("iVBOR")) return "image/png";
  if (b64.startsWith("R0lGOD")) return "image/gif";
  if (b64.startsWith("UklGR")) return "image/webp";
  return "image/jpeg";
}

/** Mensagem no formato da API: texto puro, ou texto e imagens (conteúdo em partes). */
function apiMessage({ role, content, images }: AiMessage, cache = false) {
  // Claude: o cache do prompt só liga com a marca (os outros provedores ligam sozinhos). Lido do cache custa 5% do preço.
  if (cache) return { role, content: [{ type: "text", text: content, cache_control: { type: "ephemeral" } }] };
  if (!images?.length) return { role, content };
  return { role, content: [{ type: "text", text: content }, ...images.map((b64) => ({ type: "image_url", image_url: { url: `data:${imageMime(b64)};base64,${b64}` } }))] };
}

async function remoteRequest(messages: AiMessage[], options: AiOptions, stream: boolean, profile: RemoteProfile = "main") {
  const main = remoteConfig();
  const cfg: ApiProfile = profile === "light" ? lightConfig() : profile === "coding" ? codingConfig() : profile === "api" && options.api ? apiProfile(options.api) : main;
  if (profile === "api" && (!main.baseUrl || !main.apiKey)) throw new AiError("O provedor da API não está configurado.", 503);
  if (profile === "api" && overBudget(cfg.model, options.api?.limitUsd ?? apiLimitUsd(cfg.model))) throw new AiError(`${cfg.model} atingiu o teto de gasto do dia.`, 503);
  if (profile === "main" && !main.enabled) throw new AiError("A Kally 32 não está configurada.", 503);
  if (profile === "main" && main.hosted && overBudget(main.model)) throw new AiError("A Kally 32 atingiu o teto de gasto do dia.", 503);
  if (profile === "coding" && !codingConfig().enabled) throw new AiError("O Kally Coding não está configurado (KALLY_CODING_*).", 503);
  if (profile === "coding" && overBudget(cfg.model, codingLimitUsd())) throw new AiError("O Kally Coding atingiu o teto de gasto do dia.", 503);
  const slot = profile === "main" ? acquireRemoteSlot() : { release: () => undefined };
  if (!slot) throw new AiError("A Kally 32 está ocupada.", 503);
  const dropHealth = () => {
    if (profile === "main") invalidateRemoteHealth();
  };
  const body = {
    model: cfg.model,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    // O começo (regras da Kally) é igual entre os turnos da conversa; o resto muda a cada mensagem.
    messages: messages.map((m, i) => apiMessage(m, stream && i === 0 && m.role === "system" && cfg.model.startsWith("anthropic/"))),
    temperature: options.temperature,
    max_tokens: options.maxTokens,
    ...(options.json ? { response_format: { type: "json_object" } } : {}),
    ...remoteReasoning(cfg, options.think),
  };
  // Streaming: prazo por silêncio (streamWatchdog); resposta inteira de uma vez: prazo total.
  const watchdog = stream ? streamWatchdog(options.timeoutMs ?? cfg.timeoutMs, options.idleMs ?? IDLE_MS) : null;
  const timeout = watchdog ? AbortSignal.any([watchdog.signal, AbortSignal.timeout(STREAM_MAX_MS)]) : AbortSignal.timeout(options.timeoutMs ?? cfg.timeoutMs);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  let response: Response;
  const send = () => fetch(`${cfg.baseUrl}/v1/chat/completions`, { method: "POST", headers: remoteHeaders(cfg.apiKey), body: JSON.stringify(body), signal });
  try {
    try {
      response = await send();
    } catch (first) {
      // Falha de conexão (soluço de rede): uma nova tentativa rápida antes de desistir.
      if (signal.aborted || (first instanceof Error && first.name === "TimeoutError")) throw first;
      await new Promise((resolve) => setTimeout(resolve, 800));
      response = await send();
    }
  } catch (cause) {
    watchdog?.stop();
    slot.release();
    dropHealth();
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    throw new AiError(timedOut ? "O modelo demorou demais para responder." : "Não consegui conectar ao modelo.", timedOut ? 504 : 503);
  }
  if (!response.ok) {
    watchdog?.stop();
    slot.release();
    dropHealth();
    console.error(PROFILE_LABEL[profile], response.status, (await response.text().catch(() => "")).slice(0, 300));
    throw new AiError("O modelo não conseguiu responder.", 502);
  }
  return { response, release: slot.release, model: cfg.model, watchdog };
}

/** A Kally 1.5 pode responder agora? (configurada, sem falha nos últimos 2 minutos e dentro do teto do dia) */
function useLight(options: AiOptions) {
  const light = lightConfig();
  if (options.light === "only") {
    if (!light.enabled) throw new AiError("A Kally 1.5 não está configurada (KALLY_LIGHT_MODEL).", 503);
    if (overBudget(light.model)) throw new AiError("A Kally 1.5 atingiu o teto de gasto do dia.", 503);
    return true;
  }
  return light.enabled && !lightCoolingDown() && !overBudget(light.model);
}

/** A Kally 1.5 está respondendo agora (para estimar o tempo das respostas em partes). */
export function lightServes() {
  return useLight({});
}

async function request(messages: AiMessage[], options: AiOptions, stream: boolean) {
  if (options.target === "api" && options.api) return remoteRequest(messages, options, stream, "api");
  if (options.target === "coding") {
    if (options.coding === "only" || codingServes()) {
      try {
        return await remoteRequest(messages, options, stream, "coding");
      } catch (cause) {
        if (options.signal?.aborted || options.coding === "only") throw cause;
        noteCodingFailure();
        console.warn("Kally Coding → Kally 32:", cause instanceof Error ? cause.message : cause);
      }
    }
    return remoteRequest(messages, options, stream);
  }
  if (options.target === "remote") return remoteRequest(messages, options, stream);
  // "local": a Kally 1.5; se ela falhar ou estiver fora, a Kally 32 (e a 1.5 fica de fora por 2 minutos).
  if (useLight(options)) {
    try {
      return await remoteRequest(messages, options, stream, "light");
    } catch (cause) {
      if (options.signal?.aborted || options.light === "only") throw cause;
      noteLightFailure();
      console.warn("Kally 1.5 → Kally 32:", cause instanceof Error ? cause.message : cause);
    }
  }
  if (remoteConfig().enabled) return remoteRequest(messages, options, stream);
  throw new AiError("A Kally não está disponível agora. Tente de novo em instantes.", 503);
}

/** Resposta completa, de uma vez. */
export async function completeChat(messages: AiMessage[], options: AiOptions = {}): Promise<string> {
  const { response, release, model } = await request(messages, options, false);
  try {
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[]; usage?: { cost?: unknown; prompt_tokens?: number; completion_tokens?: number } };
    recordSpend(model, data.usage);
    const raw = data.choices?.[0]?.message?.content;
    const text = typeof raw === "string" ? raw.replace(/<think>[\s\S]*?<\/think>/g, "") : raw;
    if (typeof text !== "string" || !text.trim()) throw new AiError("A IA retornou uma resposta vazia.", 502);
    return text.trim();
  } finally {
    release();
  }
}

/** Resposta em pedaços de texto, à medida que o modelo gera. */
export async function* streamChat(messages: AiMessage[], options: AiOptions = {}): AsyncGenerator<string> {
  yield* await openChatStream(messages, options);
}

/**
 * Conecta ao provedor já (falhas de conexão saem aqui, antes de começar a responder)
 * e devolve os pedaços de texto para ler depois.
 */
export async function openChatStream(messages: AiMessage[], options: AiOptions = {}): Promise<AsyncGenerator<string>> {
  const { response, release, model, watchdog } = await request(messages, options, true);
  return readStream(response, model, options, release, watchdog);
}

async function* readStream(response: Response, model: string, options: AiOptions, release: () => void, watchdog?: Watchdog | null): AsyncGenerator<string> {
  try {
    yield* readEvents(response, model, options.onStats, watchdog?.touch, options.onFinish);
  } finally {
    watchdog?.stop();
    release();
  }
}

async function* readEvents(response: Response, model: string, onStats?: (stats: GenerationStats) => void, touch?: () => void, onFinish?: (reason: FinishReason) => void): AsyncGenerator<string> {
  let reason: FinishReason = "other";
  const finishWith = (raw: string | null | undefined) => {
    reason = raw === "length" ? "length" : raw === "stop" || raw === "eos" ? "stop" : "other";
  };
  let thinkingChars = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new AiError("A IA não enviou resposta.", 502);
  const decoder = new TextDecoder();
  let buffer = "";
  // O tempo vem do relógio daqui e os tokens do bloco usage do fim do stream.
  const openedAt = Date.now();
  let firstAt = 0;
  let finished = false;
  // Modelos que raciocinam e mandam <think>…</think> no texto: fica de fora.
  let inThink = false;
  let pending = "";
  const stripThink = (text: string): string => {
    let out = "";
    let rest = pending + text;
    pending = "";
    while (rest) {
      if (inThink) {
        const end = rest.indexOf("</think>");
        if (end < 0) {
          thinkingChars += rest.length;
          // guarda um possível "</thin" partido entre dois pedaços
          pending = rest.slice(-7);
          return out;
        }
        thinkingChars += end;
        rest = rest.slice(end + 8);
        inThink = false;
      } else {
        const start = rest.indexOf("<think>");
        if (start < 0) {
          const cut = rest.lastIndexOf("<");
          if (cut >= 0 && rest.length - cut < 7 && "<think>".startsWith(rest.slice(cut))) {
            pending = rest.slice(cut);
            return out + rest.slice(0, cut);
          }
          return out + rest;
        }
        out += rest.slice(0, start);
        rest = rest.slice(start + 7);
        inThink = true;
      }
    }
    return out;
  };

  // A API manda "data: {...}" (SSE).
  const parse = (line: string): string | null => {
    const raw = line.startsWith("data: ") ? line.slice(6) : "";
    if (raw.trim() === "[DONE]") finished = true;
    if (!raw.trim() || raw.trim() === "[DONE]") return null;
    const event = JSON.parse(raw) as {
      error?: string;
      choices?: { delta?: { content?: string; reasoning_content?: string; reasoning?: string }; finish_reason?: string | null }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
    };
    if (event.error) throw new AiError("A resposta da IA foi interrompida.", 502);
    if (event.choices?.[0]?.finish_reason) {
      finished = true;
      finishWith(event.choices[0].finish_reason);
    }
    const delta = event.choices?.[0]?.delta;
    // O raciocínio vem à parte (reasoning_content no vLLM; reasoning nas APIs): não vai para a resposta.
    if (delta?.reasoning_content) thinkingChars += delta.reasoning_content.length;
    if (typeof delta?.reasoning === "string") thinkingChars += delta.reasoning.length;
    if (event.usage) recordSpend(model, event.usage);
    if (event.usage && onStats) {
      const end = Date.now();
      const outputSeconds = firstAt ? (end - firstAt) / 1000 : 0;
      const outputTokens = event.usage.completion_tokens ?? 0;
      onStats({
        model,
        loadSeconds: 0,
        promptTokens: event.usage.prompt_tokens ?? 0,
        // sem medida separada do prompt na API: o tempo até o 1º texto faz as vezes
        promptSeconds: firstAt ? Math.round((firstAt - openedAt) / 10) / 100 : 0,
        outputTokens,
        outputSeconds: Math.round(outputSeconds * 100) / 100,
        tokensPerSecond: outputSeconds > 0 ? Math.round((Math.max(0, outputTokens - 1) / outputSeconds) * 10) / 10 : 0,
        totalSeconds: Math.round((end - openedAt) / 10) / 100,
        thinkingChars,
      });
    }
    const content = delta?.content ? stripThink(delta.content) : "";
    if (content && !firstAt) firstAt = Date.now();
    return content || null;
  };

  while (true) {
    const { value, done } = await reader.read();
    // Chegou alguma coisa do modelo: o prazo de silêncio recomeça.
    touch?.();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const text = parse(line.trim());
      if (text) yield text;
    }
    if (done) break;
  }
  const rest = parse(buffer.trim());
  if (rest) yield rest;
  // um "<" do fim que não era o começo de <think>
  if (!inThink && pending) yield pending;
  // A conexão caiu sem o fim da resposta (sem finish_reason ou [DONE]): não é uma resposta completa.
  if (!finished) throw new AiError("A resposta foi interrompida antes do fim.", 502);
  onFinish?.(reason);
}

/**
 * Vetores de significado para a memória da Kally. Sempre pelo Ollama local ou pelo
 * provedor configurado (/api/embed ou /v1/embeddings). Quem chama trata a falha e
 * volta para a busca por palavras.
 *
 * No Ollama, o modelo de embeddings roda na CPU (num_gpu 0): na placa ele disputa a VRAM
 * e o Ollama tira o modelo de texto da memória para carregá-lo (medido: o qwen3:4b inteiro
 * na placa saía a cada busca). Na CPU uma busca leva ~0,1 s. AI_EMBED_ON_GPU=1 volta à placa.
 */
export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const { provider, baseUrl, apiKey } = config();
  const model = embedProfile().model;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const url = provider === "ollama" ? `${baseUrl}/api/embed` : `${baseUrl}/v1/embeddings`;
  const body =
    provider === "ollama"
      ? { model, input: texts, keep_alive: process.env.AI_KEEP_ALIVE || "30m", options: process.env.AI_EMBED_ON_GPU === "1" ? { num_ctx: 2_048 } : { num_ctx: 2_048, num_gpu: 0 } }
      : { model, input: texts };
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new AiError("O modelo de embeddings não respondeu.", 502);
  const data = (await response.json()) as { embeddings?: number[][]; data?: { embedding: number[] }[] };
  const vectors = provider === "ollama" ? data.embeddings : data.data?.map((d) => d.embedding);
  if (!vectors || vectors.length !== texts.length) throw new AiError("O modelo de embeddings respondeu em formato inesperado.", 502);
  return vectors;
}

/**
 * Perfil do modelo de embeddings: os prefixos que o modelo espera e a escala das notas
 * (cosseno), medida em português com os posts reais e os exemplos da Kally.
 *
 *   qwen3-embedding:0.6b (padrão): post certo em 1º em 14 de 15 perguntas; pergunta sem
 *     relação nenhuma fica em ~0,25 (máx. 0,30) e a resposta certa em ~0,62.
 *   nomic-embed-text: 8 de 15; pergunta sem relação ~0,60, quase igual à certa (~0,69).
 *
 * floor = nota de "sem relação"; min = a partir de onde o significado conta; span = faixa
 * que leva a nota de floor a 1; weight = peso do significado contra as palavras em comum.
 */
export type EmbedProfile = { model: string; query: string; document: string; floor: number; min: number; span: number; weight: number; conversationMin: number };
const EMBED_PROFILES: Record<string, Omit<EmbedProfile, "model">> = {
  "qwen3-embedding:0.6b": {
    query: "Instruct: Given a search query in Portuguese, retrieve relevant passages that answer the query\nQuery: ",
    document: "",
    floor: 0.3,
    min: 0.4,
    span: 0.3,
    weight: 0.7,
    conversationMin: 0.55,
  },
  "nomic-embed-text:latest": { query: "search_query: ", document: "search_document: ", floor: 0.62, min: 0.665, span: 0.13, weight: 0.55, conversationMin: 0.72 },
};

export function embedProfile(): EmbedProfile {
  const raw = process.env.AI_EMBED_MODEL || "qwen3-embedding:0.6b";
  const model = raw.includes(":") ? raw : `${raw}:latest`;
  // Modelo sem perfil medido: sem prefixos e com a escala do qwen3 (ajuste KALLY_SEMANTIC_MIN se precisar).
  const profile = EMBED_PROFILES[model] ?? { ...EMBED_PROFILES["qwen3-embedding:0.6b"], query: "", document: "" };
  const min = Number(process.env.KALLY_SEMANTIC_MIN) || profile.min;
  return { model, ...profile, min };
}

// Vetores das últimas perguntas, só em memória e por poucos minutos: a mesma mensagem é
// buscada na memória do ambiente, nos exemplos e nas bases de documentos. Nunca vai para disco.
const queryCache = new Map<string, { vector: number[]; at: number }>();
const QUERY_CACHE_MS = 3 * 60_000;

/** Vetores de perguntas (com o prefixo de busca do modelo). */
export async function embedQueries(texts: string[]): Promise<number[][]> {
  const { model, query } = embedProfile();
  const now = Date.now();
  for (const [k, v] of queryCache) if (now - v.at > QUERY_CACHE_MS) queryCache.delete(k);
  const keys = texts.map((t) => `${model}\n${t}`);
  const missing = texts.filter((_, i) => !queryCache.has(keys[i]));
  if (missing.length) {
    const vectors = await embed(missing.map((t) => query + t));
    missing.forEach((t, i) => queryCache.set(`${model}\n${t}`, { vector: vectors[i], at: now }));
  }
  return keys.map((k) => queryCache.get(k)!.vector);
}

/** Vetores de textos a indexar (com o prefixo de documento do modelo). */
export function embedDocuments(texts: string[]): Promise<number[][]> {
  const { document } = embedProfile();
  return embed(texts.map((t) => document + t));
}
