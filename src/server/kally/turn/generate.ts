import { AiError, completeChat, openChatStream, streamChat, type AiMessage, type AiOptions, type FinishReason } from "@/server/ai";
import { noteRemoteUse } from "@/server/ai/gpu";
import { codingConfig, estimateTokens, lightConfig, remoteConfig, remoteHealth } from "@/server/ai/remote";
import { buildCompetencePrompt } from "@/server/kally";
import { cleanAnswer, type createAnswerCleaner } from "@/server/kally/clean";
import type { CompetenceId } from "@/server/kally/competences/types";
import { EFFORTS, onTopic, partPrompt, planAnswer, wholeText, type effortFrom } from "@/server/kally/deep";
import type { essentialOf } from "@/server/kally/essential";
import { say } from "@/server/kally/narration";
import { createPacer, typeOut } from "@/server/kally/pacer";
import type { ResponsePlan } from "@/server/kally/plan";
import { postReviewEnabled, reviewPostFidelity } from "@/server/kally/post-review";
import { localSources } from "@/server/kally/post-sources";
import type { ReferenceExample } from "@/server/kally/competences";
import { remoteMaxTokens, remoteStyle, remoteThinks } from "@/server/kally/remote-style";
import type { WebResult } from "@/server/web-search";
import { BRIEF, continueFrom, MAX_CONTINUATIONS } from "./helpers";
import { tutorLimitUsd } from "@/server/kally/tutor";
import type { TurnState } from "./state";

/**
 * Geração da resposta da Kally (saiu da rota src/app/api/mobile/env/[env]/kally/route.ts, que tinha ~670 linhas de
 * stream): a Kally 1.5 ("local", pela API), o remoto (com queda para a 1.5 antes do 1º texto) e a resposta em partes (esforço
 * aprofundado ou máximo). O estado que muda (texto, modelo, métricas, queda) fica no objeto do turno; o resto entra
 * pronto em GenerateInput, montado pela rota.
 */
export type GenerateInput = {
  /** manda um evento ao app (texto, andamento, métricas) */
  send: (event: Record<string, unknown>) => void;
  /** acrescenta texto à resposta e manda ao app */
  emit: (text: string) => void;
  cleaner: ReturnType<typeof createAnswerCleaner>;
  cancel: AbortController;
  message: string;
  ownWords: string;
  mode: string;
  competence: CompetenceId | null;
  casual: boolean;
  effort: ReturnType<typeof effortFrom>;
  plan: ResponsePlan;
  essential: Pick<NonNullable<Awaited<ReturnType<typeof essentialOf>>>, "text"> | null;
  /** prompt da Kally 1.5 (fontes reduzidas) e o completo (remoto) */
  prompt: AiMessage[];
  fullPrompt: AiMessage[];
  competenceArgs: Parameters<typeof buildCompetencePrompt>[0] | null;
  withMemory: (p: AiMessage[]) => AiMessage[];
  examples: ReferenceExample[];
  web: WebResult[];
  canDraft: boolean;
  shortMaterial: boolean;
  bigPost: boolean;
  temperature: number;
  maxTokens: number;
  extra: Pick<AiOptions, "timeoutMs" | "light">;
  /** a remota responde pelo Kally Coding (código e contas) */
  codingTurn: boolean;
  /** modo sabatina (skill grill-me): sem resposta em partes */
  grill?: boolean;
  /** modo dev: não troca de modelo quando o remoto falha */
  dev: boolean;
  devLight: AiOptions["light"];
};

export async function generateAnswer(t: TurnState, g: GenerateInput): Promise<void> {
  const { send, emit, cleaner, cancel, message, ownWords, mode, competence, casual, effort, plan, essential, prompt, fullPrompt, competenceArgs, withMemory, examples, web, canDraft, shortMaterial, bigPost, temperature, maxTokens, extra, codingTurn, dev, devLight } = g;
  // Remoto: a professora (KALLY_TUTOR_MODEL), o modelo escolhido pelo LPF (KALLY_ROUTER=lpf), o Kally Coding ou a Kally 32.
  let lpfModel = t.tutor ? t.tutor : t.lpfApplied && t.lpf && t.lpf.tier !== "economica" ? t.lpf.model : null;
  const remoteTarget = (coding: boolean): Pick<AiOptions, "target" | "api"> =>
    lpfModel ? { target: "api", api: { model: lpfModel.id, reasoning: lpfModel.reasoning, ...(t.tutor ? { limitUsd: tutorLimitUsd() } : {}) } } : { target: coding ? "coding" : "remote" };
  const remoteModelId = (coding: boolean) => lpfModel?.id ?? (coding ? codingConfig().model : remoteConfig().model);
  const runLocal = async () => {
    let messages = prompt;
    for (let round = 0; round <= MAX_CONTINUATIONS; round++) {
      let reason = "other" as FinishReason;
      for await (const chunk of streamChat(messages, { temperature, maxTokens, onStats: (s) => (t.stats = s), signal: cancel.signal, onFinish: (r) => (reason = r), ...extra })) {
        if (!t.firstText) t.firstText = Date.now();
        emit(cleaner.push(chunk));
      }
      if (reason !== "length" || cancel.signal.aborted) break;
      emit(cleaner.flush());
      t.continuations += 1;
      messages = continueFrom(prompt, t.answer);
    }
  };
  // Remoto: o mesmo prompt (a mesma busca, as mesmas regras). Cai para o local, sem misturar modelos,
  // quando falha ou não manda o 1º texto a tempo ANTES de qualquer texto chegar à pessoa. Depois do 1º
  // texto, uma falha vira erro (a resposta parcial não é apresentada como completa).
  const runRemote = async (): Promise<boolean> => {
    const cfg = remoteConfig();
    const health = await remoteHealth();
    // Janela do modelo que vai responder: a do escolhido pelo LPF (catálogo) ou a informada pelo vLLM/provedor.
    const windowLen = lpfModel ? lpfModel.context : health.maxModelLen;
    // Prompt do remoto: o mesmo da Kally (material, regras, histórico) + o estilo de alta qualidade no fim.
    const brief = BRIEF.test(message);
    const isPost = competence === "post" && canDraft;
    const style = remoteStyle({ competence, brief, post: isPost, shortPost: isPost && shortMaterial && !bigPost, structured: isPost && bigPost, plan: isPost ? undefined : plan });
    // Post: um exemplo só (ele ancora a fidelidade; sem nenhum, o 32B inventou falas e detalhes no post do avô).
    // O formato vem do esqueleto do estilo.
    const base = isPost && competenceArgs && examples.length > 1 ? withMemory(buildCompetencePrompt({ ...competenceArgs, web, examples: examples.slice(0, 1) })) : fullPrompt;
    const last = base[base.length - 1];
    const remotePrompt = !style ? base : last?.role === "system" ? [...base.slice(0, -1), { ...last, content: `${last.content}\n\n${style}` }] : [...base, { role: "system" as const, content: style }];
    const promptTokens = estimateTokens(remotePrompt.map((m) => m.content).join("\n"));
    // Raciocínio escondido nas tarefas difíceis: mais tokens (o pensar conta no teto) e mais prazo para o 1º texto.
    const thinks = plan.think;
    // Camada externa: os modelos de fronteira raciocinam muito antes de escrever (teste de 27/11: o Sonnet 5.5 gastou os
    // 5.000 tokens pensando e não escreveu nada). A folga só pesa se for usada.
    const wanted = (isPost ? Math.max(maxTokens, remoteMaxTokens(competence, brief, isPost)) : Math.max(maxTokens, plan.maxTokens)) + (thinks ? 3_000 : 0) + (lpfModel?.tier === "externa" ? 8_000 : 0);
    const remoteMax = windowLen ? Math.min(wanted, windowLen - promptTokens - 64) : wanted;
    if (remoteMax < 512) {
      t.remoteFallback = `contexto do remoto (${windowLen}) pequeno para ~${promptTokens} tokens de prompt`;
      return false;
    }
    const firstToken = new AbortController();
    const timer = setTimeout(() => firstToken.abort(), thinks ? Math.max(cfg.firstTokenMs, 120_000) : cfg.firstTokenMs);
    let gotText = false;
    // O texto do vLLM chega em rajadas: o pacer solta em ritmo constante (pacer.ts).
    const pacer = createPacer(emit, cancel.signal);
    // Post: o rascunho é escrito inteiro, passa pela revisão de fidelidade (post-review.ts) e só então aparece.
    // Enquanto isso, a pessoa vê o andamento (palavras escritas, revisão).
    const collect = isPost && postReviewEnabled();
    let draft = "";
    let lastStatus = 0;
    let rascunhoLine = "";
    if (thinks) send({ status: say("raciocinio"), step: "raciocinio" });
    try {
      // Post a 0,2 (a 0,4 saíam palavras truncadas como "escre-las" e mais detalhes inventados); o resto a 0,4 ou mais.
      let messages = remotePrompt;
      let written = "";
      for (let round = 0; round <= MAX_CONTINUATIONS; round++) {
        let reason = "other" as FinishReason;
        // Continuação: cabe no contexto do vLLM junto com o fim do que já foi escrito (~2.000 tokens).
        const roundMax = round === 0 ? remoteMax : windowLen ? Math.max(512, Math.min(remoteMax, windowLen - promptTokens - 2_100)) : remoteMax;
        const chunks = await openChatStream(messages, { temperature: isPost ? 0.2 : Math.max(temperature, 0.4), maxTokens: roundMax, ...remoteTarget(codingTurn), think: round === 0 ? thinks : false, signal: round === 0 ? AbortSignal.any([cancel.signal, firstToken.signal]) : cancel.signal, onStats: (s) => (t.stats = s), onFinish: (r) => (reason = r) });
        t.modelName = remoteModelId(codingTurn);
        for await (const chunk of chunks) {
          if (!gotText) {
            gotText = true;
            clearTimeout(timer);
          }
          const part = cleaner.push(chunk);
          if (!collect) {
            if (!t.firstText) t.firstText = Date.now();
            written += part;
            pacer.push(part);
            continue;
          }
          draft += part;
          if (Date.now() - lastStatus > 1_500) {
            lastStatus = Date.now();
            rascunhoLine ||= say("rascunho", { palavras: -1 });
            send({ status: rascunhoLine.replace("-1", String(draft.split(/\s+/).filter(Boolean).length)), step: "rascunho" });
          }
        }
        if (reason !== "length" || cancel.signal.aborted) break;
        const rest = cleaner.flush();
        if (collect) draft += rest;
        else {
          written += rest;
          pacer.push(rest);
        }
        t.continuations += 1;
        messages = continueFrom(remotePrompt, collect ? draft : written);
      }
      if (collect) {
        draft += cleaner.flush();
        // Post sem o formato <rascunho> (1 em 5 na bateria de 15/11, com um desenho pedido): sem ele não há cartão
        // de publicar. Uma nova tentativa, com o formato pedido por último; se ainda faltar, fica o que veio.
        if (!/<rascunho>/i.test(draft) && !cancel.signal.aborted) {
          const again = await completeChat(
            [...remotePrompt, { role: "assistant", content: draft }, { role: "system", content: "A resposta acima saiu sem o formato de rascunho. Reescreva-a agora no formato pedido: a frase que começa com \"Entendi:\", depois <rascunho> com # título, o texto do post e </rascunho>, e as linhas de fora. Mesmo conteúdo, sem acrescentar fatos; figura pedida vai num bloco ```desenho lado=direita com o parágrafo que ela ilustra." }],
            { ...remoteTarget(codingTurn), temperature: 0.2, maxTokens: remoteMax, timeoutMs: 60_000, think: false, signal: cancel.signal },
          ).catch(() => "");
          if (/<rascunho>/i.test(again)) draft = cleanAnswer(again);
        }
        send({ status: say("revisao"), step: "revisao" });
        const checked = await reviewPostFidelity({ ownWords, sources: web, draft });
        t.postReview = { applied: checked.applied, proposed: checked.proposed, ms: checked.ms, ok: checked.ok };
        t.firstText = Date.now();
        await typeOut(checked.text, emit, cancel.signal);
      } else {
        await pacer.finish();
      }
      noteRemoteUse();
      return true;
    } catch (cause) {
      pacer.flushNow();
      // Nada chegou à pessoa ainda (inclusive no post, que só aparece no fim): dá para cair para o local.
      if (cancel.signal.aborted || t.answer) throw cause;
      t.remoteFallback = firstToken.signal.aborted ? `remoto sem 1º texto em ${cfg.firstTokenMs} ms` : `remoto falhou: ${cause instanceof Error ? cause.message : String(cause)}`;
      console.warn("Kally: remoto → local:", t.remoteFallback);
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
  // Resposta em partes (esforço aprofundado ou máximo, deep.ts): planeja e escreve parte por parte, cada uma
  // com o plano e o que já foi escrito. Fora do post (que tem revisão própria), da ideia e do papo casual.
  const deep = effort !== "normal" && !casual && !g.grill && competence !== "post" && mode !== "ideia" ? EFFORTS[effort] : null;
  const runDeep = async (remote: boolean): Promise<boolean> => {
    if (!deep || effort === "normal") return false;
    const style = remote ? remoteStyle({ competence, brief: false, post: false }) : "";
    // Sem os exemplos de referência: no teste de 11/11 o 8B escreveu uma parte inteira sobre o tema do exemplo
    // ("elasticidade-preço") numa pergunta sobre inflação.
    const own = competenceArgs ? withMemory(buildCompetencePrompt({ ...competenceArgs, examples: [], web: remote ? web : localSources(web) })) : remote ? fullPrompt : prompt;
    const lastMsg = own[own.length - 1];
    const base = !style ? own : lastMsg?.role === "system" ? [...own.slice(0, -1), { ...lastMsg, content: `${lastMsg.content}\n\n${style}` }] : [...own, { role: "system" as const, content: style }];
    // Teto de tempo (Aprofundado: 5 minutos, com qualquer modelo): conta do plano à última parte.
    const deadline = deep.budgetMs ? Date.now() + deep.budgetMs : null;
    const left = () => (deadline ? deadline - Date.now() : Number.POSITIVE_INFINITY);
    send({ status: say("planejar", { partes: deep.parts }), step: "planejar" });
    const plan = await planAnswer(base, effort, { remote, signal: cancel.signal, light: devLight });
    if (!plan || cancel.signal.aborted) {
      send({ status: say("planoFalhou"), step: "plano-falhou" });
      return false;
    }
    t.deepReport = { effort, parts: plan.partes.length, target: remote ? "remote" : "local", retried: 0, dropped: 0, skipped: 0, trimmed: 0, ms: 0 };
    const deepStarted = Date.now();
    send({ status: `Planejei ${plan.partes.length} partes: ${plan.partes.map((p) => `«${p.titulo}»`).join(" · ")}.`, step: "plano" });
    // Velocidade medida da geração (tokens/s), para caber a parte no tempo que resta; antes da 1ª parte, uma estimativa.
    // A Kally 1.5 e a 32 escrevem na mesma faixa de velocidade pela API.
    let rate = 35;
    const partMs: number[] = [];
    /**
     * Escreve uma parte inteira (sem mostrar): ela só aparece depois de conferida (onTopic). Com teto de tempo, a
     * parte para quando o tempo acaba e é cortada no último ponto inteiro (wholeText): nunca no meio da frase.
     */
    const writePart = async (messages: AiMessage[], maxTokens: number) => {
      let text = "";
      let current = messages;
      let unfinished = false;
      const timeUp = new AbortController();
      const timer = deadline ? setTimeout(() => timeUp.abort(), Math.max(0, left())) : null;
      const signal = AbortSignal.any([cancel.signal, timeUp.signal]);
      try {
        for (let round = 0; round <= MAX_CONTINUATIONS; round++) {
          let reason = "other" as FinishReason;
          if (remote) {
            const thinkPart = round === 0 && (deep.think || remoteThinks({ competence, mode, message, brief: false }));
            const chunks = await openChatStream(current, { temperature: 0.4, maxTokens: maxTokens + (thinkPart ? 2_500 : 0), ...remoteTarget(false), think: thinkPart, signal, onStats: (st) => (t.stats = st), onFinish: (r) => (reason = r) });
            t.modelName = remoteModelId(false);
            for await (const chunk of chunks) text += cleaner.push(chunk);
          } else {
            for await (const chunk of streamChat(current, { temperature, maxTokens, onStats: (st) => (t.stats = st), signal, onFinish: (r) => (reason = r), ...extra })) text += cleaner.push(chunk);
          }
          text += cleaner.flush();
          if (reason !== "length" || signal.aborted) break;
          // Sem tempo para continuar: fica o que cabe, cortado num ponto inteiro.
          if (left() < 20_000) {
            unfinished = true;
            break;
          }
          t.continuations += 1;
          current = continueFrom(messages, text);
        }
      } catch (cause) {
        // Só o fim do tempo é tratado aqui (fica o que já foi escrito); o Parar e as falhas seguem para fora.
        if (cancel.signal.aborted || !timeUp.signal.aborted) throw cause;
        text += cleaner.flush();
        unfinished = true;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (t.stats?.tokensPerSecond) rate = t.stats.tokensPerSecond;
      if (unfinished && t.deepReport) t.deepReport.trimmed += 1;
      return (unfinished ? wholeText(text) : text).trim();
    };
    try {
      for (const [i, part] of plan.partes.entries()) {
        if (cancel.signal.aborted) break;
        const partStarted = Date.now();
        const average = partMs.length ? partMs.reduce((a, b) => a + b, 0) / partMs.length : null;
        // Sem tempo nem para uma parte curta: as que faltam ficam de fora (a anterior já fechou, se deu para prever).
        if (i > 0 && left() < 25_000) {
          t.deepReport.skipped = plan.partes.length - i;
          break;
        }
        // Depois desta não haveria tempo para outra: esta fecha a resposta. Antes da 1ª parte, a estimativa vem da
        // velocidade (uma parte costuma usar ~70% do limite): no 8B, a 1ª parte sozinha pode levar quase os 5 minutos.
        const estimate = average ?? ((deep.tokens * 0.7) / rate) * 1000;
        const final = deadline !== null && i < plan.partes.length - 1 && left() < estimate * 2;
        const label = `parte ${i + 1} de ${plan.partes.length}: ${part.titulo}`;
        send({ status: say(final ? "fechando" : i === 0 ? "primeiraParte" : "parte", { label }), step: `parte-${i}` });
        // Tokens que cabem no tempo que resta (com folga), sem passar do limite normal da parte.
        const budget = () => (deadline ? Math.max(300, Math.min(deep.tokens, Math.floor(((left() - 10_000) / 1000) * rate * 0.85))) : deep.tokens);
        // Nunca sair do assunto: a parte é conferida antes de aparecer; fora do assunto, é refeita uma vez (se
        // houver tempo) e, se continuar fora, não entra na resposta.
        // Conferida contra o pedido e contra o essencial dele (essential.ts): o pedido inteiro, com saudação e forma de
        // pedir, puxava a nota para baixo e descartava partes do assunto certo (log de 12/11: as 4 partes de uma
        // pergunta sobre o site saíram, com notas de 0,28 a 0,37, e a resposta ficou vazia).
        const topic = async (t: string) => {
          const own = await onTopic(message, t);
          return own.ok || !essential ? own : onTopic(essential.text, t);
        };
        let text = await writePart(partPrompt(base, plan, i, t.answer, message, false, final), budget());
        let check = await topic(text);
        if (!check.ok && !cancel.signal.aborted && left() > (average ?? 60_000)) {
          t.deepReport.retried += 1;
          send({ status: say("parteRefeita", { label }), step: `parte-${i}-refeita` });
          text = await writePart(partPrompt(base, plan, i, t.answer, message, true, final), budget());
          check = await topic(text);
        }
        partMs.push(Date.now() - partStarted);
        if (!check.ok || !text) {
          t.deepReport.dropped += 1;
          console.warn("Kally em partes: parte fora do assunto descartada:", part.titulo, check);
        } else {
          if (!t.firstText) t.firstText = Date.now();
          await typeOut(`${t.answer ? "\n\n" : ""}${text}`, emit, cancel.signal);
        }
        if (final) {
          t.deepReport.skipped = plan.partes.length - i - 1;
          break;
        }
      }
      t.deepReport.ms = Date.now() - deepStarted;
      // Nenhuma parte passou: em vez de terminar sem resposta, cai para a resposta normal (uma só).
      if (!t.answer.trim() && !cancel.signal.aborted) {
        send({ status: "" });
        return false;
      }
      send({ status: "" });
      if (remote) noteRemoteUse();
      return true;
    } catch (cause) {
      // Já há texto na tela: a falha vira erro (a resposta parcial não passa por completa). Sem texto, cai para o normal.
      if (cancel.signal.aborted || t.answer) throw cause;
      t.remoteFallback = `em partes falhou: ${cause instanceof Error ? cause.message : String(cause)}`;
      return false;
    }
  };
  try {
    if (t.route.target === "remote") {
      let done = (deep && (await runDeep(true))) || (await runRemote());
      // A professora não respondeu (e nada chegou à pessoa): o modelo de estudo de antes, não direto a Kally 1.5.
      if (!done && t.tutor) {
        t.tutor = null;
        lpfModel = null;
        done = await runRemote();
      }
      if (!done) {
        // Modo dev com o 120B: sem trocar de modelo; o erro diz por que ele não respondeu.
        if (dev) throw new AiError(`A Kally 32 (GPT-OSS 120B) não conseguiu responder: ${t.remoteFallback ?? "falha sem detalhe"}.`, 502);
        t.route = { target: "local", reason: `${t.route.reason}; ${t.remoteFallback}` };
        t.modelName = lightConfig().model || remoteConfig().model;
        // A remota falhou: a Kally 1.5 responde direto, numa parte só.
        await runLocal();
      }
    } else if (!(deep && (await runDeep(false)))) {
      await runLocal();
    }
  } finally {
    emit(cleaner.flush());
  }
}
