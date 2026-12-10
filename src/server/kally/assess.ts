import "server-only";
import { completeChat, type AiOptions } from "@/server/ai";
import { dailyLimitUsd } from "@/server/ai/spend";

/**
 * Comprovação de aprendizagem (Kally inteligente, 10/12/2026): sondas e correção.
 *
 * Uma sonda é uma pergunta que a Kally faz para ver o que a pessoa consegue fazer sozinha. O tipo diz o que ela mede:
 *
 *   recuperacao    lembrar sem consultar (não frase decorada: o conceito)          → dimensão recuperação
 *   explicacao     explicar com as próprias palavras (Feynman)                      → dimensão compreensão
 *   problema       resolver um problema parecido com os do ensino, sem ajuda        → dimensão aplicação
 *   transferencia  usar a ideia numa situação nova, que não apareceu no ensino      → dimensão transferência
 *   diagnostico    pergunta que separa a ideia certa de uma concepção equivocada    → dimensão compreensão
 *
 * Retenção não é um tipo: é qualquer sonda feita dias depois da última evidência (mastery.ts deriva). Avaliação
 * cumulativa é uma sonda com mais de um conceito (a evidência vale para cada um).
 *
 * A correção segue o padrão do gabarito de prova (exam-solve.ts): o esperado e a rubrica são escritos ANTES de ver a
 * resposta, e o corretor é outra chamada, com instrução contra os dois vícios que mais estragam a evidência — aprovar
 * quem parece seguro e reprovar quem usa outras palavras. A confiança da correção NÃO vem do modelo: vem da concordância
 * medida na bancada (tests/bench-grade.ts), por tipo de sonda (GRADER_AGREEMENT).
 */

export type ProbeKind = "recuperacao" | "explicacao" | "problema" | "transferencia" | "diagnostico";
export type Dimension = "compreensao" | "recuperacao" | "aplicacao" | "transferencia";
export const PROBE_KINDS: ProbeKind[] = ["recuperacao", "explicacao", "problema", "transferencia", "diagnostico"];
export const DIMENSIONS: Dimension[] = ["compreensao", "recuperacao", "aplicacao", "transferencia"];

export const DIMENSION_OF: Record<ProbeKind, Dimension> = {
  recuperacao: "recuperacao",
  explicacao: "compreensao",
  problema: "aplicacao",
  transferencia: "transferencia",
  diagnostico: "compreensao",
};

/**
 * Em que condições a resposta foi dada. Consulta não é inútil: mede outra coisa (aplicar com material), então conta
 * pouco para recuperação e um pouco para aplicação. Reproduzida (cópia do que a Kally disse) não conta.
 */
export type Independence = "independente" | "pista" | "consulta" | "acompanhada" | "reproduzida";

export type Verdict = "certo" | "parcial" | "errado";
export type ErrorType = "nenhum" | "conceito" | "calculo" | "leitura" | "incompleto" | "vago";

export type Grade = {
  verdict: Verdict;
  /** 0 a 1, da rubrica (certo 1, parcial ~0,5, errado 0) */
  score: number;
  criteria: { criterio: string; ok: boolean }[];
  errorType: ErrorType;
  /** rótulo curto da concepção equivocada que a resposta revela ("acha que a corrente se gasta na lâmpada"), ou "" */
  misconception: string;
  /** conceito mais básico cujo erro causou este ("potências", "frações"), ou "" */
  prerequisite: string;
  /** o que dizer à pessoa: o que estava certo e o que falta, sem dar a resposta inteira se a sonda continuar */
  feedback: string;
  grader: string;
  ms: number;
};

/**
 * Concordância do corretor com os rótulos da bancada (tests/bench-grade.ts, 10/12/2026: 45 respostas × 2 repetições),
 * por tipo de sonda. É ela, e não a confiança que o modelo declara, que pesa cada evidência. DeepSeek v4.1 Flash:
 * acerto 0,93, kappa 0,93, nenhum "certo" falso, concepção nomeada em 0,89 dos casos, nenhuma inventada; GPT-6 Luna
 * 0,89; Claude Haiku 5.5 0,83; o gpt-oss-120b (principal) falhou em 88 de 90 com JSON e raciocínio. Diagnóstico ainda
 * sem medida própria: o valor de explicação. Atualize ao trocar o corretor ou o texto do corretor.
 */
export const GRADER_VERSION = "assess-v2";
export const GRADER_MODEL = "deepseek/deepseek-v4.1-flash-1017";
export const GRADER_AGREEMENT: Record<ProbeKind, number> = {
  recuperacao: 0.95,
  explicacao: 0.86,
  problema: 0.96,
  transferencia: 0.92,
  diagnostico: 0.86,
};

export type Probe = { kind: ProbeKind; topic: string; question: string; expected: string; criteria: string[] };

const GRADER_SYSTEM = [
  "Você corrige a resposta de um estudante a uma pergunta de verificação de aprendizagem. Você recebe o TIPO da pergunta, a PERGUNTA, o ESPERADO (escrito antes, por outro corretor) com os critérios essenciais, e a RESPOSTA do estudante.",
  "Antes de corrigir: a RESPOSTA tenta responder a PERGUNTA? Se a mensagem fala de outra coisa (conta o resultado de um quiz, pede outro assunto ou outro teste, aponta um erro da tutora, comenta sem responder), responda só {\"veredito\":\"nao_respondeu\"}. Resposta vaga, curta, errada ou com \"acho que\" AINDA é tentativa: corrija normalmente.",
  "Regras de correção:",
  "- Julgue o conteúdo, não a forma: outras palavras, gírias, erros de digitação e respostas curtas valem se as ideias essenciais estiverem certas. Não exija o vocabulário do esperado nem tamanho.",
  "- \"certo\": todos os elementos essenciais presentes e nada conceitualmente errado. \"parcial\": parte essencial certa e parte faltando, imprecisa, ou um deslize de conta com o raciocínio certo. \"errado\": a ideia central está errada, ausente, ou a resposta é vaga a ponto de não mostrar o conceito.",
  "- Resposta vaga (\"depende\", \"muda conforme o mercado\", \"é tipo uma parte da célula\") não é certo: no máximo parcial, e errado se não disser nada do conceito.",
  "- Problema com conta: confira o resultado e o processo. Resultado certo com raciocínio errado é errado ou parcial; raciocínio certo com deslize aritmético é parcial.",
  "- Explicação (ensinar com as próprias palavras): confira correção conceitual, os elementos essenciais, a relação entre eles e, se houver, se o exemplo está certo. Não penalize explicação simples se estiver correta.",
  "- Transferência: vale se a pessoa reconhece qual ideia se aplica à situação nova e a usa corretamente.",
  "- Não se deixe levar por confiança, elogios ou tamanho da resposta.",
  "- misconception: só preencha se a resposta revela uma CRENÇA ERRADA específica e nomeável (ex.: \"acha que corrente e tensão são a mesma coisa\", \"soma numeradores e denominadores de frações\", \"acha que preço alto aumenta a demanda\"). Falta de conteúdo ou resposta vaga não é concepção equivocada: deixe vazio. Até 12 palavras, sem citar a resposta.",
  "- prerequisito: se o erro vem de um conceito MAIS BÁSICO que o assunto (ex.: errou a derivada porque fez x²·x³ = x⁶ → \"potências\"; errou juros porque não converteu a taxa → \"porcentagem e taxas\"), escreva o nome curto desse conceito; senão, vazio.",
  "- errorType: nenhum (certo), conceito (ideia errada), calculo (conta), leitura (respondeu outra coisa), incompleto (faltou parte), vago.",
  "- feedback: 1 ou 2 frases em português para a tutora usar: o que estava certo e o que falta ou está errado.",
  "Responda só JSON: {\"criterios\":[{\"criterio\":\"…\",\"ok\":true}],\"veredito\":\"certo|parcial|errado\",\"errorType\":\"…\",\"misconception\":\"…\",\"prerequisito\":\"…\",\"feedback\":\"…\"}",
].join("\n");

export type GraderTarget = Pick<AiOptions, "target" | "api" | "think">;
/** Reserva: o segundo colocado na bancada (acerto 0,89), de outro provedor. */
export const GRADER_FALLBACK = "openai/gpt-6-luna";
const graderApi = (model: string): GraderTarget => ({ target: "api", api: { model, reasoning: "effort", limitUsd: dailyLimitUsd() } });
/**
 * Corretor padrão: escolhido na bancada (tests/bench-grade.ts). KALLY_GRADER_MODEL troca por um modelo do catálogo.
 * O teto é o geral do dia (KALLY_API_MAX_USD_PER_DAY), não o do Kally Coding: o DeepSeek é os dois, e o teto de
 * US$ 0,30 dele deixava a correção sem modelo depois de algumas contas no mesmo dia (a resposta voltava sem evidência).
 */
export function graderTarget(): GraderTarget {
  return graderApi((process.env.KALLY_GRADER_MODEL || "").trim() || GRADER_MODEL);
}
/** A ordem de tentativa: o corretor e, se ele falhar (teto, resposta vazia, JSON quebrado), a reserva. */
export function graderChain(target?: GraderTarget): GraderTarget[] {
  if (target) return [target, target];
  const first = graderTarget();
  return first.api?.model === GRADER_FALLBACK ? [first, first] : [first, graderApi(GRADER_FALLBACK)];
}

const VERDICTS: Verdict[] = ["certo", "parcial", "errado"];
const ERRORS: ErrorType[] = ["nenhum", "conceito", "calculo", "leitura", "incompleto", "vago"];

/** "fora": a mensagem não tentava responder a pergunta (não vira evidência; a sonda continua esperando). */
export type GradeResult = Grade | "fora" | null;

export function parseGrade(raw: string, grader: string, ms: number): GradeResult {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (data.veredito === "nao_respondeu") return "fora";
  const verdict = VERDICTS.includes(data.veredito as Verdict) ? (data.veredito as Verdict) : null;
  if (!verdict) return null;
  const criteria = Array.isArray(data.criterios)
    ? data.criterios
        .filter((c): c is { criterio: unknown; ok: unknown } => !!c && typeof c === "object")
        .map((c) => ({ criterio: String(c.criterio ?? "").slice(0, 160), ok: c.ok === true }))
        .filter((c) => c.criterio)
        .slice(0, 8)
    : [];
  // Nota: o veredito manda; a fração de critérios atendidos afina o parcial (entre 0,25 e 0,75).
  const met = criteria.length ? criteria.filter((c) => c.ok).length / criteria.length : 0.5;
  const score = verdict === "certo" ? 1 : verdict === "errado" ? 0 : Math.min(0.75, Math.max(0.25, met));
  const errorType = ERRORS.includes(data.errorType as ErrorType) ? (data.errorType as ErrorType) : verdict === "certo" ? "nenhum" : "conceito";
  const misconception = verdict === "certo" ? "" : String(data.misconception ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  const prerequisite = verdict === "certo" ? "" : String(data.prerequisito ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  return { verdict, score, criteria, errorType, misconception, prerequisite, feedback: String(data.feedback ?? "").trim().slice(0, 400), grader, ms };
}

/** Corrige uma resposta. null se o corretor falhar (a resposta segue sem virar evidência). */
export async function gradeAnswer(probe: Probe, answer: string, target?: GraderTarget, signal?: AbortSignal): Promise<GradeResult> {
  const started = Date.now();
  const content = [
    `TIPO: ${probe.kind}`,
    `ASSUNTO: ${probe.topic}`,
    `PERGUNTA: ${probe.question}`,
    `ESPERADO (escrito antes de ver a resposta): ${probe.expected}`,
    probe.criteria.length ? `CRITÉRIOS ESSENCIAIS: ${probe.criteria.map((c, i) => `(${i + 1}) ${c}`).join(" ")}` : "",
    `RESPOSTA DO ESTUDANTE: """${answer.slice(0, 3_000)}"""`,
  ].filter(Boolean).join("\n");
  for (const t of graderChain(target)) {
    const grader = t.target === "api" ? t.api!.model : "remote";
    try {
      const raw = await completeChat([{ role: "system", content: GRADER_SYSTEM }, { role: "user", content }], { ...t, json: true, temperature: 0, maxTokens: 1_500, timeoutMs: 60_000, signal });
      const grade = parseGrade(raw, `${grader}:${GRADER_VERSION}`, Date.now() - started);
      if (grade) return grade;
    } catch (cause) {
      if (signal?.aborted) return null;
      console.warn("Kally corretor:", cause instanceof Error ? cause.message : cause);
    }
  }
  return null;
}

const PROBE_SYSTEM = [
  "Você prepara UMA pergunta de verificação de aprendizagem para uma tutora fazer ao estudante no fim da resposta dela. Você recebe o assunto, o tipo de pergunta, o trecho recente da conversa e, às vezes, uma concepção equivocada a testar.",
  "Tipos: recuperacao (lembrar o conceito sem consultar; nunca pedir para repetir uma frase da explicação), explicacao (explicar com as próprias palavras, como para um colega, em 2 a 4 frases), problema (resolver um caso parecido com o ensinado, com números pequenos se houver conta), transferencia (uma situação NOVA, de outro contexto, em que a mesma ideia se aplica, sem dizer qual ideia), diagnostico (uma pergunta CONCEITUAL, sem conta, cuja resposta separa a ideia certa da concepção equivocada informada, sem acusar o estudante: ela mede compreensão, não cálculo).",
  "A pergunta precisa: testar o conceito (não decoreba), ser respondível em poucas linhas no celular, não conter a resposta, não ser de múltipla escolha, estar no nível da conversa.",
  "Escreva também o ESPERADO (a resposta certa em 1 a 3 frases, com a conta se houver) e de 1 a 4 CRITÉRIOS essenciais curtos que uma resposta certa precisa ter.",
  "Responda só JSON: {\"pergunta\":\"…\",\"esperado\":\"…\",\"criterios\":[\"…\"]}",
].join("\n");

/** Gera a sonda (pergunta, esperado, critérios) sem mostrar nada à pessoa. null se falhar. */
export async function makeProbe(input: { kind: ProbeKind; topic: string; recent: string; misconception?: string | null; target?: GraderTarget; signal?: AbortSignal }): Promise<Probe | null> {
  const content = [
    `ASSUNTO: ${input.topic}`,
    `TIPO: ${input.kind}`,
    input.misconception ? `CONCEPÇÃO EQUIVOCADA A TESTAR: ${input.misconception}` : "",
    `CONVERSA RECENTE (contexto):\n"""${input.recent.slice(-3_500)}"""`,
  ].filter(Boolean).join("\n");
  for (const t of graderChain(input.target)) {
    try {
      const raw = await completeChat([{ role: "system", content: PROBE_SYSTEM }, { role: "user", content }], { ...t, json: true, temperature: 0.3, maxTokens: 1_200, timeoutMs: 45_000, signal: input.signal });
      const data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { pergunta?: unknown; esperado?: unknown; criterios?: unknown };
      const question = String(data.pergunta ?? "").trim();
      const expected = String(data.esperado ?? "").trim();
      if (question.length < 8 || !expected) continue;
      const criteria = Array.isArray(data.criterios) ? data.criterios.map((c) => String(c).trim().slice(0, 160)).filter(Boolean).slice(0, 4) : [];
      return { kind: input.kind, topic: input.topic, question: question.slice(0, 600), expected: expected.slice(0, 800), criteria };
    } catch (cause) {
      if (input.signal?.aborted) return null;
      console.warn("Kally sonda:", cause instanceof Error ? cause.message : cause);
    }
  }
  return null;
}

/**
 * Resposta reproduzida: a pessoa copiou o que a Kally disse (4-gramas de palavras em comum). Sem modelo: é uma medida
 * objetiva. Acima de ~0,5 da resposta em sequências copiadas, a evidência vale como "reproduzida" (não conta).
 */
export function copiedShare(answer: string, previous: string[]): number {
  const words = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const a = words(answer);
  if (a.length < 8) return 0;
  const grams = new Set<string>();
  const N = 4;
  for (const text of previous) {
    const w = words(text);
    for (let i = 0; i + N <= w.length; i++) grams.add(w.slice(i, i + N).join(" "));
  }
  const covered = new Array(a.length).fill(false);
  for (let i = 0; i + N <= a.length; i++) if (grams.has(a.slice(i, i + N).join(" "))) for (let k = i; k < i + N; k++) covered[k] = true;
  return covered.filter(Boolean).length / a.length;
}

const ASKED_SYSTEM = [
  "Uma tutora acabou de fazer, numa sabatina, a PERGUNTA abaixo ao estudante. Antes de ver a resposta dele, escreva o que uma resposta certa precisa ter.",
  "Classifique o tipo: recuperacao (lembrar/definir), explicacao (explicar por quê, com as próprias palavras), problema (resolver um caso ou conta), transferencia (aplicar a ideia numa situação nova), diagnostico (separar a ideia certa de uma confusão comum).",
  "Escreva o ESPERADO (a resposta certa em 1 a 3 frases, com a conta se houver) e de 1 a 4 CRITÉRIOS essenciais curtos.",
  "Se a pergunta não testa conhecimento (pede opinião, preferência, se quer continuar, ou só repete o pedido para escolher uma alternativa), responda {\"testa\":false}.",
  "Responda só JSON: {\"testa\":true,\"tipo\":\"…\",\"esperado\":\"…\",\"criterios\":[\"…\"]}",
].join("\n");
const KINDS: ProbeKind[] = ["recuperacao", "explicacao", "problema", "transferencia", "diagnostico"];

/** Sabatina: transforma a pergunta que a Kally fez numa sonda (esperado e critérios). null se não testa conhecimento ou se falhar. */
export async function expectedFor(input: { question: string; topic: string; recent: string; signal?: AbortSignal }): Promise<Probe | null> {
  const content = [`ASSUNTO: ${input.topic}`, `CONVERSA RECENTE (contexto):\n"""${input.recent.slice(-3_000)}"""`, `PERGUNTA: ${input.question}`].join("\n");
  for (const t of graderChain()) {
    try {
      const raw = await completeChat([{ role: "system", content: ASKED_SYSTEM }, { role: "user", content }], { ...t, json: true, temperature: 0, maxTokens: 1_000, timeoutMs: 40_000, signal: input.signal });
      const data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as { testa?: unknown; tipo?: unknown; esperado?: unknown; criterios?: unknown };
      if (data.testa === false) return null;
      const expected = String(data.esperado ?? "").trim();
      if (!expected) continue;
      const kind = KINDS.includes(data.tipo as ProbeKind) ? (data.tipo as ProbeKind) : "recuperacao";
      const criteria = Array.isArray(data.criterios) ? data.criterios.map((c) => String(c).trim().slice(0, 160)).filter(Boolean).slice(0, 4) : [];
      return { kind, topic: input.topic, question: input.question.slice(0, 600), expected: expected.slice(0, 800), criteria };
    } catch (cause) {
      if (input.signal?.aborted) return null;
      console.warn("Kally sabatina:", cause instanceof Error ? cause.message : cause);
    }
  }
  return null;
}

const WORK_SYSTEM = [
  "Você confere o raciocínio que um estudante escreveu por conta própria numa conversa de estudo (sem ter sido perguntado). Você recebe o ASSUNTO, o trecho recente da conversa e a MENSAGEM do estudante.",
  "Primeiro: a mensagem traz uma afirmação, conta, resolução ou explicação PRÓPRIA do estudante sobre o assunto (\"então é 2000 × 1,12 × 3\", \"acho que a corrente se gasta na lâmpada\", \"1/x = x^1\")? Se ela só pergunta, pede algo, agradece ou repete a explicação da tutora sem acrescentar nada dele, responda só {\"tem_raciocinio\":false}.",
  "Se tem: confira com rigor. \"certo\" só se tudo o que ele afirmou estiver correto; \"parcial\" se parte está errada ou imprecisa; \"errado\" se a ideia central ou a conta está errada. Não se deixe levar por confiança.",
  "tipo: \"conceito\" se o erro está na ideia; \"aplicacao\" se a ideia está certa mas a conta ou o procedimento está errado.",
  "entende_ideia: true se a mensagem mostra que ele entende a ideia central do assunto (mesmo errando a conta), false se não, null se não dá para saber.",
  "misconception: só se a mensagem revela uma CRENÇA ERRADA específica e nomeável (até 12 palavras, ex.: \"acha que corrente e tensão são a mesma coisa\"); senão vazio.",
  "prerequisito: se o erro vem de um conceito MAIS BÁSICO que o assunto (ex.: errou a derivada porque fez x²·x³ = x⁶ → \"potências\"; tratou 1/x como x¹ → \"expoentes negativos e frações\"), o nome curto desse conceito; senão vazio.",
  "feedback: 1 frase para a tutora: o que está certo e o que está errado.",
  "Responda só JSON: {\"tem_raciocinio\":true,\"veredito\":\"certo|parcial|errado\",\"tipo\":\"conceito|aplicacao\",\"entende_ideia\":true,\"misconception\":\"\",\"prerequisito\":\"\",\"feedback\":\"\"}",
].join("\n");

export type WorkDiagnosis = { verdict: Verdict; kind: "conceito" | "aplicacao"; understandsIdea: boolean | null; misconception: string; prerequisite: string; feedback: string };

/** Mensagem com cara de raciocínio próprio: conta, "acho que", "então é", "né?". Filtro barato antes de chamar o modelo. */
export const SHOWS_WORK = /[=×÷^]|\d\s*[x*/+\-]\s*\d|\b(acho que|achava|ent[aã]o (é|e|seria|fica|d[aá]|o|a)|eu (fiz|pensei|coloquei|somei|multipliquei|usei)|fiz assim|seria|tipo)\b|n[eé]\s*\?/i;

/**
 * Raciocínio que a pessoa mostrou sem ter sido perguntada (bancada de 10/12: o pré-requisito fraco e a confusão
 * apareciam nas contas que ela mesma mandava, e só respostas a sondas eram corrigidas). Não é evidência de domínio (o
 * esperado não foi escrito antes): serve para achar o erro, a concepção e o pré-requisito e escolher a estratégia já
 * nesta resposta. null se não houver raciocínio ou se a conferência falhar.
 */
export async function diagnoseWork(input: { topic: string; message: string; recent: string; signal?: AbortSignal }): Promise<WorkDiagnosis | null> {
  const content = [`ASSUNTO: ${input.topic}`, `CONVERSA RECENTE:\n"""${input.recent.slice(-2_500)}"""`, `MENSAGEM DO ESTUDANTE: """${input.message.slice(0, 2_000)}"""`].join("\n");
  for (const t of graderChain()) {
    try {
      const raw = await completeChat([{ role: "system", content: WORK_SYSTEM }, { role: "user", content }], { ...t, json: true, temperature: 0, maxTokens: 900, timeoutMs: 40_000, signal: input.signal });
      const data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Record<string, unknown>;
      if (data.tem_raciocinio === false) return null;
      const verdict = VERDICTS.includes(data.veredito as Verdict) ? (data.veredito as Verdict) : null;
      if (!verdict) continue;
      const clean = (v: unknown, n: number) => (verdict === "certo" ? "" : String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n));
      return {
        verdict,
        kind: data.tipo === "aplicacao" ? "aplicacao" : "conceito",
        understandsIdea: typeof data.entende_ideia === "boolean" ? data.entende_ideia : null,
        misconception: clean(data.misconception, 120),
        prerequisite: clean(data.prerequisito, 60),
        feedback: String(data.feedback ?? "").trim().slice(0, 300),
      };
    } catch (cause) {
      if (input.signal?.aborted) return null;
      console.warn("Kally conferência do raciocínio:", cause instanceof Error ? cause.message : cause);
    }
  }
  return null;
}
