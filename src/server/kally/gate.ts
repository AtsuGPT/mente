import type { IntentKind } from "./intent-kinds";
import type { ProbeKind } from "./assess";
import type { MasteryState } from "./mastery";

/**
 * Learning Gate (Kally inteligente, 10/12/2026): "liberdade para explorar, rigor para comprovar".
 *
 * Nada aqui bloqueia a conversa. Decide só duas coisas, sem modelo:
 *   1. se ESTA resposta termina com uma pergunta de verificação (sonda), e de que tipo;
 *   2. o que a próxima mensagem da pessoa é, quando há uma sonda em aberto: tentativa, pedido de pista, recusa ou outro
 *      assunto (a pessoa pode perguntar outra coisa à vontade; a sonda espera ou expira).
 *
 * Recusa não é incapacidade: registra que a comprovação ficou pendente e a Kally só oferece de novo depois.
 * Frequência: no máximo uma sonda a cada 3 respostas e 8 por dia; nunca em papo, relato, post, revisão ou análise.
 * Exceções ao intervalo (bancada de 10/12: a sonda quase nunca aparecia e quem sabia não conseguia comprovar): quem
 * acabou de acertar ou repetiu a explicação segue sendo perguntado (está no ritmo de responder); quem diz "entendi" ou
 * "já sei" é perguntado depois da primeira explicação; quem mostrou uma conta ou afirmação errada é perguntado de novo.
 */

export type GateInput = {
  kind: IntentKind;
  casual: boolean;
  topic: string | null;
  state: MasteryState | null;
  /** explicações do assunto desde a última evidência (ou desde o começo) */
  explanationsSinceEvidence: number;
  /** respostas da Kally nesta conversa desde a última sonda oferecida (Infinity se nunca) */
  turnsSinceProbe: number;
  probesToday: number;
  /** recusou uma sonda deste assunto nas últimas 24 h, ou duas nesta conversa */
  declinedRecently: boolean;
  /** recusou ou ignorou uma sonda nesta conversa (uma vez já basta para espaçar as próximas) */
  declinedOnce?: boolean;
  /** a pessoa pediu para ser testada */
  asksTest: boolean;
  openProbe: boolean;
  /** houve quiz ou escolhas nas duas últimas respostas */
  interactiveRecent: boolean;
  /** a revisão do assunto venceu */
  dueReview: boolean;
  /** concepção equivocada ativa do assunto (hipótese a testar) */
  misconception: string | null;
  /** a resposta desta vez vai ter um quiz (o pedido é de quiz/prova): sem sonda junto */
  quizTurn: boolean;
  /** a pessoa diz que entendeu ou que já sabe (ou repete a explicação como prova): é a hora de comprovar */
  claimsUnderstanding?: boolean;
  /** o que a pessoa acabou de fazer com a sonda anterior nesta mensagem (impulso: quem está respondendo quer seguir) */
  justAnswered?: "certo" | "parcial" | "errado" | "reproduzida" | null;
  /** o raciocínio que ela mostrou por conta própria nesta mensagem tinha erro (diagnose em assess.ts) */
  workError?: "conceito" | "aplicacao" | null;
};

export type GateDecision = { probe: ProbeKind | null; reason: string };

const STUDY_KINDS = new Set<IntentKind>(["ensino", "esclarecimento", "continuacao", "pergunta", "conta", "programacao", "depuracao"]);
const NEVER = new Set<IntentKind>(["casual", "relato", "publicacao", "revisao", "analise"]);
const MAX_PER_DAY = 8;
const MIN_GAP = 3;

/** "me testa", "quero ver se aprendi", "faz uma pergunta pra mim" */
export const ASKS_TEST = /\b(me (testa|teste|avalia|avalie|pergunta|questiona|sabatina)|quero (ver|saber) se (eu )?(aprendi|entendi|sei)|(faz|fa[cç]a|manda) (uma |umas )?pergunta|testa (meu|o meu) (conhecimento|entendimento)|ver se eu sei)\b/i;

/** "entendi", "já sei", "ficou claro", "pode avançar": afirmação de entendimento (não é evidência; é a hora de pedir uma). */
export const CLAIMS = /\b(entendi|j[aá] sei|eu sei (isso|essa)|ficou (claro|f[aá]cil)|t[aá] claro|saquei|pode avan[cç]ar|sei (de cabo a rabo|tudo)|n[aã]o tenho (mais )?d[uú]vida|acho que (j[aá] )?(sei|entendi|aprendi|domino))\b/i;

type DimKey = "compreensao" | "recuperacao" | "aplicacao" | "transferencia";

/**
 * Que tipo de sonda serve agora, pelo que já se sabe do assunto. Um acerto em lembrar ou explicar basta para passar à
 * aplicação (antes era preciso evidência forte, e a Kally ficava perguntando definição a quem já resolvia problemas);
 * com a aplicação forte, volta à dimensão que está mais perto de ficar forte, ou vai à transferência.
 */
export function nextProbeKind(state: MasteryState | null, explanations: number, misconception: string | null): ProbeKind {
  if (misconception) return "diagnostico";
  const d = state?.dims;
  const strong = (k: DimKey) => !!d && d[k].enough && (d[k].mean ?? 0) >= 0.7;
  const shown = (k: DimKey) => !!d && d[k].n > 0 && (d[k].mean ?? 0) >= 0.6;
  const tried = (k: DimKey) => !!d && d[k].n > 0;
  if (!shown("recuperacao") && !shown("compreensao") && !strong("recuperacao") && !strong("compreensao")) return explanations >= 3 || (tried("recuperacao") && !tried("compreensao")) ? "explicacao" : "recuperacao";
  if (!strong("aplicacao")) return "problema";
  if (!strong("recuperacao") && !strong("compreensao")) return (d?.recuperacao.weight ?? 0) >= (d?.compreensao.weight ?? 0) ? "recuperacao" : "explicacao";
  if (!strong("transferencia")) return "transferencia";
  return "recuperacao";
}

export function shouldProbe(g: GateInput): GateDecision {
  if (g.openProbe) return { probe: null, reason: "já há uma pergunta em aberto" };
  if (!g.topic) return { probe: null, reason: "sem assunto de estudo" };
  if (g.casual || NEVER.has(g.kind)) return { probe: null, reason: `tipo ${g.kind}` };
  if (g.quizTurn) return { probe: null, reason: "a resposta já tem quiz" };
  const kind = () => nextProbeKind(g.state, g.explanationsSinceEvidence, g.misconception);
  if (g.asksTest) return { probe: kind(), reason: "a pessoa pediu para ser testada" };
  if (g.declinedRecently) return { probe: null, reason: "recusou há pouco: só oferecer depois" };
  // Recusou ou ignorou uma pergunta nesta conversa (T-008): as próximas esperam 3 respostas, inclusive nos atalhos de
  // "disse que entendeu" e "erro no raciocínio" (na bancada, a curiosa recebia pergunta nova logo depois de ignorar uma).
  if (g.declinedOnce && g.turnsSinceProbe < 3) return { probe: null, reason: "recusou ou ignorou uma pergunta: esperar" };
  if (g.probesToday >= MAX_PER_DAY) return { probe: null, reason: "limite do dia" };
  if (!STUDY_KINDS.has(g.kind)) return { probe: null, reason: `tipo ${g.kind}` };
  const demonstrated = g.state?.stage === "demonstrado" && !g.dueReview;
  // Impulso: acertou agora → a próxima dimensão; repetiu a explicação → uma situação nova, que não dá para copiar.
  if (g.justAnswered === "reproduzida") return { probe: "transferencia", reason: "resposta repetida da explicação: pedir em situação nova" };
  if (g.justAnswered === "certo" && !demonstrated) return { probe: kind(), reason: "acertou: próxima dimensão" };
  if (demonstrated) return { probe: null, reason: "já demonstrado; revisão não venceu" };
  if (g.workError && g.turnsSinceProbe >= 1) return { probe: g.workError === "aplicacao" ? "problema" : g.misconception ? "diagnostico" : kind(), reason: `erro no raciocínio dela (${g.workError})` };
  if (g.claimsUnderstanding && g.explanationsSinceEvidence >= 1 && g.turnsSinceProbe >= 1) return { probe: kind(), reason: "disse que entendeu: pedir evidência" };
  if (g.turnsSinceProbe < MIN_GAP) return { probe: null, reason: "sonda recente" };
  if (g.interactiveRecent) return { probe: null, reason: "quiz ou escolhas há pouco" };
  if (g.misconception) return { probe: "diagnostico", reason: "concepção equivocada a confirmar" };
  if (g.dueReview && g.explanationsSinceEvidence >= 1) return { probe: kind(), reason: "revisão vencida" };
  if (g.explanationsSinceEvidence >= 2) return { probe: kind(), reason: `${g.explanationsSinceEvidence} explicações sem evidência` };
  return { probe: null, reason: "ainda explorando" };
}

export type ReplyKind = "tentativa" | "pista" | "recusa" | "outra";

const DECLINE = /^(\W*)((ah+|ahh|hmm+|ai|n[aã]o|kally)[,!. ]+)*(agora n[aã]o|n[aã]o quero|prefiro n[aã]o|depois|outra hora|deixa (pra|para) (depois|l[aá])|pula|pular|sem (teste|pergunta|prova)|s[oó] (quero )?(explica|ler|entender)|n[aã]o precisa|dispenso|passo)\b|\b(n[aã]o quero (responder|fazer|ser testad)|prefiro (s[oó] )?((ver|ler) )?(ler|mais um exemplo|outro exemplo|continuar)|antes de responder (perguntas?|isso)|sem perguntas?)\b/i;
const HINT = /\b(d[aá] uma (dica|pista)|me d[aá] (uma )?(dica|pista)|(uma )?dica\??$|pista\??$|n[aã]o sei|n[aã]o lembro|n[aã]o fa[cç]o ideia|sei l[aá]|me ajuda (a responder|nessa))\b/i;
const NEW_REQUEST = /^\s*(me )?(explica|ensina|mostra|fala|conta|o que (é|e|s[aã]o)|como (funciona|fa[cç]o|calcul)|por que|pq|qual a diferen[cç]a|e (se|no caso|quando)|mas e)\b/i;

/**
 * Com uma sonda em aberto, o que é esta mensagem. Mensagem com cara de pergunta nova (termina em "?" ou começa com
 * pedido) é outra coisa, a menos que traga conteúdo que responda; "não sei" pede pista; "agora não" recusa.
 */
export function classifyReply(message: string): ReplyKind {
  const m = message.trim();
  if (!m) return "outra";
  // A recusa costuma vir junto com o pedido seguinte ("agora não, prefiro ver mais um exemplo: mostra o fib(5)?").
  if (DECLINE.test(m) && m.length < 400) return "recusa";
  if (HINT.test(m) && m.length < 80) return "pista";
  if (NEW_REQUEST.test(m) && /\?\s*$/.test(m)) return "outra";
  // "me testa nessa também", "faz outra pergunta": pedido de teste novo, não resposta.
  // Com conteúdo além do pedido ("V = R·I, se dobrar a tensão a corrente dobra. Mas me testa mais"), é tentativa: na
  // bancada de 10/12 a resposta certa de quem sabia era descartada por pedir mais teste junto. O corretor ainda devolve
  // "não respondeu" se não houver resposta.
  if (ASKS_TEST.test(m) && m.length < 240 && m.replace(/[^.!?]*\b(me (testa|teste|avalia|pergunta)|manda|faz|fa[cç]a|quero ver)[^.!?]*[.!?]?/gi, "").trim().length < 50) return "outra";
  if (/\?\s*$/.test(m) && m.length < 60 && !/\d/.test(m)) return "outra";
  return "tentativa";
}

/** Dificuldade da sonda pelo nível atual: começa no médio; sobe com domínio, desce com dificuldade. */
export function probeDifficulty(state: MasteryState | null): 1 | 2 | 3 {
  if (!state) return 2;
  if (state.mastery === "dificuldade") return 1;
  return state.level >= 3 ? 3 : 2;
}

/** Pedido de exercício no imperativo, no começo de frase. */
const CHALLENGE = /(?<=^|[.!:]\s)(calcule|determine|resolva|encontre|descubra|monte|tente (resolver|calcular|fazer)|explique com suas palavras)\b/i;
/** A pergunta do fim é oferta ou checagem vazia, não verificação ("quer que eu continue?", "ficou claro?"). */
export const OFFER = /\b(quer que eu|posso (te )?(mostrar|explicar|montar|seguir|continuar|dar)|se quiser|prefere|gostaria|quer (ver|mais|outro|outra|seguir|continuar|um|uma)|ficou claro|alguma d[uú]vida|faz sentido|bora\??$|vamos\??$)/i;

/**
 * Sabatina: a pergunta que ficou em aberto no fim da resposta da Kally (o último parágrafo com "?"), sem o veredito
 * da resposta anterior ("Certo.", "Quase.", "Não.") nem a marcação. null se a resposta não termina perguntando.
 */
export function lastQuestion(answer: string): string | null {
  const paragraphs = answer.split(/\n\s*\n/).map((p) => p.replace(/[*_`>#]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const last = [...paragraphs].reverse().find((p) => p.includes("?"));
  if (!last) {
    // Desafio sem "?" no fim ("Calcule a corrente total e a potência em cada resistor."): só o último parágrafo vale.
    const tail = paragraphs.at(-1) ?? "";
    const at = tail.search(CHALLENGE);
    return at >= 0 && tail.length - at >= 12 ? tail.slice(at).slice(0, 600) : null;
  }
  let sentences = last.slice(0, last.lastIndexOf("?") + 1).split(/(?<=[.!?])\s+/);
  // "Não. A corrente não se gasta. Qual é…?": sai o veredito e a frase do porquê, fica a pergunta (e o enunciado dela).
  if (/^(certo|quase|n[aã]o)[.!]$/i.test(sentences[0] ?? "")) {
    sentences = sentences.slice(1);
    if (sentences.length > 1 && !sentences[0].endsWith("?")) sentences = sentences.slice(1);
  }
  const q = sentences.join(" ").trim();
  return q.length >= 8 ? q.slice(-600) : null;
}
