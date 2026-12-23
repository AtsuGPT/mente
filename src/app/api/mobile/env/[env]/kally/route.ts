import { registrarFalha } from "@/server/erros";
import { AiError, lightServes, type AiMessage } from "@/server/ai";
import { ensureGpuWatcher, gpuConfig, startGpu } from "@/server/ai/gpu";
import { logPerf, memorySampler } from "@/server/ai/perf";
import { codingConfig, codingServes, estimateTokens, lightConfig, remoteConfig, remoteHealth } from "@/server/ai/remote";
import { HARD, modelChoiceFrom, routeModel } from "@/server/kally/router";
import { newTurn } from "@/server/kally/turn/state";
import { generateAnswer } from "@/server/kally/turn/generate";
import { lpfEnabled, recordOutcome, routeLpf } from "@/server/kally/lpf";
import { applyFixes, verifyAnswer, verifyMode, worthVerifying, type VerifyReport } from "@/server/kally/verify";
import { asksForCode, asksForMath, remoteThinks } from "@/server/kally/remote-style";
import { autoWebEnabled, citedSources, filterRelevant, findAnswerSources, findPostSources, intimateStory, localSources, postSearchTerms, postSourcesEnabled } from "@/server/kally/post-sources";
import { learnCorrection, memoryBlock, recallMemories, rememberFrom } from "@/server/kally/memory";
import { getProfile, profileBlock } from "@/server/kally/profile";
import { baseRules } from "@/server/kally/help";
import { pickSkill, skillBlock, skillInstructions } from "@/server/kally/skills";
import { essentialOf } from "@/server/kally/essential";
import { effortFrom } from "@/server/kally/deep";
import { markDone, markRunning } from "@/server/kally/running";
import { personalOpener, say } from "@/server/kally/narration";
import { latexToText } from "@/server/kally/math-text";
import { createAnswerCleaner } from "@/server/kally/clean";
import { asksEnvironment, GENERAL_MIN, needsFreshFacts } from "@/server/kally/need";
import { COMPETENCES, selectExamples, type ReferenceExample } from "@/server/kally/competences";
import { searchDocuments } from "@/server/kally/documents";
import { asksOpinionOnly, competenceFor, competenceMode, interpret, interpretationGuide, pipelineFor, refersToOwnPosts, wantsDraft, type Interpretation } from "@/server/kally/pipeline";
import { competenceOfKind, fastRoute, needsInterpreter, referentGuide, settle } from "@/server/kally/understand";
import { planResponse } from "@/server/kally/plan";
import { findCategory, listCategories } from "@/server/categories";
import {
  addMessage,
  buildCompetencePrompt,
  buildPrompt,
  createConversation,
  dropLastAnswer,
  detectIntent,
  findRelevantPosts,
  getConversation,
  listConversations,
  MAX_MESSAGE_LENGTH,
  needsOutsideHelp,
  reviewText,
  toSources,
  citationMap,
  citationsEnabled,
  type KallyMode,
} from "@/server/kally";
import { searchWeb, type WebResult } from "@/server/web-search";
import { maybeArtifactTurn } from "@/server/artifacts/turn";
import { asksVerdict, examGuide, examKey, findExamQuestion } from "@/server/kally/exam-solve";
import { normalizeBlocks, recentInteractive } from "@/server/kally/blocks";
import { asksProgress, conversationTopic, learningContext, quizResultFrom, recordDoubt, recordExplanation, recordQuiz, resolveTopic, sharesStem, topicFromMessage, topicKey, verifyQuiz, type FolderQuestion } from "@/server/kally/learning";
import { copiedShare, diagnoseWork, SHOWS_WORK, type WorkDiagnosis } from "@/server/kally/assess";
import { activeMisconception, createProbe, expireOpen, gateFacts, handleProbeReply, noteWork, openProbe, recordGrillQuestion, type ReplyOutcome } from "@/server/kally/proof";
import { ASKS_TEST, CLAIMS, classifyReply, lastQuestion, OFFER, shouldProbe, type GateDecision } from "@/server/kally/gate";
import { saveTrace, type TraceInput } from "@/server/kally/trace";
import { choosePedagogy, stripUnearnedPraise, type Pedagogy } from "@/server/kally/pedagogy";

/** Pedido de assunto novo no começo da mensagem ("agora me explica mitose", "quero aprender juros"). */
const NEW_SUBJECT = /^\s*(e )?(agora )?(me )?(explica|ensina|quero (aprender|entender|estudar)|vamos (para|pra)|muda(ndo)? de assunto)\b/i;
import { relatedPracticed, weakPrerequisite } from "@/server/kally/concepts";
import { db } from "@/lib/db";
import { chargeTo } from "@/server/ai/person-spend";
import { pickTutor } from "@/server/kally/tutor";
import { asksSaveTopic, folderPromptFor } from "@/server/kally/folder-prompt";
import { DEV_ENGINE_LABEL, parseDevSettings } from "@/server/kally-dev";
import { findUserById } from "@/server/users";
import { envAccess, error, json, readJson, type EnvContext } from "../../../_lib/http";
import { exigirConsentimentoIa } from "../../../_lib/consentimento";
import { allowed, BRIEF, namesAuthor, postTopic, remoteWaitMs, resumedNote, siteNames, textField } from "@/server/kally/turn/helpers";
import { appHistory, readAttachment } from "@/server/kally/turn/input";
import { reviewTarget } from "@/server/kally/turn/review";
import { repairQuizzes } from "@/server/kally/turn/quiz-repair";
import { repairBlock } from "@/server/kally/turn/block-repair";
import { eventStreamResponse, saveTopicTurn } from "@/server/kally/turn/save-topic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Conversas SALVAS da pessoa neste ambiente (as temporárias não existem no servidor).
 * O dev da plataforma recebe as de todos no ambiente, com a dona em owner.
 */
export async function GET(request: Request, context: EnvContext) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId) return error("Entre com sua conta para conversar com a Kally.", 401);
  // ?pasta=<id>: as conversas da pessoa naquela pasta (tela da pasta). Sempre só as próprias.
  const folder = new URL(request.url).searchParams.get("pasta");
  if (folder) {
    if (!(await findCategory(folder, access.environment.id))) return error("Pasta não encontrada.", 404);
    return json({ conversations: await listConversations(access.environment.id, access.userId, folder), allUsers: false });
  }
  return json({ conversations: await listConversations(access.environment.id, access.userId), allUsers: false });
}

/**
 * Mensagem à Kally:
 *   { message, mode?, conversationId?, save?, history?, web?, attachment?, review? }
 * - Conversa nova é TEMPORÁRIA por padrão: nada é gravado e o histórico vem do app
 *   (history). Com save: true ela é criada e o histórico passa a vir do banco.
 * - web: a pessoa permite pesquisar na internet quando o ambiente não bastar.
 * - review: { postId | slug | text, kind: "textual" | "intelectual" } (modo revisar).
 * Responde em Server-Sent Events: { conversationId?, temporary, mode } → { sources } →
 * { review }? → { text }... → { done }.
 */

export async function POST(request: Request, context: EnvContext) {
  const startedAt = Date.now();
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  if (!access.userId) return error("Entre com sua conta para conversar com a Kally.", 401);
  const userId = access.userId;
  chargeTo(userId);
  // A pergunta vai à IA de outras empresas: só com a permissão da pessoa (App Store 5.1.2(i)).
  const semConsentimento = exigirConsentimentoIa(request);
  if (semConsentimento) return semConsentimento;

  // 300 KB: o pedido pode levar o código do artefato em jogo (até 200 mil caracteres) para a Kally mudar.
  const body = await readJson(request, 300_000);
  if (body instanceof Response) return body;
  const raw = textField(body.message, MAX_MESSAGE_LENGTH + 1);
  if (!raw || raw.length > MAX_MESSAGE_LENGTH) return error(`Escreva uma mensagem de até ${MAX_MESSAGE_LENGTH} caracteres.`, 400);
  // "/post ideia": o mesmo comando do chat do site. Vai direto para Idealizar e monta a prévia.
  const postCommand = /^\/post(?:\s|$)/i.test(raw);
  if (postCommand && !access.permissions.publish) return error("Você não pode publicar neste ambiente.", 403);
  const message = postCommand ? `${raw.replace(/^\/post\s*/i, "").trim() || "minha ideia desta conversa"} — crie o post agora` : raw;

  let conversation = typeof body.conversationId === "string" ? await getConversation(access.environment.id, userId, body.conversationId) : null;
  if (typeof body.conversationId === "string" && !conversation) return error("Conversa não encontrada.", 404);
  // O modo vale por mensagem (a conversa é uma só). Automático: a Kally deduz a intenção.
  // Uma Kally só (10/12/2026, pedido do dono do projeto): sem modos para escolher; ela deduz a intenção e o caminho.
  // O campo "mode" de apps antigos é ignorado. Atalhos continuam: /post, revisão vinda do editor, sabatina.
  const requested = "auto" as KallyMode;
  const intent = detectIntent(message);
  const hasReviewPayload = !!body.review && typeof body.review === "object";
  let mode: Exclude<KallyMode, "auto"> = postCommand ? "ideia" : requested === "auto" ? (hasReviewPayload ? "revisar" : intent.mode) : requested;
  // Modo Desenvolvedor: só muda o prompt (personalidade/estilo). Permissões e ambiente continuam os mesmos.
  // Só o administrador da plataforma usa o modo; para as outras contas o pedido é ignorado.
  const me = await findUserById(userId);
  const platformAdmin = me?.legacyKind === "ADMIN";
  const dev = platformAdmin ? parseDevSettings(body.dev) : null;
  // Administrador da plataforma e proprietários do ambiente usam a Kally sem o limite por pessoa.
  if (!platformAdmin && access.role !== "OWNER" && !(await allowed(userId))) return error("Muitas mensagens em pouco tempo. Tente de novo em alguns minutos.", 429);

  // Conversa nova aberta pela pasta (conversa derivada): nasce salva e já na pasta, então nunca pergunta a pasta.
  if (!conversation && typeof body.categoryId === "string") {
    const folder = await findCategory(body.categoryId, access.environment.id);
    if (!folder) return error("Pasta não encontrada.", 404);
    const created = await createConversation(access.environment.id, userId, mode, message, folder.id);
    conversation = { ...created, owner: null, messages: [] };
  }

  // Histórico: do banco (conversa salva) ou do app (temporária, validado e limitado). Refazer numa conversa salva: a
  // pergunta já está gravada e seria lida duas vezes (no histórico e como a mensagem atual).
  const savedHistory = conversation?.messages ?? [];
  const retryingSaved = body.retry === true && savedHistory.at(-1)?.role === "user" && savedHistory.at(-1)?.content === message;
  const history = conversation ? (retryingSaved ? savedHistory.slice(0, -1) : savedHistory) : appHistory(body.history);

  // "Salva esse tópico numa pasta": a pessoa chama o cartão da pasta (decisão 2). Resposta curta, sem modelo.
  if (requested === "auto" && !postCommand && !hasReviewPayload && !body.attachment && asksSaveTopic(message)) {
    return saveTopicTurn({ conversation, message, retry: body.retry === true, environmentId: access.environment.id, userId, canCreate: access.permissions.manageContent });
  }

  // Artefatos (src/server/artifacts): pedido para criar, mudar, explicar ou listar um artefato segue um caminho próprio
  // (geração, validação e montagem do bloco ```artefato), com o mesmo protocolo de eventos. O resto não muda.
  if ((requested === "auto" || requested === "chat") && !postCommand && !hasReviewPayload) {
    const artifactResponse = await maybeArtifactTurn({ access, userId, userName: me?.displayName ?? null, message, history, body, conversation, startedAt, headers: new Headers(json(null).headers) });
    if (artifactResponse) return artifactResponse;
  }

  const attachment = readAttachment(body.attachment);
  // Modo sabatina (skill grill-me): ligado no app com /grill ou pelo menu; o app manda enquanto estiver ativo.
  const grill = !!body.grill && typeof body.grill === "object" && (body.grill as { active?: unknown }).active === true;

  // Pipeline (KALLY_PIPELINE): a competência vem das regras acima ou, quando elas não bastam, do interpretador (pela API).
  const pipeline = pipelineFor(platformAdmin);
  const sampler = memorySampler();
  // Entendimento (understand.ts): o roteador rápido decide o que é inequívoco; o interpretador (com o histórico recente)
  // só entra quando ele não tem certeza. Modos escolhidos pela pessoa, comandos e permissões vêm antes e não mudam.
  const fast = fastRoute({ message, history, requested, postCommand, hasReviewPayload, hasAttachment: !!attachment, canPublish: access.permissions.publish });
  // Comprovação (proof.ts): com uma pergunta de verificação aberta nesta conversa, a mensagem pode ser a resposta dela,
  // um pedido de pista ou uma recusa (gate.ts). Nesses casos o interpretador não roda: o assunto e a referência já se sabem.
  const pendingProbe = conversation && !postCommand && !hasReviewPayload && body.retry !== true ? await openProbe(conversation.id).catch(() => null) : null;
  // Resultado de quiz (o app manda junto com "Fiz o quiz…"): o quiz é a evidência dele; a pergunta aberta espera.
  const probeReplyKind = pendingProbe && !body.quizResult ? classifyReply(message) : null;
  const answeringProbe = probeReplyKind === "tentativa" || probeReplyKind === "pista" || probeReplyKind === "recusa";
  let interpretation: Interpretation | null = null;
  let interpreterReport: { model: string; ms: number; ok: boolean; competencia: string | null } | null = null;
  if (needsInterpreter(fast) && pipeline?.interpreter && (requested === "auto" || requested === "chat" || requested === "aprender") && !postCommand && !hasReviewPayload && !answeringProbe) {
    const r = await interpret({ message, history, attachment });
    interpretation = r.result && r.result.competencia === "post" && asksOpinionOnly(message) ? { ...r.result, competencia: "conversa", tipo: r.result.tipo === "publicacao" ? "pergunta" : r.result.tipo } : r.result;
    interpreterReport = { model: remoteConfig().model, ms: r.ms, ok: !!r.result, competencia: r.result?.competencia ?? null };
  }
  const settled = settle(fast, interpretation, { publish: access.permissions.publish });
  const understanding = answeringProbe && pendingProbe
    ? { ...settled, kind: "continuacao" as const, casual: false, certainty: "certa" as const, topic: pendingProbe.topic.title, referent: pendingProbe.question, reason: `resposta à pergunta de verificação (${probeReplyKind})` }
    : settled;
  // O modo: o escolhido pela pessoa vale (Conversar continua conversa, exceto questão de prova, como antes); no Automático,
  // o do entendimento. Interpretação antiga, sem tipo: a regra de antes (competenceMode).
  if (requested === "auto") mode = interpretation && !interpretation.tipo ? competenceMode(interpretation, { publish: access.permissions.publish, textToReview: message.length > 400 }) : understanding.mode;
  else if ((requested === "chat" || requested === "aprender") && understanding.kind === "prova") mode = "aprender";
  // Conversa de post em andamento: a mensagem seguinte, sem pergunta nova, continua o post (antes cada mensagem era lida
  // sozinha: "Atividades gerais" virava papo e "Poste isso" saía como texto solto, sem o cartão de publicar). Um
  // "valeu!" depois do rascunho continua sendo papo.
  if (requested === "auto" && mode === "chat" && !hasReviewPayload && !message.includes("?") && !understanding.casual) {
    const recent = history.slice(-4);
    const postFlow = recent.some((m) => (m.role === "user" && detectIntent(m.content).mode === "ideia") || (m.role === "assistant" && m.content.includes("<rascunho>")));
    if (postFlow) mode = "ideia";
  }
  if (mode === "ideia" && !access.permissions.publish) mode = "chat";
  // Questão de prova (alternativas, "acertei?", "resposta final") ou pedido de montar prova: modo estudo e o gabarito é
  // montado (bateria v3, 15/11: antes elas caíam na análise crítica).
  const ruleCasual = requested === "auto" && mode === "chat" && understanding.casual && !body.attachment;
  // Questão de prova em jogo: o gabarito é resolvido já, em paralelo, sem ver a resposta da pessoa (exam-solve.ts).
  const examQuestion = mode === "chat" || mode === "aprender" ? findExamQuestion(message, history) : null;
  const examPromise = examQuestion ? examKey(examQuestion) : null;

  // Texto para revisar: só o que esta pessoa pode ler (rascunho próprio/editável, publicado visível ou colado).
  const review = mode === "revisar" ? await reviewTarget(access, body.review, message) : null;
  if (review === "nao-encontrado") return error("Pensamento não encontrado.", 404);

  // Competência (só no pipeline): instruções, critérios e exemplos próprios de estudo, post e análise.
  // Pedido explícito ("me explica…", "analise…") não é papo casual, mesmo curto e sem "?".
  // Sem interpretação, o tipo do roteador decide a competência; as regras antigas ficam para os tipos que não a definem.
  const competence = pipeline
    ? mode === "revisar" || mode === "ideia" || interpretation
      ? competenceFor({ mode, interpretation, message, reviewKind: review?.kind ?? null })
      : (competenceOfKind(understanding.kind) ?? (understanding.casual ? null : competenceFor({ mode, interpretation, message, reviewKind: review?.kind ?? null })))
    : null;
  const casual = ruleCasual && !competence;
  // Texto de estudo e análise de algo externo: os posts do ambiente só entram se a pessoa se referir
  // a eles. Com a busca atual, posts pouco relacionados entravam e o modelo forçava a relação.
  // Pergunta pelo progresso: os dados vêm do registro de estudo (learning.ts), não dos posts (a busca custava ~6 s à toa).
  // Pasta como centro: numa conversa da pasta, o pedido de estudo consulta os pensamentos da pasta (só eles), e nas
  // outras buscas eles vêm primeiro e passam com a nota de quem pede os próprios posts (0,2).
  const folderId = conversation?.categoryId ?? null;
  const studySkip = (competence === "estudo" || (competence === "analise" && mode !== "revisar")) && !refersToOwnPosts(message);
  const folderOnly = studySkip && !!folderId && !asksProgress(message);
  const skipMemory = (studySkip && !folderId) || asksProgress(message);
  // Pergunta geral (need.ts): o ambiente só entra com um pensamento quase exatamente sobre o assunto, sem conversas
  // antigas nem documentos, e a resposta vem do conhecimento da Kally, como num assistente comum. Pergunta que fala do
  // ambiente ou da vida da pessoa (o que escreveu, alguém pelo nome, "lembra") consulta como antes.
  // (O wantsMemory do detectIntent não entra: ele vale sempre no modo aprender, e "me ajuda a estudar recursão" puxava
  // os pensamentos da pessoa.)
  const generalGuess = !review && !attachment && mode !== "ideia" && mode !== "revisar" && !refersToOwnPosts(message) && !asksEnvironment(message);

  // Memória do ambiente: pela mensagem (curta? junta com a anterior), pelo texto revisado ou pelo anexo.
  // Primeiro filtro: o essencial do pedido (essential.ts), escrito pelo modelo, vai para todas as buscas e para o filtro
  // das fontes; a mensagem inteira com saudação, forma de pedir e instruções de formato desviava a busca do assunto.
  // Só nos pedidos grandes (Aprofundado e Máximo), decisão do dono do projeto (11/11/2026): no Normal ele somaria ~3,5 s
  // a toda resposta da Kally 1.5, e a busca segue como antes (a mensagem; curta, junto com a anterior).
  // Esforço automático: a resposta em partes (aprofundada) só quando a pessoa pede profundidade ou manda material grande;
  // o raciocínio por tipo de pedido continua no plano (plan.ts). O administrador ainda força pelo modo dev.
  const effort = platformAdmin && body.effort ? effortFrom(body.effort) : !casual && !review && (interpretation?.profundidade === "aprofundada" || (attachment?.text.length ?? 0) > 12_000) ? "aprofundado" : "normal";
  const essential =
    review || casual || effort === "normal"
      ? null
      : await essentialOf({
          message,
          history,
        });
  const lastUser = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  const focus = essential?.text || message;
  const query = review
    ? review.text.slice(0, 800)
    : attachment
      ? `${focus} ${attachment.text.slice(0, 600)}`
      : essential
        ? focus
        : message.length < 40
          ? `${lastUser} ${message}`
          : message;
  // Conversas anteriores só entram em Conversar e Aprender: na revisão e na ideia elas se misturariam ao texto da pessoa.
  const withConversations = (mode === "chat" || mode === "aprender") && !generalGuess;
  const retrievalStarted = Date.now();
  // Papo casual não consulta a memória (mais rápido e sem puxar assunto do nada); revisão
  // sem texto também não (a Kally só pede o texto, em vez de "revisar" posts soltos).
  const found = casual || skipMemory || (mode === "revisar" && !review)
    ? []
    : await findRelevantPosts(access.scope, query, mode === "ideia" ? 3 : 5, {
        userId: withConversations ? userId : null,
        draftAuthorId: userId,
        excludeConversationId: conversation?.id,
        allDrafts: access.permissions.manageContent,
        categoryId: folderId,
        folderOnly,
      });
  // Quem cita o autor de um pensamento encontrado ("o que o kayk pensa…", com o nome em minúscula) pergunta pelo ambiente.
  const general = generalGuess && !found.some((p) => p.kind !== "conversa" && namesAuthor(message, p.author));
  const posts = found
        .filter((p) => !review?.slug || p.slug !== review.slug)
        // Pergunta geral: só o pensamento quase exatamente sobre o assunto (need.ts).
        .filter((p) => !general || (p.kind !== "conversa" && p.score >= (p.inFolder ? 0.2 : GENERAL_MIN)))
        // Aprender também tem nota mínima (antes, os 5 mais próximos entravam sempre: "estudar recursão" puxava
        // "Sobrecarga" e "Realização" na bateria de 15/11).
        .filter((p) => mode !== "aprender" || p.kind === "conversa" || p.score >= (p.inFolder || intent.wantsMemory || namesAuthor(message, p.author) ? 0.2 : 0.4))
        // Em conversa, só material claramente relacionado, a menos que a pessoa peça os posts.
        // Conversas salvas já passaram pelo mínimo próprio (conversationMin) e entram com metade da nota para ficar
        // atrás dos posts; com o filtro de 0,4 elas nunca chegavam à conversa (simulação: a conversa do João sobre a
        // associação, com cosseno 0,61, ficava de fora e a Kally dizia não saber quem preside).
        // Quem cita o nome de quem escreveu ("o EP do Theo", "o sítio do João") está perguntando por aquele conteúdo:
        // os posts dessa pessoa usam o mesmo filtro de quando se pedem os posts (0,2). Medido com os posts reais da
        // simulação (eval/simulacao/analisar-busca.mjs): post certo passando de 21/24 para 24/24, mesmos 0,25 posts
        // errados por pergunta.
        .filter((p) => mode !== "chat" || p.kind === "conversa" || p.score >= (p.inFolder || intent.wantsMemory || namesAuthor(message, p.author) ? 0.2 : 0.4))
        // Quem escreveu, do ponto de vista de quem pergunta: num ambiente com várias pessoas, a Kally tratava o
        // post de uma como se fosse de quem perguntava (simulação, rodada 1).
        .map((p) => (p.kind === "conversa" ? p : { ...p, author: p.authorId === userId ? "a própria pessoa que está conversando com você" : `${p.author ?? "outra pessoa"} (outra pessoa do ambiente)` }));

  // Internet: só com permissão da pessoa, e só quando o ambiente não basta (ou para aprender/aprofundar).
  let web: WebResult[] = [];
  const wantsDeeper = /pesquis|aprofund|fonte|refer[eê]ncia|internet|link/i.test(message);
  if (body.web === true && (needsOutsideHelp(posts) || mode === "aprender" || wantsDeeper)) {
    const webQuery = review
      ? review.text.split("\n")[0].replace(/^#\s*/, "")
      : essential
        ? focus
        : mode === "ideia"
          ? postTopic(message)
          : message.replace(/^(me |por favor,? )?(pesquise|pesquisa|aprofunde|explique)( sobre)?\s*/i, "");
    web = await searchWeb(webQuery, 4);
  }
  // Pedido de conhecimento: fontes da internet automáticas, na local e na remota, para a resposta se apoiar nelas
  // e não afirmar o que não encontrou (post-sources.ts). Fora: papo casual, posts (busca própria) e relato pessoal.
  let answerHunt: { consulted: number; sites: number; picked: number; removed: number; ms: number } | null = null;
  const knowledgeAsk = competence === "estudo" || (competence === "analise" && mode !== "revisar") || mode === "aprender" || (mode === "chat" && needsOutsideHelp(posts) && (message.includes("?") || /\b(o que|como|por ?que|quando|quem|qual|quanto|explica|diferen[çc]a)\b/i.test(message)));
  // Só no que muda com o tempo ou depende de um dado específico, ou com pedido de fontes (need.ts): explicação de
  // conceito e dúvida de programação vêm do conhecimento da Kally (antes, 8 sites e 46 s num "como programo isso").
  if (!web.length && autoWebEnabled() && !casual && competence !== "post" && mode !== "ideia" && knowledgeAsk && needsFreshFacts(message) && !intimateStory(message)) {
    const hunt = await findAnswerSources(focus);
    // Segundo filtro de assunto com o 32B, se ele estiver no ar (não liga a GPU por isso).
    const filtered = hunt.picked.length && remoteConfig().enabled && (await remoteHealth()).state === "disponivel" ? await filterRelevant(focus, hunt.picked) : { kept: hunt.picked, removed: 0 };
    web = filtered.kept;
    answerHunt = { consulted: hunt.consulted, sites: hunt.sites, picked: filtered.kept.length, removed: filtered.removed, ms: hunt.ms };
  }
  // Bases de documentos (pipeline): a institucional e a pessoal de quem pergunta. Num post pessoal
  // só entram os documentos da própria pessoa (referências externas não são fala dela), e só quando ela
  // pede para usar as anotações ou documentos: o post é público e os documentos são privados. Na simulação
  // (rodada 1), o post de divulgação da Sônia saiu com o faturamento, o aluguel e o código do documento
  // pessoal dela, e outra pessoa recebeu esses dados da Kally em seguida.
  const postUsesOwnDocs = /\b(meus?|minhas?) (documentos?|anota[cç](ão|ões)|notas|arquivos?|planilhas?|n[uú]meros|dados|caderno)\b|\b(do|no|o) (meu )?(documento|arquivo|pdf|caderno) que (eu )?(mandei|enviei|subi)\b/i.test(message);
  const documentSearch = pipeline && !casual && !general && (competence !== "post" || postUsesOwnDocs)
    ? await searchDocuments({ userId, query, limit: 4, institutional: competence !== "post", categoryId: folderId }).catch((cause) => {
        console.error("Kally documentos: busca indisponível:", cause instanceof Error ? cause.message : cause);
        return null;
      })
    : null;
  const documents = documentSearch?.hits ?? [];
  const retrievalMs = Date.now() - retrievalStarted;
  let sources = toSources(posts, web, documents);
  // Memória da Kally: o que a pessoa contou em conversas salvas e tem a ver com esta mensagem (memory.ts).
  const memories = await recallMemories(access.environment.id, userId, focus, casual || general ? 3 : 6);
  // "Como a Kally te conhece" (Tarefa 3): o perfil que a pessoa preencheu na tela Conta.
  const profile = await getProfile(userId).catch(() => null);

  const canDraft = wantsDraft(competence, message, access.permissions.publish);
  // Post: o que a pessoa já contou (mensagens dela, sem o "crie o post agora" do /post, anexo e
  // documentos dela). Só o tema não basta: o rascunho seria inventado, então a Kally pergunta.
  const ownWords = [raw.replace(/^\/post\s*/i, ""), ...history.filter((m) => m.role === "user").map((m) => m.content)].join(" ").trim();
  const thinMaterial = competence === "post" && !attachment && !documents.length && ownWords.length < 140;
  // Pouca matéria (um objetivo e uma cidade, por exemplo): rascunho breve. Com o tamanho médio (200 a 400 palavras), o
  // modelo enchia com motivações, planos e metáforas que a pessoa não contou (rodada 3: 5 rascunhos de apresentação).
  const shortMaterial = competence === "post" && !attachment && ownWords.length < 400;
  const categories = mode === "ideia" || canDraft ? (await listCategories(access.environment.id)).map((c) => c.name) : [];
  // Com anexo, texto para revisar ou trechos de documentos, o contexto já vai cheio: um exemplo só.
  const exampleSelection = competence ? await selectExamples(competence, message, { max: attachment || review || documents.length ? 1 : 2 }) : null;
  const examples: ReferenceExample[] = exampleSelection?.examples ?? [];

  // Roteamento (só no pipeline e fora da revisão textual): local ou remoto. No modo dev, vale o modelo escolhido.
  // A decisão usa os sinais já calculados acima; com o remoto fora do ar, responde o local.
  const materialChars = (attachment?.text.length ?? 0) + (review?.text.length ?? 0) + documents.reduce((n, d) => n + d.text.length, 0);
  // Quem conversa escolhe o modelo (Automático, Kally local 8B, Kally remota 32B) e o esforço (pedido do dono do
  // projeto, 11/11/2026). Os limites da GPU (vagas, gasto por dia) continuam valendo.
  // Plano de resposta (plan.ts): o esforço sai do tipo de pedido, não do tamanho; o esforço escolhido pela pessoa
  // (Aprofundado/Máximo) continua acionando a resposta em partes, por cima.
  const plan = planResponse({ understanding, competence, interpretation, brief: BRIEF.test(message), materialChars, thinksByRule: remoteThinks({ competence, mode, message, brief: BRIEF.test(message) }), post: competence === "post" && canDraft });
  // Post elaborado (com seções, fontes e referências) só em pedido grande: esforço acima do normal, pedido explícito
  // de post completo/estruturado/com fontes, muita matéria ou interpretação "aprofundada". O resto é post casual.
  const bigPost =
    competence === "post" &&
    (effort !== "normal" ||
      ownWords.length > 1_500 ||
      interpretation?.profundidade === "aprofundada" ||
      /\b(post|texto|publica[cç][aã]o)\s+(bem\s+)?(elaborad[oa]|complet[oa]|detalhad[oa]|estruturad[oa]|aprofundad[oa]|long[oa]|grande|robust[oa]|informativ[oa]|t[eé]cnic[oa])\b|\b(com|use|usar|usando)\s+(subt[ií]tulos|se[cç][oõ]es|tabelas?|fontes|refer[eê]ncias|dados)\b|\bartigo\b/i.test(ownWords));
  // Fontes da internet no post: só no post elaborado ou quando ela pede fontes, dados ou pesquisa. "Estudo"/"estudos"
  // sozinhos são rotina ("estudo de manhã"), não pedido (teste de 15/11: o post casual esperava 17 s por uma busca).
  const postWantsSources =
    competence === "post" &&
    (bigPost || /\b(fontes?|refer[eê]ncias?|com links?|embasad\w*|cient[ií]fic\w*|estat[ií]stic\w*|com dados|dados (reais|oficiais|de pesquisa)|(segundo|com base em|baseado em|baseada em|com) (estudos|pesquisas)|(estudos|pesquisas) (que|mostram|apontam|dizem|sobre)|pesquis(e|a|ar) (sobre|antes|na internet|o assunto))\b/i.test(ownWords));
  // Esforço acima do normal no Automático vai para a remota (no 8B cada parte levaria minutos) e espera a GPU ligar.
  // O modelo é escolhido por dentro (roteamento); só o administrador ainda força um.
  const chosen = platformAdmin ? modelChoiceFrom(body.model, true) : "auto";
  const choice = chosen === "auto" && effort !== "normal" ? "remote" : chosen;
  // Estado do turno (turn/state.ts): roteamento, resposta, métricas — o que a geração muda e o registro lê no fim.
  const t = newTurn();
  /** pedido grande com a GPU desligada ou ligando: espera o 32B (dentro da resposta) em vez de ir para o 8B */
  let waitRemote: { reason: string; started: Promise<{ ok: boolean; detail: string }> | null } | null = null;
  if (pipeline && review?.kind !== "textual" && remoteConfig().enabled) {
    t.route = routeModel(
      { mode, competence, casual, interpretation, message, materialChars, sources: posts.length + documents.length, canDraft, thinMaterial, brief: BRIEF.test(message) },
      choice,
    );
  }
  // Modo dev: o modelo escolhido responde tudo (comandos e esforços incluídos), sem o roteador trocar de modelo.
  // Roteador LPF (lpf.ts): calculado em todo pedido do pipeline (sem chamar modelo) e anotado no registro, para ver o que ele
  // escolheria e quando a camada externa entraria. Só vale de fato com KALLY_ROUTER=lpf, no Automático e fora do modo dev.
  if (pipeline && review?.kind !== "textual") {
    const historyChars = history.reduce((n, m) => n + m.content.length, 0);
    t.lpf = routeLpf({
      kind: understanding.kind, competence, mode, casual, code: asksForCode(message), math: asksForMath(message), hard: HARD.some((re) => re.test(message)),
      deep: interpretation?.profundidade === "aprofundada", effort, brief: BRIEF.test(message), materialChars, sources: posts.length + documents.length,
      draftsPost: competence === "post" && canDraft && !thinMaterial, bigPost, promptTokens: estimateTokens(message) + Math.ceil((historyChars + materialChars) / 3.2) + 2_500,
    });
    if (t.lpf && lpfEnabled() && remoteConfig().enabled && chosen === "auto" && !dev) {
      t.lpfApplied = true;
      const why = `LPF: ${t.lpf.cls} → ${t.lpf.model.label} (${t.lpf.reason})`;
      t.route = t.lpf.tier === "economica" ? { target: "local", reason: why } : { target: "remote", reason: why };
    }
  }
  if (dev) t.route = { target: dev.engine === "120b" ? "remote" : "local", reason: `modo dev: ${DEV_ENGINE_LABEL[dev.engine]}` };
  else if (grill) t.route = { target: "local", reason: "modo sabatina" };
  // Modo dev com o 20B: só a Kally 1.5, sem cair para a 32.
  const devLight = dev?.engine === "20b" ? ("only" as const) : undefined;
  {
    // Com o LPF valendo, a disponibilidade de cada modelo (teto do dia, falha recente) já entrou na escolha.
    if (t.route.target === "remote" && !t.lpfApplied) {
      const health = await remoteHealth();
      if (health.state !== "disponivel") {
        t.remoteFallback = `remoto ${health.state}${health.detail ? `: ${health.detail}` : ""}`;
        // Modo dev com o 120B: não troca de modelo; avisa por que ele não pode responder agora.
        if (dev) return error(`A Kally 32 (GPT-OSS 120B) não pode responder agora (${health.detail ?? health.state}). Escolha outro modelo no modo desenvolvedor.`, 503);
        // GPU sob demanda: só com KALLY_GPU_AUTOSTART.
        const gpu = gpuConfig();
        let started: Promise<{ ok: boolean; detail: string }> | null = null;
        if (gpu.autostart && (health.state === "indisponivel" || health.state === "desligado")) {
          started = startGpu(`pedido de ${competence ?? mode} (${t.route.reason})`).then((r) => {
            if (!r.ok) console.info("Kally GPU: não liguei:", r.detail);
            return r;
          });
        }
        // Pedido grande (post, estudo, análise, revisão, material longo, ou "só 32B" do dev) espera a GPU ligar em vez
        // de gastar o pedido no 8B; o resto responde no local na hora. A espera acontece dentro da resposta, com o
        // andamento na tela (waitForRemote, abaixo).
        const big = choice === "remote" || competence === "post" || competence === "estudo" || competence === "analise" || mode === "revisar" || mode === "ideia" || materialChars > 6_000;
        if (gpu.enabled && gpu.autostart && big && remoteWaitMs() > 0 && (started || health.state === "inicializando")) {
          waitRemote = { reason: t.route.reason, started };
        }
        t.route = { target: "local", reason: `${t.route.reason}; ${t.remoteFallback}` };
      }
    }
  }
  ensureGpuWatcher();

  // Modo aprofundado (esforço acima do normal): a conversa é salva sozinha, sem perguntar (pedido do dono do projeto).
  if (!conversation && (body.save === true || effort !== "normal")) {
    const created = await createConversation(access.environment.id, userId, mode, review?.text.split("\n")[0].replace(/^#\s*/, "Revisão: ") || message);
    conversation = { ...created, owner: null, messages: [] };
  }
  const conversationId = conversation?.id ?? null;
  // Aprendizagem: quem é, o assunto (do interpretador ou do próprio pedido) e se é um pedido de estudo.
  const who = { environmentId: access.environment.id, userId };
  const studying =
    understanding.kind === "ensino" || understanding.kind === "esclarecimento" || understanding.kind === "prova" || understanding.kind === "orientacao" || competence === "estudo" ||
    // Kally inteligente: seguir o assunto ("e no caso de paralelo?") também é estudo quando o tema é conhecido.
    ((understanding.kind === "continuacao" || understanding.kind === "pergunta") && !!understanding.topic && !answeringProbe);
  // Nota do quiz conferida no servidor com as alternativas escolhidas (learning.ts verifyQuiz); app antigo: a dele.
  const quizParsed = quizResultFrom(body.quizResult);
  const quizResult = quizParsed ? verifyQuiz(quizParsed, history) : null;
  const rawTheme = quizResult?.tema ?? understanding.topic ?? (studying ? topicFromMessage(message) : null);
  // Kally inteligente: numa conversa de estudo, o seguimento ("e se não tiver oxigênio?", a conta dela, "entendi")
  // fica no assunto principal da conversa em vez de virar um tópico novo a cada mensagem; um pedido de assunto novo
  // ("agora me explica mitose") sai dele.
  const claims = CLAIMS.test(message);
  const anchor = conversationId && !grill && history.some((m) => m.role === "assistant") ? await conversationTopic(who, conversationId).catch(() => null) : null;
  const followUp = !!quizResult || studying || claims || ["continuacao", "pergunta", "esclarecimento", "conta", "ensino"].includes(understanding.kind);
  const newSubject = !!anchor && !!rawTheme && understanding.kind === "ensino" && NEW_SUBJECT.test(message) && !sharesStem(rawTheme, anchor.title);
  const theme = anchor && followUp && !newSubject && !(answeringProbe && pendingProbe) ? anchor.title : rawTheme;
  let progressCard: string | null = null;
  // Pergunta da pasta: o tópico que acabou de nascer nesta conversa sem pasta (learning.ts → folder-prompt.ts).
  let folderQuestion: FolderQuestion | null = null;
  // Refazer (botão do app): a pergunta já está gravada; sai só a última resposta, que vai ser gerada de novo.
  if (conversationId && body.retry === true) await dropLastAnswer(conversationId);
  else if (conversationId) await addMessage(conversationId, "user", message);

  const encoder = new TextEncoder();
  // A pessoa fechou a conversa ou saiu. Conversa temporária: a geração para e libera o modelo (nada seria guardado).
  // Conversa salva: a geração continua no servidor ("desligada" da tela) e a resposta inteira é gravada no fim;
  // quem reabrir a conversa vê que a Kally ainda está escrevendo (running.ts).
  const cancel = new AbortController();
  let detached = false;
  let statusSeq = 0;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      if (conversationId) {
        detached = true;
        return;
      }
      cancel.abort();
    },
    async start(controller) {
      if (conversationId) markRunning(conversationId, cancel);
      // Sinal de vida a cada 15 s (comentário SSE, que o app ignora): enquanto a Kally pensa ou escreve uma parte
      // sem mandar texto, o Cloudflare (corta após 100 s parado) e o iPhone (desiste após 60 s sem dados) não
      // derrubam a conversa. Antes, as respostas em partes caíam no meio.
      const heartbeat = setInterval(() => {
        if (cancel.signal.aborted || detached) return;
        try {
          controller.enqueue(encoder.encode(": ainda escrevendo\n\n"));
        } catch {
          // fechado
        }
      }, 15_000);
      const send = (event: Record<string, unknown>) => {
        if (event.status !== undefined) statusSeq += 1;
        if (cancel.signal.aborted || detached) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          if (conversationId) detached = true;
          else cancel.abort();
        }
      };
      send({ conversationId, temporary: !conversationId, mode, searched: web.length > 0, dev: !!dev });
      // Esperando a GPU: confere a cada 5 s e mostra o andamento (isso também mantém a conexão viva).
      // Pronta: responde o 32B. Não ligou (limite do dia, erro) ou passou de KALLY_REMOTE_WAIT_MS: responde o 8B.
      if (waitRemote) {
        const began = Date.now();
        let failed: string | null = null;
        let gpuLine = "";
        void waitRemote.started?.then((r) => {
          if (!r.ok && !/em andamento/.test(r.detail)) failed = r.detail;
        });
        while (!cancel.signal.aborted && Date.now() - began < remoteWaitMs()) {
          gpuLine ||= say("gpu");
          send({ status: gpuLine, step: "gpu" });
          await new Promise((resolve) => setTimeout(resolve, 5_000));
          if (failed) break;
          const h = await remoteHealth(true);
          if (h.state === "disponivel") {
            t.route = { target: "remote", reason: `${waitRemote.reason}; esperou a GPU ${Math.round((Date.now() - began) / 1000)} s` };
            t.remoteFallback = null;
            break;
          }
          if (h.state === "erro") {
            failed = h.detail;
            break;
          }
        }
        if (t.route.target !== "remote") {
          t.remoteFallback = failed ? `GPU não ligou: ${failed}` : `GPU não ficou pronta em ${Math.round(remoteWaitMs() / 1000)} s`;
          t.route = { target: "local", reason: `${waitRemote.reason}; ${t.remoteFallback}` };
          send({ status: say("gpuFalhou"), step: "gpu-falhou" });
        }
      }
      send({ sources });
      // O que a Kally já fez antes de escrever, em uma frase amistosa: a pessoa sabe de onde vem a resposta.
      if (!casual) {
        const done = [
          posts.length ? `encontrei ${posts.length === 1 ? "um pensamento" : `${posts.length} pensamentos`} do ambiente sobre isso` : "",
          documents.length ? `olhei ${documents.length === 1 ? "um trecho" : `${documents.length} trechos`} dos seus documentos` : "",
          web.length ? `consultei ${web.length} ${web.length === 1 ? "fonte" : "fontes"}${siteNames(web)}${answerHunt ? `, entre ${answerHunt.consulted} páginas de ${answerHunt.sites} sites` : ""}, para te responder com base e não de cabeça` : "",
          memories.length ? "lembrei do que você já me contou, para deixar a resposta do seu jeito" : "",
        ].filter(Boolean);
        if (done.length) {
          const text = done.length === 1 ? done[0] : `${done.slice(0, -1).join(", ")} e ${done[done.length - 1]}`;
          send({ status: say("escrevendo", { feito: `${text.charAt(0).toUpperCase()}${text.slice(1)}` }), step: "resumo" });
        }
        // Abertura única para este pedido, escrita pelo 32B em paralelo (só com a remota no ar). Entra se chegar antes
        // do texto e antes de outra etapa; senão fica de fora (não atrasa nada).
        if (t.route.target === "remote") {
          const seq = statusSeq;
          const plans = [
            ...done,
            competence === "post" ? (postWantsSources ? "buscar fontes para o post e escrever o rascunho com a voz da pessoa, conferindo cada frase" : "escrever o rascunho com a voz da pessoa, sem acrescentar fatos, conferindo cada frase") : "",
            effort !== "normal" && competence !== "post" ? "planejar e escrever a resposta em partes, conferindo cada uma" : "",
          ].filter(Boolean);
          void personalOpener({ message, plans }).then((frase) => {
            if (frase && !t.answer && statusSeq === seq) send({ status: frase, step: "resumo" });
          });
        }
      }
      let postWeb: WebResult[] = [];
      let sourceHunt: { terms: string[]; consulted: number; sites: number; byKind: Record<string, number>; picked: number; removed: number; ms: number } | null = null;
      let quizReport: { checked: number; problems: number; rounds: number } | null = null;
      // Comprovação (Kally inteligente): o que a mensagem fez com a sonda aberta, a estratégia e a sonda nova.
      let proofOutcome: ReplyOutcome | null = null;
      let work: WorkDiagnosis | null = null;
      let gateDecision: GateDecision | null = null;
      let pedagogy: Pedagogy | null = null;
      let probePromise: Promise<{ id: string; text: string; kind: string } | null> | null = null;
      let probeMade: { kind: string } | null = null;
      // Inspetor de contexto (trace.ts): o que entrou no prompt desta resposta, gravado no fim junto com o desempenho.
      let traceInput: TraceInput | null = null;
      let blockReport: { tried: boolean; repaired: boolean } | null = null;
      let verifyReport: VerifyReport | null = null;
      let skillName: string | null = null;
      // Desempenho deste pedido (logs/kally-perf.jsonl).
      let generationStarted = 0;
      let generationEnded = 0;
      let failed: string | null = null;
      try {
        if (review?.kind === "textual") {
          const result = await reviewText(review.text, access.environment.name);
          send({ review: { ...result, postId: review.postId, slug: review.slug } });
          t.answer = [
            result.resumo || "Revisei o texto.",
            result.sugestoes.length
              ? `\n\n${result.sugestoes.length} sugestões: marque as que quiser aplicar e leve ao editor. Nada muda no original sem você salvar.${result.truncated ? " (Revisei só o começo de um texto longo.)" : ""}`
              : "\n\nNão encontrei mudanças importantes a sugerir.",
          ].join("");
          send({ text: t.answer });
        } else {
          // Post na remota: fontes reais e diversas (notícias nacionais e globais, redes sociais, referências, vídeos)
          // sobre os conceitos gerais do tema, citadas com link. Só os termos gerais saem do servidor (post-sources.ts);
          // a pessoa vê cada etapa enquanto espera.
          // Só quando ela pede fontes, dados ou pesquisa: num post pessoal, as fontes viravam seção de "Referências" e o
          // post saía com cara de artigo (13/11/2026).
          if (t.route.target === "remote" && competence === "post" && postWantsSources && !thinMaterial && postSourcesEnabled() && !intimateStory(ownWords)) {
            send({ status: say("postFontes"), step: "post-fontes" });
            const terms = interpretation?.termos ? { pt: interpretation.termos, en: interpretation.termosEn ?? [] } : await postSearchTerms(ownWords);
            if (terms.pt.length && !cancel.signal.aborted) {
              send({ status: say("postPesquisa", { termos: terms.pt.join(", ") }), step: "post-pesquisa" });
              const hunt = await findPostSources(terms);
              // Segundo filtro: o 32B confere se cada fonte trata do que ela escreveu (post-sources.ts).
              const filtered = await filterRelevant(ownWords, hunt.picked);
              sourceHunt = { terms: terms.pt, consulted: hunt.consulted, sites: hunt.sites, byKind: hunt.byKind, picked: filtered.kept.length, removed: filtered.removed, ms: hunt.ms };
              const found = filtered.kept.filter((f) => !web.some((w) => w.url === f.url));
              if (found.length) {
                send({ status: say("postLeu", { paginas: hunt.consulted, sites: hunt.sites }) + siteNames(found, " Entre elas: "), step: "post-leu" });
                postWeb = found;
                web = [...web, ...found].slice(0, 16);
                sources = toSources(posts, web, documents);
                send({ sources });
              }
            }
          }
          if (examPromise) send({ status: "Resolvendo a questão por conta própria, antes de conferir com você.", step: "gabarito" });
          const exam = examPromise ? await examPromise : null;
          // Aprendizagem (learning.ts): o resultado de quiz que o app mandou vira evidência (só em conversa salva); e o
          // histórico de estudo ligado a esta mensagem entra no guia, curto, só em pedidos de estudo ou de progresso.
          if (conversationId && quizResult) {
            const recorded = await recordQuiz(who, quizResult, conversationId).catch((e) => (console.warn("Kally aprendizagem:", e), null));
            folderQuestion = recorded?.folder ?? null;
          }
          // Comprovação (Kally inteligente): a resposta a uma pergunta de verificação é corrigida ANTES de a Kally escrever
          // (o retorno usa a correção); depois o motor pedagógico escolhe a estratégia e o gate decide se esta resposta
          // termina com uma pergunta nova, gerada em paralelo com a resposta.
          if (conversationId && pendingProbe && probeReplyKind) {
            if (probeReplyKind === "tentativa") send({ status: "Conferindo sua resposta antes de comentar.", step: "conferindo-resposta" });
            proofOutcome = await handleProbeReply({ who, probe: pendingProbe, message, history, conversationId, attachment: !!attachment, signal: cancel.signal }).catch((e) => (console.warn("Kally comprovação:", e), null));
          } else if (conversationId && pendingProbe && quizResult) await expireOpen(conversationId).catch(() => undefined);
          // "vlw, entendi tudo: …" é papo para o roteador, mas numa conversa de estudo é uma afirmação de entendimento.
          const claimInStudy = claims && !!anchor;
          let copiedClaim = false;
          if (conversationId && theme && !grill && (!casual || claimInStudy)) {
            const known = pendingProbe && answeringProbe ? { id: pendingProbe.topic.id, title: pendingProbe.topic.title } : await db.kallyLearningTopic.findUnique({ where: { environmentId_userId_key: { environmentId: who.environmentId, userId: who.userId, key: topicKey(theme) } }, select: { id: true, title: true } }).catch(() => null);
            const recent = [...history.slice(-4).map((m) => `${m.role === "user" ? "Pessoa" : "Kally"}: ${m.content.slice(0, 1_500)}`), `Pessoa: ${message}`].join("\n\n");
            // O raciocínio que a pessoa mostrou sem ser perguntada (conta, "acho que…") é conferido antes de responder:
            // o erro, a concepção e o pré-requisito entram na estratégia desta resposta (não é evidência de domínio).
            let workMis: { id: string; label: string } | null = null;
            if (!answeringProbe && !quizResult && message.length >= 15 && SHOWS_WORK.test(message)) {
              send({ status: "Conferindo o seu raciocínio antes de comentar.", step: "conferindo-raciocinio" });
              work = await diagnoseWork({ topic: theme, message, recent, signal: cancel.signal }).catch(() => null);
              if (work && work.verdict !== "certo") {
                const row = known ?? (await resolveTopic(who, theme, conversationId).catch(() => null))?.topic ?? null;
                if (row) workMis = await noteWork(who, row.id, row.title, work, message, conversationId).catch((e) => (console.warn("Kally raciocínio:", e), null));
              }
            }
            copiedClaim = claims && copiedShare(message, history.filter((m) => m.role === "assistant").map((m) => m.content)) >= 0.35;
            const facts = known ? await gateFacts(who, conversationId, known.id).catch(() => null) : null;
            const mis: { id: string; label: string; status?: string } | null = workMis ?? (known ? await activeMisconception(known.id).catch(() => null) : null);
            const state = (proofOutcome?.kind === "tentativa" ? proofOutcome.state : null) ?? facts?.state ?? null;
            const stillOpen = await openProbe(conversationId).catch(() => null);
            const answered = proofOutcome?.kind === "tentativa" && proofOutcome.grade ? (proofOutcome.independence === "reproduzida" ? "reproduzida" : proofOutcome.grade.verdict) : null;
            gateDecision = shouldProbe({
              kind: (casual && claimInStudy) || quizResult ? "continuacao" : understanding.kind,
              casual: casual && !claimInStudy,
              topic: theme,
              state,
              explanationsSinceEvidence: (facts?.sinceEvidence ?? 0) + (studying ? 1 : 0),
              turnsSinceProbe: facts?.turnsSinceProbe ?? Infinity,
              probesToday: facts?.probesToday ?? 0,
              declinedRecently: (facts?.declinedRecently ?? false) || proofOutcome?.kind === "recusa",
              declinedOnce: facts?.declinedOnce ?? false,
              asksTest: ASKS_TEST.test(message),
              openProbe: !!stillOpen,
              interactiveRecent: recentInteractive(history),
              dueReview: facts?.dueReview ?? false,
              misconception: workMis ? workMis.label : mis?.status === "hipotese" ? mis.label : null,
              quizTurn: !quizResult && (understanding.kind === "prova" || /\b(quiz|simulado)\b/i.test(message)),
              claimsUnderstanding: claims || copiedClaim,
              // Quiz todo certo também é impulso: a próxima pergunta, aberta, mede o que o quiz não mede.
              justAnswered: answered ?? (quizResult && quizResult.total > 0 && quizResult.correct === quizResult.total ? "certo" : null),
              workError: work && work.verdict !== "certo" ? work.kind : null,
            });
            pedagogy = choosePedagogy({
              kind: understanding.kind,
              state,
              attempt: proofOutcome?.kind === "tentativa" && proofOutcome.grade ? { grade: proofOutcome.grade, independence: proofOutcome.independence, probeKind: proofOutcome.probe.kind as never, expected: proofOutcome.probe.expected, attemptNumber: proofOutcome.attemptNumber, copied: proofOutcome.copied } : null,
              hint: proofOutcome?.kind === "pista" ? { question: proofOutcome.probe.question, expected: proofOutcome.probe.expected, hints: proofOutcome.hints } : null,
              misconception: mis?.label ?? null,
              weakPrerequisite: known ? await weakPrerequisite(known.id).catch(() => null) : null,
              recentErrors: proofOutcome?.kind === "tentativa" ? proofOutcome.recentErrors : 0,
              relatedForPractice: known && (understanding.kind === "prova" || understanding.kind === "conta") ? await relatedPracticed(known.id).catch(() => []) : [],
              topic: theme,
              work,
              claims,
              copied: copiedClaim,
            });
            if (gateDecision.probe) {
              const topicRow = known ?? (await resolveTopic(who, theme, conversationId).catch(() => null))?.topic ?? null;
              if (topicRow) {
                probePromise = createProbe({ who, conversationId, topicId: topicRow.id, topicTitle: topicRow.title, kind: gateDecision.probe, recent, state, misconception: gateDecision.probe === "diagnostico" ? mis : null, signal: cancel.signal }).catch((e) => (console.warn("Kally sonda:", e), null));
              }
            }
          }
          const proofNote = [
            pedagogy ? `ESTRATÉGIA DE ENSINO DESTA RESPOSTA (${pedagogy.strategy}):\n${pedagogy.lines.join("\n")}` : null,
            quizResult ? "Resultado de quiz de múltipla escolha: confirme o placar e comente os erros, se houver, mas não diga que ela domina o assunto nem elogie além do placar (quiz mede reconhecer, não explicar nem aplicar)." : null,
            proofOutcome?.kind === "recusa" ? "A pessoa preferiu não responder à pergunta de verificação agora: tudo bem, não insista nem comente a recusa; siga com o que ela pediu." : null,
            probePromise ? "Não termine com pergunta, exercício, desafio, oferta nem quiz, e não proponha o próximo passo: o app acrescenta uma pergunta de verificação curta logo depois da sua resposta." : null,
            probePromise && ASKS_TEST.test(message) ? "A pessoa pediu para ser testada: responda em uma ou duas frases, sem explicar o conteúdo (a pergunta vem logo depois)." : null,
          ].filter(Boolean).join("\n") || null;
          // Turno de tutoria: há estratégia de ensino e a mensagem responde à Kally (tentativa, pista, quiz, raciocínio
          // mostrado ou continuação), não pede uma explicação nova. A estratégia sai do guia e vai para o fim do prompt.
          const tutoringTurn = !!pedagogy && !!proofNote && ((!!proofOutcome && proofOutcome.kind !== "recusa") || !!quizResult || !!work || understanding.kind === "continuacao");
          const learning = await learningContext(who, { message, theme, studying, lastAssistant: history.filter((m) => m.role === "assistant").at(-1)?.content ?? null }).catch(() => ({ guide: null, block: null }));
          progressCard = learning.block;
          // Contra excesso: escolhas ou quiz nas duas últimas respostas → não repetir agora, a menos que ela peça.
          const interactiveNote = recentInteractive(history) && understanding.kind !== "prova" ? "Recursos interativos: houve escolhas ou quiz há pouco nesta conversa; nesta resposta, não use bloco ```escolhas nem ```quiz, a menos que a pessoa peça." : null;
          const guide = [interpretation ? interpretationGuide(interpretation) : null, referentGuide(understanding) || null, learning.guide, tutoringTurn ? null : proofNote, interactiveNote, resumedNote(savedHistory.at(-1)?.createdAt), exam ? examGuide(exam, asksVerdict(message)) : null].filter(Boolean).join("\n") || null;
          const spec = competence ? COMPETENCES[competence] : null;
          const competenceArgs = spec
            ? { competence: spec, examples, canDraft, tutoring: tutoringTurn ? proofNote : null, depth: tutoringTurn && !bigPost ? ("breve" as const) : bigPost ? ("aprofundada" as const) : shortMaterial ? ("breve" as const) : interpretation?.profundidade ?? (BRIEF.test(message) ? ("breve" as const) : undefined), thinMaterial, environmentName: access.environment.name, categories, history, message, posts, web, attachment, reviewText: review?.text ?? null, guide, documents, userName: me?.displayName, general }
            : null;
          // Memória da pessoa (só os itens ligados a esta mensagem) logo depois das regras do sistema.
          // Memória logo antes da pergunta (e não no começo): o começo do prompt e o histórico ficam iguais entre pedidos,
          // e o modelo os reaproveita sem reler.
          // Regras gerais (skill kally-base: papel/tom/formato pedidos, sem bajulação, personalização), o perfil da pessoa
          // ("Como a Kally te conhece") e a memória dela entram juntos, logo antes da pergunta.
          // Skill do pedido (skills.ts: uma por vez, escolhida pelo pedido), depois das regras gerais.
          skillName = pickSkill({ message, kind: understanding.kind, competence, grill });
          const personal = [baseRules(), skillName ? skillBlock(skillName) : "", profile ? profileBlock(profile) : "", memories.length ? memoryBlock(memories) : ""].filter(Boolean).join("\n\n");
          const withMemory = (p: AiMessage[]): AiMessage[] => {
            if (!personal) return p;
            const at = p.map((m) => m.role).lastIndexOf("user");
            const cut = at < 0 ? p.length : at;
            return [...p.slice(0, cut), { role: "system", content: personal }, ...p.slice(cut)];
          };
          const promptWith = (w: WebResult[]) =>
            withMemory(competenceArgs
              ? buildCompetencePrompt({ ...competenceArgs, web: w })
              : buildPrompt({ mode, environmentName: access.environment.name, categories, history, message, posts, web: w, attachment, reviewText: review?.text ?? null, guide, toneExamples: !pipeline || casual, documents, userName: me?.displayName, general }));
          // Kally 1.5: versão reduzida das fontes (localSources), para o prompt ficar leve. Remota: todas.
          const reducedWeb = localSources(web);
          const grillPrompt: AiMessage[] | null = grill
            ? [
                { role: "system", content: ["Você é a Kally, assistente de estudos do Minha Mente. Responda em português do Brasil, com naturalidade.", skillInstructions("grill-me") ?? ""].join("\n") },
                ...history.slice(-12).map((m) => ({ role: (m.role === "assistant" ? "assistant" : "user") as "assistant" | "user", content: m.content })),
                { role: "user", content: message },
              ]
            : null;
          const prompt = grillPrompt ?? promptWith(reducedWeb);
          const fullPrompt = grillPrompt ?? (reducedWeb.length === web.length && reducedWeb.every((w, i) => w.snippet === web[i].snippet) ? prompt : promptWith(web));
          {
            const remote = t.route.target !== "local";
            const used = remote ? fullPrompt : prompt;
            traceInput = {
              mode, competence, kind: understanding.kind, route: t.route.target, model: null, skill: skillName, grill,
              history,
              historyUsed: Math.max(0, used.filter((m) => m.role !== "system").length - 1),
              posts: grill ? [] : posts.map((p) => ({ title: p.title, kind: p.kind, score: p.score })),
              postsFound: grill ? 0 : found.length,
              documents: grill ? [] : documents.map((d) => ({ title: d.title, text: d.text })),
              web: grill ? [] : web,
              webUsed: grill ? 0 : remote ? web.length : reducedWeb.length,
              memories: grill ? [] : memories.map((m) => ({ text: m.text })),
              examples: grill || !competenceArgs ? [] : examples.map((e) => ({ id: e.id })),
              guide: grill
                ? []
                : [
                    { name: "interpretacao", text: interpretation ? interpretationGuide(interpretation) : null },
                    { name: "referencia", text: referentGuide(understanding) || null },
                    { name: "aprendizagem", text: learning.guide },
                    { name: "estrategia", text: proofNote },
                    { name: "interativos", text: interactiveNote },
                    { name: "prova", text: exam ? examGuide(exam, asksVerdict(message)) : null },
                  ],
              rules: grill
                ? [{ name: "sabatina", text: used[0]?.content ?? "" }]
                : [{ name: "base", text: baseRules() }, { name: "skill", text: skillName ? skillBlock(skillName) : "" }, { name: "perfil", text: profile ? profileBlock(profile) : "" }],
              attachmentChars: grill ? 0 : (attachment?.text.length ?? 0),
              message,
              prompt: used.map((m) => ({ role: m.role, content: m.content })),
              proof: null,
            };
          }
          t.modelName = lightConfig().model || remoteConfig().model;
          // Modo dev e pipeline do administrador: diz qual modelo responde e mostra as medições.
          // Servidor de testes (KALLY_EVAL=1): as métricas vão para qualquer conta.
          // Em produção, KALLY_EVAL_AMBIENTES (slugs separados por vírgula) liga as métricas só nos ambientes da simulação.
          const evalEnvironment = process.env.KALLY_EVAL === "1" || (process.env.KALLY_EVAL_AMBIENTES ?? "").split(",").map((x) => x.trim()).includes(access.environment.slug);
          const showStats = !!dev || (!!pipeline && platformAdmin) || evalEnvironment;
          // Nome do modelo que vai responder no caminho "local": a Kally 1.5, ou a 32 quando a 1.5 está fora.
          const localName = devLight === "only" || lightServes() ? lightConfig().model : remoteConfig().model;
          // Programação e contas: o remoto é o Kally Coding (DeepSeek), se estiver disponível; o resto fica no principal.
          // Medido em 15/11 (20 contas difíceis, 3 vezes cada): DeepSeek 60/60 em 5 s; o principal 52/60 (8 sem resposta) em 19 s.
          // Estudo também vai ao DeepSeek (desliga com KALLY_STUDY_VIA_CODING=0) (bancada da T-008, 10/12/2026: com o mesmo código,
          // clareza +1,5 e adaptação +1,1 sobre o gpt-oss-120b). Respeita o teto do Kally Coding; passou dele, volta ao principal.
          const studyViaCoding = process.env.KALLY_STUDY_VIA_CODING !== "0" && studying && !casual;
          // A professora (tutor.ts): nas respostas de estudo, o modelo mais capaz, dentro do limite do mês da pessoa.
          // O seguimento no assunto da conversa também é dela, mesmo quando o interpretador falha: sem trocar de modelo no meio da aula.
          if ((studying || (!!anchor && theme === anchor.title)) && !casual && !grill && !dev && chosen === "auto") {
            const tutor = await pickTutor(userId);
            t.tutor = tutor.model;
            if (tutor.model) t.route = { target: "remote", reason: `professora: ${tutor.model.label}` };
            else if (tutor.reason) t.route = { ...t.route, reason: `${t.route.reason}; sem a professora: ${tutor.reason}` };
          }
          const codingTurn = !t.lpfApplied && t.route.target === "remote" && (asksForCode(message) || asksForMath(message) || studyViaCoding) && codingServes();
          // O modelo que deveria responder (para o LPF aprender com quedas e acertos).
          t.intended = t.tutor ? t.tutor.id : t.route.target === "remote" ? (t.lpfApplied && t.lpf ? t.lpf.model.id : codingTurn ? codingConfig().model : remoteConfig().model) : lightServes() ? lightConfig().model : null;
          if (showStats) send({ model: t.tutor ? t.tutor.id : t.route.target === "remote" ? (codingTurn ? codingConfig().model : remoteConfig().model) : localName, backend: codingTurn ? "coding" : t.route.target });
          generationStarted = Date.now();
          // Com 800, o código pedido pelo Rafael e a conta da Sônia saíram cortados no meio (simulação, rodada 1). O modelo
          // para sozinho quando termina; só respostas longas usam o teto.
          // Tetos de 8 de novembro (pedido do dono do projeto): conversa 1.400 → 2.048, papo casual 320 → 480, competências
          // +35 a 45%. Nas provas locais nenhuma resposta chegou perto do teto (máximo de 260 tokens de 1.400): as respostas
          // curtas vinham das regras de estilo, não do corte. O teto só pesa em pedidos longos (planos, código, textos), e
          // prompt + resposta continuam dentro do contexto de 8.192.
          const maxTokens = spec ? spec.maxTokens : casual ? 480 : 2_048;
          // Conversa comum a 0,2 (era 0,45): na simulação, perguntas sobre o ambiente ganhavam interpretações que não
          // estão no material e variavam de uma execução para outra. Ideia e competências mantêm a temperatura delas.
          const temperature = spec ? spec.temperatura : mode === "ideia" ? 0.6 : 0.2;
          // KALLY_TIMEOUT_MS: prazo até o 1º texto no caminho da Kally 1.5 (padrão 180 s).
          const extra = { timeoutMs: Number(process.env.KALLY_TIMEOUT_MS) || 180_000, ...(devLight ? { light: devLight } : {}) };
          // Rótulos internos ([P1], "material fornecido") saem da resposta antes de chegar à pessoa (clean.ts).
          // Marcadores de fonte (Tarefa 4): o rótulo citado ([D1]) vira o número da fonte na lista (⟦n⟧), que o app desenha.
          const cleaner = createAnswerCleaner(citationsEnabled() ? citationMap(posts, web, documents) : undefined);
          const emit = (text: string) => {
            if (!text) return;
            t.answer += text;
            send({ text });
          };
          await generateAnswer(t, { send, emit, cleaner, cancel, message, ownWords, mode, competence, casual, effort, plan, essential, prompt, fullPrompt, competenceArgs, withMemory, examples, web, canDraft, shortMaterial, bigPost, temperature, maxTokens, extra, codingTurn, dev: !!dev, devLight, grill });
          // Prova anti-cola e flashcards só funcionam no app dentro do bloco próprio (```prova, ```flashcards): se a
          // resposta veio em texto comum, a Kally refaz no formato certo uma vez (block-repair.ts). Antes do conserto de
          // contas, para a prova refeita também ter as contas conferidas.
          if (!grill && !cancel.signal.aborted) {
            const lpfRemote = t.lpfApplied && t.lpf && t.lpf.tier !== "economica" && t.route.target === "remote" ? t.lpf.model : null;
            const fixedBlock = await repairBlock({ skill: skillName, answer: t.answer, prompt: fullPrompt, target: lpfRemote ? "api" : codingTurn ? "coding" : t.route.target === "remote" ? "remote" : "local", api: lpfRemote ? { model: lpfRemote.id, reasoning: lpfRemote.reasoning } : undefined, signal: cancel.signal, send });
            if (fixedBlock.tried) blockReport = { tried: true, repaired: fixedBlock.repaired };
            t.answer = fixedBlock.answer;
          }
          // Questões montadas pela Kally (```quiz): cada "= conta" é calculada à parte e conferida com a alternativa marcada
          // (quiz-check.ts). Divergência: a Kally refaz as questões (com raciocínio) antes de a pessoa responder, e o texto
          // na tela é trocado pelo corrigido.
          if (/```(quiz|prova)/.test(t.answer) && !cancel.signal.aborted) {
            // Com o LPF valendo, o conserto usa o mesmo modelo que escreveu as questões.
            const lpfRemote = t.lpfApplied && t.lpf && t.lpf.tier !== "economica" && t.route.target === "remote" ? t.lpf.model : null;
            const repaired = await repairQuizzes({ answer: t.answer, prompt: fullPrompt, target: lpfRemote ? "api" : codingTurn ? "coding" : t.route.target === "remote" ? "remote" : "local", api: lpfRemote ? { model: lpfRemote.id, reasoning: lpfRemote.reasoning } : undefined, signal: cancel.signal, send });
            t.answer = repaired.answer;
            quizReport = repaired.report;
          }
          // Blocos interativos (escolhas, progresso) fora do contrato viram texto comum antes de a resposta ficar pronta.
          if (/```(escolhas|progresso)/.test(t.answer) && !cancel.signal.aborted) {
            const blocks = normalizeBlocks(t.answer);
            if (blocks.fixed) {
              t.answer = blocks.text;
              send({ replace: t.answer });
            }
          }
          // Verificador da própria resposta (verify.ts): confere se atende o pedido (partes, restrições, fontes, contas,
          // "não sei") e troca só as frases que não passam. Roda depois de a resposta aparecer; a tela recebe a versão
          // corrigida com um aviso curto. Com KALLY_VERIFY=registro, só anota.
          const vMode = verifyMode();
          const usedMaterial = [
            ...posts.map((p, i) => `[P${i + 1}] ${p.title}: ${p.excerpt}`),
            ...documents.map((d, i) => `[D${i + 1}] "${d.title}"${d.label && d.label !== "texto" ? ` (${d.label})` : ""}: ${d.text}`),
            ...web.map((w, i) => `[W${i + 1}] ${w.title} (${w.url}): ${w.snippet}`),
            ...(attachment ? [`[Anexo] ${attachment.text.slice(0, 6_000)}`] : []),
            // Correções que a pessoa já fez: o verificador também confere contra elas.
            ...memories.filter((m) => m.kind === "correcao").map((m, i) => `[Correção ${i + 1} da pessoa] ${m.text}`),
          ].join("\n\n");
          // Turno de tutoria sem o verificador (T-008): ~24 s por turno com o deepseek e troca em só 19 de 76 respostas; a
          // tutoria é curta e a correção do que a pessoa escreveu já veio do corretor (assess.ts).
          // Com a professora também não: o verificador é a Kally 32, um modelo bem mais fraco corrigindo um mais forte.
          if (vMode !== "desligado" && !tutoringTurn && !t.tutor && !grill && remoteConfig().enabled && !cancel.signal.aborted && worthVerifying({ casual, kind: understanding.kind, post: competence === "post", answerChars: t.answer.length, materialChars: usedMaterial.length })) {
            send({ status: "Conferindo se a resposta atende o que você pediu.", step: "conferindo" });
            const lpfRemote = t.lpfApplied && t.lpf && t.lpf.tier !== "economica" ? t.lpf.model : null;
            verifyReport = await verifyAnswer({
              message,
              facts: `tipo ${understanding.kind}; esforço ${plan.effort}${BRIEF.test(message) ? "; pediu resposta curta" : ""}${competence ? `; competência ${competence}` : ""}`,
              material: usedMaterial,
              answer: t.answer,
              target: lpfRemote ? { target: "api", api: { model: lpfRemote.id, reasoning: lpfRemote.reasoning } } : { target: "remote" },
              signal: cancel.signal,
            });
            if (vMode === "ligado" && !cancel.signal.aborted && verifyReport.problems.length) {
              const fixed = applyFixes(t.answer, verifyReport.problems);
              verifyReport.applied = fixed.applied;
              if (fixed.applied) {
                t.answer = fixed.text;
                send({ replace: t.answer });
              }
            }
            // Aviso sobre a premissa do pedido (bajulação por omissão): entra no começo da resposta, em destaque.
            if (vMode === "ligado" && verifyReport.warning && !cancel.signal.aborted) {
              t.answer = `> **Antes de começar:** ${verifyReport.warning}\n\n${t.answer}`;
              send({ replace: t.answer });
            }
            if (vMode === "ligado" && verifyReport.missing && !cancel.signal.aborted) {
              const note = `

*Conferi a resposta e faltou cobrir: ${verifyReport.missing.replace(/\.$/, "")}. Quer que eu complete?*`;
              t.answer += note;
              send({ text: note });
            }
            send({ status: verifyReport.applied ? `Conferi e corrigi ${verifyReport.applied === 1 ? "um trecho" : `${verifyReport.applied} trechos`}.` : "", step: "conferido" });
            // O app mostra a linha "Conferi a resposta com as fontes" (ou "…e corrigi N trechos") embaixo da resposta.
            if (vMode === "ligado" && !verifyReport.error) send({ verified: { applied: verifyReport.applied, sources: usedMaterial.length > 0 } });
          }
          // Trava contra elogio sem mérito (pedagogy.ts): resposta repetida ou "entendi" sem prova não abre com "Perfeito".
          {
            const honest = stripUnearnedPraise(t.answer, pedagogy?.strategy);
            if (honest !== t.answer && !cancel.signal.aborted) {
              t.answer = honest;
              send({ replace: t.answer });
            }
          }
          // Pergunta de verificação (gate.ts): gerada em paralelo com a resposta; entra no fim, com o convite a recusar.
          if (probePromise && !cancel.signal.aborted && t.answer.trim()) {
            const made = await probePromise;
            if (made && !cancel.signal.aborted) {
              t.answer += made.text;
              send({ text: made.text });
              probeMade = { kind: made.kind };
            }
          }
          // Sabatina: a pergunta nova vira sonda (esperado escrito antes da resposta), e a resposta da pessoa vira
          // evidência no próximo turno. Em segundo plano: a pessoa não espera por isso.
          // O assunto vem do app (/grill <assunto>); sem ele, o assunto entendido da mensagem.
          const grillTema = grill ? String((body.grill as { tema?: unknown }).tema ?? "").trim().slice(0, 120) || theme : null;
          if (grill && conversationId && grillTema && t.answer.trim() && !cancel.signal.aborted) {
            const question = lastQuestion(t.answer);
            if (question) {
              const recent = [...history.slice(-4).map((m) => `${m.role === "user" ? "Pessoa" : "Kally"}: ${m.content.slice(0, 1_200)}`), `Pessoa: ${message}`, `Kally: ${t.answer.slice(0, 1_500)}`].join("\n\n");
              const state = proofOutcome?.kind === "tentativa" ? proofOutcome.state : null;
              probeMade = { kind: "sabatina" };
              void (async () => {
                const topicRow = pendingProbe && answeringProbe ? { id: pendingProbe.topic.id, title: pendingProbe.topic.title } : (await resolveTopic(who, grillTema, conversationId))?.topic ?? null;
                if (topicRow) await recordGrillQuestion({ who, conversationId, topicId: topicRow.id, topicTitle: topicRow.title, question, recent, state });
              })().catch((e) => console.warn("Kally sabatina:", e));
            }
          }
          // Fora da sabatina: quando a própria Kally termina um ensino com uma pergunta ou um exercício (e o app não
          // acrescentou sonda), a pergunta também vira sonda, com o esperado escrito antes da resposta da pessoa. Na
          // bancada de 10/12, quem sabia resolvia os desafios que a Kally propunha e nada disso contava.
          else if (!grill && !probeMade && conversationId && theme && gateDecision && !casual && t.answer.trim() && !cancel.signal.aborted && !/```(quiz|escolhas)/.test(t.answer)) {
            const question = lastQuestion(t.answer);
            if (question && !OFFER.test(question)) {
              const recent = [...history.slice(-4).map((m) => `${m.role === "user" ? "Pessoa" : "Kally"}: ${m.content.slice(0, 1_200)}`), `Pessoa: ${message}`, `Kally: ${t.answer.slice(0, 1_500)}`].join("\n\n");
              const state = proofOutcome?.kind === "tentativa" ? proofOutcome.state : null;
              probeMade = { kind: "pergunta-da-kally" };
              const topicTitle = theme;
              // Esperada (não em segundo plano): a resposta da pessoa chega em segundos e precisa achar esta pergunta
              // aberta, não a anterior (na bancada, a resposta ao desafio novo era corrigida contra a pergunta velha).
              await (async () => {
                const topicRow = pendingProbe && answeringProbe ? { id: pendingProbe.topic.id, title: pendingProbe.topic.title } : (await resolveTopic(who, topicTitle, conversationId))?.topic ?? null;
                if (topicRow) await recordGrillQuestion({ who, conversationId, topicId: topicRow.id, topicTitle: topicRow.title, question, recent, state });
              })().catch((e) => console.warn("Kally pergunta da Kally:", e));
            }
          }
          if (showStats && (proofOutcome || gateDecision || pedagogy)) {
            send({ proof: { reply: proofOutcome?.kind ?? null, verdict: proofOutcome?.kind === "tentativa" ? (proofOutcome.grade?.verdict ?? null) : null, independence: proofOutcome?.kind === "tentativa" ? proofOutcome.independence : null, misconception: proofOutcome?.kind === "tentativa" ? (proofOutcome.grade?.misconception || null) : null, strategy: pedagogy?.strategy ?? null, gate: gateDecision?.reason ?? null, probe: probeMade?.kind ?? null } });
          }
          // Pedido de progresso: o cartão vem dos dados do banco, montado pelo servidor (o modelo não inventa números).
          if (progressCard && !cancel.signal.aborted) {
            t.answer += `

${progressCard}`;
            send({ text: `

${progressCard}` });
          }
          generationEnded = Date.now();
          // Fontes do post: a lista final mostra só as que o texto citou.
          if (postWeb.length) {
            const cited = citedSources(postWeb, t.answer);
            web = web.filter((w) => !postWeb.includes(w) || cited.includes(w));
            sources = toSources(posts, web, documents);
            send({ sources });
          }
          if (showStats) {
            const seconds = (ms: number) => Math.round(ms / 100) / 10;
            const report = {
              ...(t.stats ?? { model: t.modelName }),
              backend: { target: t.route.target, reason: t.route.reason, fallback: t.remoteFallback },
              ...(sourceHunt ? { sources: sourceHunt } : {}),
              ...(t.postReview ? { postReview: t.postReview } : {}),
              firstTextSeconds: t.firstText ? seconds(t.firstText - generationStarted) : null,
              wallSeconds: seconds(generationEnded - generationStarted),
              ...(evalEnvironment
                ? { retrieval: { mode, competence, casual, scope: general ? "geral" : "ambiente", skippedMemory: skipMemory, posts: posts.length, documents: documents.length, top: found.slice(0, 4).map((p) => `${p.title.slice(0, 32)} ${p.score.toFixed(2)}`), seconds: seconds(retrievalMs) } }
                : {}),
              ...(pipeline
                ? {
                    pipeline: {
                      interpreted: !!interpreterReport,
                      competence,
                      interpreterSeconds: interpreterReport ? seconds(interpreterReport.ms) : 0,
                      firstTextTotalSeconds: t.firstText ? seconds(t.firstText - startedAt) : null,
                      totalSeconds: seconds(generationEnded - startedAt),
                    },
                  }
                : {}),
            };
            if (dev) console.info("Kally dev:", JSON.stringify(report));
            send({ stats: report });
          }
        }
        // Conversa salva: a explicação ou a dúvida entram no progresso de estudo (sem modelo; o domínio só vem de quiz).
        if (conversationId && t.answer && theme && !quizResult) {
          const save = understanding.kind === "esclarecimento" ? recordDoubt(who, theme, message, conversationId) : studying && understanding.kind !== "prova" ? recordExplanation(who, theme, conversationId) : null;
          folderQuestion = (await save?.catch((e) => (console.warn("Kally aprendizagem:", e), null))) ?? folderQuestion;
        }
        // Tópico novo numa conversa sem pasta (e sem "agora não"): o app mostra o cartão para guardar na pasta.
        if (conversationId && conversation && folderQuestion && t.answer && !cancel.signal.aborted) {
          const folderPrompt = await folderPromptFor({ environmentId: access.environment.id, userId, canCreate: access.permissions.manageContent, conversation, question: folderQuestion }).catch(() => null);
          if (folderPrompt) send({ folderPrompt });
        }
        // Conversa salva: o que a mensagem traz de duradouro sobre a pessoa vai para a memória (aviso na tela).
        // A extração segue em segundo plano: se acabar em até 6 s, a tela avisa; senão guarda sem segurar o fim.
        if (conversationId && t.answer) {
          // Correção da pessoa à resposta anterior (Tarefa 4): vira memória dela do tipo "correcao" e entra nas próximas
          // respostas sobre o assunto (memoryBlock).
          const lastAnswer = history.filter((m) => m.role === "assistant").at(-1)?.content ?? null;
          const remembering = Promise.all([
            rememberFrom({ environmentId: access.environment.id, userId, message: raw, conversationId, timeoutMs: 45_000 }),
            learnCorrection({ environmentId: access.environment.id, userId, message: raw, lastAnswer, conversationId, timeoutMs: 45_000 }).then((fixes) => fixes.map((f) => `Correção anotada — ${f}`)),
          ]).then(([items, fixes]) => [...fixes, ...items]);
          const remembered = await Promise.race([remembering, new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 6_000))]);
          if (remembered.length) send({ remembered });
        }
        // Pedido maior numa conversa temporária: a Kally oferece salvar (o app pergunta; nada é salvo sem o sim).
        if (!conversationId && !casual && t.answer.length >= 1_200 && (competence || mode !== "chat" || t.answer.length >= 2_500)) send({ offerSave: true });
        send({ done: true });
      } catch (cause) {
        failed = cancel.signal.aborted ? "cancelada por quem perguntou" : cause instanceof Error ? cause.message : String(cause);
        if (!cancel.signal.aborted) {
          console.error("Kally:", failed);
          registrarFalha("/api/mobile/env/[env]/kally", cause);
        }
        send({ error: cause instanceof AiError ? cause.message : "A resposta foi interrompida. Tente novamente." });
      } finally {
        // Só conversas salvas guardam a resposta (mesmo parcial).
        if (conversationId && t.answer.trim()) await addMessage(conversationId, "assistant", latexToText(t.answer.trim()), sources).catch(() => undefined);
        if (conversationId) markDone(conversationId);
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // já fechado pelo cancelamento
        }
        const memory = sampler.stop();
        // O que o pedido ensinou ao LPF: o modelo que deveria responder caiu (falha) ou o que respondeu deu conta.
        if (t.lpf && !cancel.signal.aborted) {
          const used = t.stats?.model || t.modelName;
          const fixedQuiz = !!quizReport && quizReport.problems > 0;
          if (t.intended && t.remoteFallback && t.intended !== used) recordOutcome(t.intended, t.lpf.cls, { ok: false });
          if (used) recordOutcome(used, t.lpf.cls, { ok: !failed && !!t.answer.trim() && !fixedQuiz, ms: t.firstText ? t.firstText - startedAt : undefined, outputTokens: t.stats?.outputTokens });
        }
        if (traceInput && conversationId && !failed) {
          const proofTrace = { work: work ? `${work.verdict}/${work.kind}${work.prerequisite ? ` pré: ${work.prerequisite}` : ""}${work.misconception ? ` conc: ${work.misconception}` : ""}` : null, topic: theme, reply: proofOutcome?.kind ?? null, verdict: proofOutcome?.kind === "tentativa" ? (proofOutcome.grade?.verdict ?? null) : null, independence: proofOutcome?.kind === "tentativa" ? proofOutcome.independence : null, strategy: pedagogy?.strategy ?? null, gate: gateDecision?.reason ?? null, probe: probeMade?.kind ?? null };
          void saveTrace({ environmentId: who.environmentId, userId: who.userId, conversationId, trace: { ...traceInput, model: t.stats?.model || t.modelName || null, proof: proofTrace } });
        }
        void (async () =>
          logPerf({
            route: "app",
            // skill do pedido (Tarefa 3) e o modo sabatina
            skill: skillName,
            grill,
            pipeline: !!pipeline,
            dev: !!dev,
            mode,
            competence,
            interpreted: interpretation?.competencia ?? null,
            examples: examples.map((e) => e.id),
            examplesMs: exampleSelection?.ms ?? null,
            examplesBy: exampleSelection?.by ?? null,
            canDraft,
            // origem dos trechos usados (sem o texto): base e documento
            documents: documents.map((d) => ({ scope: d.scope, id: d.documentId, label: d.label, score: Math.round(d.score * 1000) / 1000 })),
            documentsMs: documentSearch?.ms ?? null,
            thinMaterial,
            casual,
            skipMemory,
            messageChars: message.length,
            historyMessages: history.length,
            retrieved: posts.length,
            web: web.length,
            retrievalMs,
            interpreter: interpreterReport,
            // roteamento: onde respondeu, por quê e, se caiu para o local, o motivo (sem conteúdo do pedido)
            backend: { target: t.route.target, reason: t.route.reason, choice, fallback: t.remoteFallback },
            // LPF: classe, camada, escolha e candidatos (aplicado ou só sombra) e quando a camada externa entraria
            lpf: t.lpf
              ? { applied: t.lpfApplied, cls: t.lpf.cls, tier: t.lpf.tier, role: t.lpf.role, model: t.lpf.model.id, reason: t.lpf.reason, intended: t.intended, external: t.lpf.external, candidates: t.lpf.candidates.map((c) => ({ ...c, usdPerSuccess: Math.round(c.usdPerSuccess * 1e6) / 1e6 })) }
              : null,
            understanding: { certainty: fast.certainty, kind: understanding.kind, interpreted: understanding.interpreted, reason: understanding.reason, referent: !!understanding.referent },
            plan: { effort: plan.effort, think: plan.think, reason: plan.reason },
            // comprovação: o que a mensagem fez com a sonda aberta, a correção (sem o texto), a estratégia e a sonda nova
            proof: { reply: proofOutcome?.kind ?? null, verdict: proofOutcome?.kind === "tentativa" ? (proofOutcome.grade?.verdict ?? null) : null, independence: proofOutcome?.kind === "tentativa" ? proofOutcome.independence : null, gradeMs: proofOutcome?.kind === "tentativa" ? (proofOutcome.grade?.ms ?? null) : null, strategy: pedagogy?.strategy ?? null, gate: gateDecision?.reason ?? null, probe: probeMade?.kind ?? null },
            // fontes do post (quantas páginas e sites, sem o texto) e revisão de fidelidade
            postSources: sourceHunt,
            effort,
            deep: t.deepReport,
            continuations: t.continuations,
            answerSources: answerHunt,
            // Só contagens e tempo (o registro não guarda o texto das mensagens).
            essential: essential ? { by: essential.by, ms: essential.ms, words: essential.before, kept: essential.after } : null,
            postReview: t.postReview,
            quizCheck: quizReport,
            blockFix: blockReport,
            // verificador: quantas frases conferiu, problemas por critério, trocas aplicadas, o que faltou (sem o texto)
            verify: verifyReport
              ? { ok: verifyReport.ok, checked: verifyReport.checked, applied: verifyReport.applied, missing: !!verifyReport.missing, warning: !!verifyReport.warning, ms: verifyReport.ms, error: verifyReport.error ?? null, problems: verifyReport.problems.map((p) => p.criterio) }
              : null,
            executor: t.modelName
              ? {
                  // O modelo que gerou de fato.
                  model: t.stats?.model || t.modelName,
                  promptTokens: t.stats?.promptTokens ?? null,
                  promptSeconds: t.stats?.promptSeconds ?? null,
                  outputTokens: t.stats?.outputTokens ?? null,
                  tokensPerSecond: t.stats?.tokensPerSecond ?? null,
                  generationMs: generationEnded ? generationEnded - generationStarted : null,
                }
              : null,
            // tempo percebido: do pedido chegar ao primeiro texto e ao fim da resposta
            firstTextMs: t.firstText ? t.firstText - startedAt : null,
            totalMs: (generationEnded || Date.now()) - startedAt,
            minFreeRamGB: memory.minFreeRamGB,
            peakVramMiB: memory.peakVramMiB,
            error: failed,
          }))();
      }
    },
  });

  return eventStreamResponse(stream);
}

export { preflight as OPTIONS } from "../../../_lib/http";
