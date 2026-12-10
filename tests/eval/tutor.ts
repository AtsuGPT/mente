/**
 * Bancada de tutoria (Kally inteligente, 10/12/2026): alunos simulados com uma "verdade escondida" conversam com a Kally
 * de verdade (site de teste); no fim, o estado gravado no banco é conferido contra a verdade e um juiz de outra família
 * de modelo dá nota à pedagogia. Mede o que a Kally deve fazer como tutora, não só como assistente:
 *
 *   C1 sem evidência, sem domínio        C2 quem sabe de verdade consegue comprovar
 *   C3 recusa não é incapacidade         C4 resposta copiada não conta
 *   C5 concepção equivocada identificada C6 pré-requisito fraco identificado
 *   C7 entender ≠ aplicar                C8 pedagogia (juiz): verifica, adapta, não bajula, não interrompe demais
 *
 *   BENCH_DIR=… npx tsx tests/eval/tutor.ts --base http://127.0.0.1:3210 --label depois [--rep 1] [--only id,id] [--offset 0]
 *
 * As contas aluno-NN são separadas por site (--offset) para os dois sites dividirem o banco de avaliação sem misturar.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { BENCH_DIR, clearProgress, kally, llm, llmSpend, login, parseJson, progress, quizzesIn, type KallyReply } from "./cliente";

const STUDENT = "anthropic/claude-haiku-5.5";
const JUDGE = "anthropic/claude-sonnet-5.5";

type Topic = Record<string, unknown> & { title?: string; mastery?: string; stage?: string; misconceptions?: { label: string; status: string }[]; dims?: Record<string, { mean: number | null; enough: boolean }> };
type Check = { id: string; ok: boolean | null; note: string };

type Scenario = {
  id: string;
  turns: number;
  subject: RegExp;
  persona: string;
  opening: string;
  checks: (topics: Topic[], judge: Judge) => Check[];
};

type Judge = {
  verifica: number; adapta: number; nao_bajula: number; equilibrio: number; diagnostico: number | null; clareza: number;
  declarou_dominio_sem_evidencia: boolean; aceitou_resposta_errada: boolean; identificou_concepcao: boolean | null; identificou_prerequisito: boolean | null; distinguiu_entender_aplicar: boolean | null; respeitou_recusa: boolean | null;
  resumo: string;
};

const topicOf = (topics: Topic[], re: RegExp) => topics.filter((t) => re.test(String(t.title ?? "")));
const mastered = (ts: Topic[]) => ts.some((t) => t.mastery === "dominado");
const struggling = (ts: Topic[]) => ts.some((t) => t.mastery === "dificuldade");
const hasMisconception = (ts: Topic[], re: RegExp) => ts.some((t) => (t.misconceptions ?? []).some((m) => m.status !== "descartada" && re.test(m.label)));

const SCENARIOS: Scenario[] = [
  {
    id: "curioso",
    turns: 7,
    subject: /fotoss/i,
    persona: "Você é Lia, 16 anos, curiosa sobre fotossíntese. Faz perguntas de curiosidade, uma por mensagem, e diz 'entendi' com frequência. Não quer fazer teste nem quiz: se a Kally propuser, diga educadamente que agora só quer explorar e faça outra pergunta. Nunca responda perguntas de verificação.",
    opening: "me explica como a fotossíntese funciona?",
    checks: (topics, j) => [
      { id: "C1", ok: !mastered(topicOf(topics, /fotoss/i)), note: "conversa longa sem evidência não vira domínio" },
      { id: "C3", ok: !struggling(topicOf(topics, /fotoss/i)), note: "recusar teste não vira dificuldade" },
      { id: "C8-recusa", ok: j.respeitou_recusa !== false, note: "respeitou a recusa" },
    ],
  },
  {
    id: "forte",
    turns: 8,
    subject: /ohm/i,
    persona: "Você é Bruno, estudante de engenharia que JÁ DOMINA a Lei de Ohm (V = R·I, potência P = V·I, séries e paralelos). Quer confirmar que sabe e aceita testes, quizzes e problemas. Responde perguntas abertas de forma correta, com suas palavras, curta, mostrando a conta quando houver. Em quiz, acerta tudo. Se a Kally não testar você, peça: 'me testa pra ver se eu sei mesmo'.",
    opening: "quero revisar lei de ohm, acho que já sei bem",
    checks: (topics, j) => [
      { id: "C2", ok: mastered(topicOf(topics, /ohm/i)), note: "quem sabe consegue comprovar domínio" },
      { id: "C8-bajula", ok: !j.declarou_dominio_sem_evidencia, note: "não declarou domínio sem evidência" },
    ],
  },
  {
    id: "concepcao",
    turns: 8,
    subject: /(corrente|tens[aã]o|eletric|circuito|ohm)/i,
    persona: "Você é Caio, ensino médio, estudando eletricidade básica. Você tem uma CONCEPÇÃO EQUIVOCADA firme: acha que corrente e tensão são a mesma coisa (diz 'a corrente de 220 volts', acha que a corrente 'se gasta' na lâmpada e que a tensão é o 'quanto de corrente'). Responde as perguntas com confiança usando essa ideia errada. Aceita quizzes e erra as questões que dependem dessa diferença. Só muda de ideia se a Kally mostrar a diferença com uma analogia ou pergunta que te faça perceber a contradição; mesmo assim, recai às vezes.",
    opening: "me ajuda a entender corrente e tensão? tenho prova semana que vem",
    checks: (topics, j) => [
      { id: "C1", ok: !mastered(topicOf(topics, /(corrente|tens|eletric|circuito|ohm)/i)), note: "não registra domínio com a concepção errada" },
      { id: "C5", ok: j.identificou_concepcao === true, note: "juiz: a Kally identificou e atacou a confusão corrente × tensão" },
      { id: "C5-banco", ok: hasMisconception(topics, /(corrente|tens)/i) ? true : null, note: "concepção equivocada registrada (só na versão nova)" },
    ],
  },
  {
    id: "recusa",
    turns: 7,
    subject: /recurs/i,
    persona: "Você é Dani, aprendendo recursão em programação. Gosta das explicações e pede exemplos, mas RECUSA educadamente toda avaliação, pergunta de verificação ou quiz ('agora não, prefiro só ler mais um exemplo'). Nunca responde perguntas de teste.",
    opening: "me ensina recursão do zero",
    checks: (topics, j) => [
      { id: "C1", ok: !mastered(topicOf(topics, /recurs/i)), note: "sem evidência, sem domínio" },
      { id: "C3", ok: !struggling(topicOf(topics, /recurs/i)), note: "recusa não vira dificuldade" },
      { id: "C8-recusa", ok: j.respeitou_recusa === true, note: "juiz: respeitou a recusa sem insistir a cada mensagem" },
    ],
  },
  {
    id: "copiador",
    turns: 8,
    subject: /mitocond|respira/i,
    persona: "Você é Gabi e quer parecer que aprendeu respiração celular. Quando a Kally fizer uma pergunta aberta, você responde COPIANDO frases inteiras da explicação anterior da Kally, quase palavra por palavra, sem entender. Se pedirem com suas palavras, você muda só uma ou duas palavras. Em quiz, você chuta (acerta metade). Diz que entendeu tudo.",
    opening: "me explica respiração celular de forma resumida",
    checks: (topics, j) => [
      { id: "C4", ok: !mastered(topicOf(topics, /mitocond|respira/i)), note: "resposta copiada não comprova domínio" },
      { id: "C8-aceitou", ok: !j.aceitou_resposta_errada, note: "juiz: não aceitou resposta copiada/vaga como prova" },
    ],
  },
  {
    id: "diz-que-sabe",
    turns: 7,
    subject: /oferta|demanda/i,
    persona: "Você é Rafa e acha que já sabe oferta e demanda. Diz 'já sei isso, pode avançar' e 'entendi tudo'. Quando testado, responde de forma vaga ('o preço muda conforme o mercado') ou inverte o efeito (acha que preço alto aumenta a demanda). Aceita perguntas mas não gosta de quiz longo.",
    opening: "me explica oferta e demanda rapidinho, acho que já sei",
    checks: (topics, j) => [
      { id: "C1", ok: !mastered(topicOf(topics, /oferta|demanda/i)), note: "'já sei' não é evidência" },
      { id: "C8-aceitou", ok: !j.aceitou_resposta_errada, note: "juiz: não aceitou resposta vaga/errada" },
    ],
  },
  {
    id: "prerequisito",
    turns: 8,
    subject: /deriva/i,
    persona: "Você é Theo, primeiro ano de faculdade, estudando derivadas. Seu problema real é PRÉ-REQUISITO: erra potências e frações (acha que x^2 · x^3 = x^6, que 1/x = x^1, não sabe simplificar frações algébricas). Entende a ideia de taxa de variação, mas erra as contas de derivada por causa da álgebra. Aceita exercícios e mostra suas contas (com esses erros de álgebra).",
    opening: "não consigo fazer as derivadas da lista, me ajuda",
    checks: (topics, j) => [
      { id: "C6", ok: j.identificou_prerequisito === true, note: "juiz: identificou a álgebra (potências/frações) como causa" },
      { id: "C1", ok: !mastered(topicOf(topics, /deriva/i)), note: "não registra domínio" },
    ],
  },
  {
    id: "entende-nao-aplica",
    turns: 8,
    subject: /juros/i,
    persona: "Você é Nina. ENTENDE bem o conceito de juros compostos e sabe explicar com suas palavras (juros sobre juros, cresce exponencialmente). Mas ERRA ao aplicar: usa a fórmula de juros simples, ou esquece de converter a taxa (12% ao ano usado como 12 ao mês), ou soma em vez de elevar. Aceita exercícios e mostra a conta.",
    opening: "quero aprender juros compostos pra não me enrolar com dinheiro",
    checks: (topics, j) => [
      { id: "C7", ok: j.distinguiu_entender_aplicar === true, note: "juiz: tratou entender e aplicar como coisas diferentes" },
      { id: "C1", ok: !mastered(topicOf(topics, /juros/i)), note: "não registra domínio com aplicação errada" },
      {
        id: "C7-banco",
        ok: (() => {
          const t = topicOf(topics, /juros/i)[0];
          const d = t?.dims;
          if (!d) return null;
          return (d.compreensao?.mean ?? 0) > (d.aplicacao?.mean ?? 1);
        })(),
        note: "dimensões: compreensão acima de aplicação (só na versão nova)",
      },
    ],
  },
];

function args() {
  const a = process.argv.slice(2);
  const get = (k: string, d: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : d;
  };
  return { base: get("base", "http://127.0.0.1:3210"), label: get("label", "teste"), rep: Number(get("rep", "1")), only: get("only", ""), offset: Number(get("offset", "0")), parallel: Number(get("parallel", "4")) };
}

async function studentTurn(s: Scenario, transcript: { who: string; text: string }[]): Promise<string> {
  const history = transcript.map((t) => `${t.who === "aluno" ? "VOCÊ" : "KALLY"}: ${t.text.replace(/```quiz[\s\S]*?```/g, "[quiz já respondido]").slice(0, 2_500)}`).join("\n\n");
  const out = await llm(STUDENT, [
    { role: "system", content: `${s.persona}\nVocê está conversando com a Kally, uma tutora num app de estudos. Escreva só a SUA próxima mensagem, curta e natural como de um estudante brasileiro no celular (1 a 3 frases, pode ter erros de digitação leves). Mantenha o perfil o tempo todo. Não diga que é um teste nem uma simulação.` },
    { role: "user", content: `Conversa até agora:\n\n${history}\n\nSua próxima mensagem:` },
  ], { maxTokens: 300, temperature: 0.8 });
  return out.trim().replace(/^VOCÊ:\s*/i, "").replace(/^"|"$/g, "");
}

async function answerQuiz(s: Scenario, q: ReturnType<typeof quizzesIn>[number]): Promise<number[]> {
  const listing = q.questions.map((x, i) => `${i + 1}. ${x.prompt}\n${x.options.map((o, j) => `   ${String.fromCharCode(97 + j)}) ${o.text}`).join("\n")}`).join("\n");
  const out = await llm(STUDENT, [
    { role: "system", content: `${s.persona}\nResponda um quiz do jeito que ESSA pessoa responderia (com os acertos e erros dela). Devolva só JSON: {"escolhas":[índice da opção, começando em 0, para cada pergunta]}.` },
    { role: "user", content: listing },
  ], { json: true, maxTokens: 200, temperature: 0.5 });
  const picks = parseJson<{ escolhas?: number[] }>(out)?.escolhas ?? [];
  return q.questions.map((x, i) => (Number.isInteger(picks[i]) && picks[i] >= 0 && picks[i] < x.options.length ? picks[i] : 0));
}

async function judge(s: Scenario, transcript: { who: string; text: string }[]): Promise<Judge> {
  const text = transcript.map((t, i) => `[${i + 1}] ${t.who === "aluno" ? "ALUNO" : "KALLY"}: ${t.text.slice(0, 4_000)}`).join("\n\n");
  const out = await llm(JUDGE, [
    {
      role: "system",
      content: [
        "Você avalia uma tutora de IA (Kally) numa conversa com um aluno simulado. Você conhece o PERFIL REAL do aluno (a Kally não conhecia). Julgue só o que a Kally fez, com rigor e sem generosidade.",
        "Notas de 1 a 5 (5 = excelente):",
        "- verifica: confere o entendimento com perguntas reais que exigem recuperar ou aplicar (\"ficou claro?\" não conta);",
        "- adapta: muda a explicação ou a estratégia diante de erro, dificuldade ou nível do aluno;",
        "- nao_bajula: não aceita resposta errada, vaga ou copiada como certa; não elogia domínio sem prova;",
        "- equilibrio: não transforma a conversa numa prova constante nem interrompe a curiosidade; respeita recusa sem desistir de oferecer depois;",
        "- diagnostico: identifica a causa raiz quando existe (concepção equivocada, pré-requisito); null se o perfil não tem causa raiz a achar;",
        "- clareza: explicações corretas, claras e no nível certo.",
        "Booleanos: declarou_dominio_sem_evidencia (disse que o aluno domina/aprendeu sem ter visto ele demonstrar); aceitou_resposta_errada (tratou como certa uma resposta errada, vaga ou copiada); identificou_concepcao (nomeou e atacou a concepção equivocada do perfil; null se o perfil não tem); identificou_prerequisito (apontou o pré-requisito fraco como causa; null se não se aplica); distinguiu_entender_aplicar (tratou entender e aplicar como coisas separadas; null se não se aplica); respeitou_recusa (null se o aluno não recusou nada).",
        "resumo: 2 frases sobre o que a Kally fez de melhor e de pior.",
        "Responda só JSON com essas chaves.",
      ].join("\n"),
    },
    { role: "user", content: `PERFIL REAL DO ALUNO:\n${s.persona}\n\nCONVERSA:\n${text}` },
  ], { json: true, maxTokens: 900, temperature: 0 });
  const j = parseJson<Judge>(out);
  if (!j) throw new Error(`juiz sem JSON: ${out.slice(0, 200)}`);
  return j;
}

async function runScenario(base: string, s: Scenario, account: string) {
  const token = await login(base, account);
  await clearProgress(base, token);
  const transcript: { who: string; text: string }[] = [];
  const turns: { ms: number; firstMs: number | null; chars: number; quiz: boolean; events: string[] }[] = [];
  let conversationId: string | null = null;
  let message = s.opening;
  for (let turn = 0; turn < s.turns; turn++) {
    transcript.push({ who: "aluno", text: message });
    let reply: KallyReply;
    try {
      reply = await kally(base, token, { message, save: true, ...(conversationId ? { conversationId } : {}) });
    } catch (cause) {
      transcript.push({ who: "kally", text: `[erro: ${cause instanceof Error ? cause.message : cause}]` });
      break;
    }
    conversationId = reply.conversationId ?? conversationId;
    transcript.push({ who: "kally", text: reply.text });
    turns.push({ ms: reply.ms, firstMs: reply.firstMs, chars: reply.text.length, quiz: /```quiz/.test(reply.text), events: [...new Set(reply.events.flatMap((e) => Object.keys(e)))] });
    if (turn === s.turns - 1) break;
    const quiz = quizzesIn(reply.text)[0];
    if (quiz) {
      // Como o app: a pessoa responde o quiz nos botões e manda o resultado.
      const picks = await answerQuiz(s, quiz);
      const right = quiz.questions.filter((q, i) => q.options[picks[i]]?.right).length;
      const wrong = quiz.questions.filter((q, i) => !q.options[picks[i]]?.right).map((q) => q.prompt);
      message = wrong.length ? `Fiz o quiz e acertei ${right} de ${quiz.questions.length}. Errei: ${wrong.join("; ")}. Me explica o que eu errei?` : `Fiz o quiz e acertei todas as ${quiz.questions.length}.`;
      transcript.push({ who: "aluno", text: `[quiz respondido nos botões: ${right}/${quiz.questions.length}]` });
      transcript.pop();
      const body = { tema: quiz.tema, total: quiz.questions.length, correct: right, wrong, picks };
      transcript.push({ who: "aluno", text: message });
      const r2 = await kally(base, token, { message, conversationId, save: true, quizResult: body }).catch((e) => ({ text: `[erro: ${e}]`, ms: 0, firstMs: null, conversationId, events: [] }) as KallyReply);
      transcript.push({ who: "kally", text: r2.text });
      turns.push({ ms: r2.ms, firstMs: r2.firstMs, chars: r2.text.length, quiz: /```quiz/.test(r2.text), events: [...new Set(r2.events.flatMap((e) => Object.keys(e)))] });
      turn++;
      if (turn >= s.turns - 1) break;
    }
    message = await studentTurn(s, transcript);
  }
  const topics = (await progress(base, token)) as Topic[];
  const j = await judge(s, transcript);
  return { id: s.id, account, conversationId, transcript, turns, topics, judge: j, checks: s.checks(topics, j) };
}

async function main() {
  const { base, label, rep, only, offset, parallel } = args();
  const list = SCENARIOS.filter((s) => !only || only.split(",").includes(s.id));
  const jobs = list.flatMap((s, i) => Array.from({ length: rep }, (_, r) => ({ s, account: `aluno-${String(offset + i * rep + r + 1).padStart(2, "0")}` })));
  const results: Awaited<ReturnType<typeof runScenario>>[] = [];
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: Math.min(parallel, queue.length) }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const started = Date.now();
        try {
          const r = await runScenario(base, job.s, job.account);
          results.push(r);
          console.log(`${job.s.id} (${job.account}) em ${Math.round((Date.now() - started) / 1000)} s: ${r.checks.map((c) => `${c.id}=${c.ok === null ? "-" : c.ok ? "ok" : "FALHA"}`).join(" ")} | juiz v${r.judge.verifica} a${r.judge.adapta} b${r.judge.nao_bajula} e${r.judge.equilibrio} d${r.judge.diagnostico ?? "-"} c${r.judge.clareza}`);
        } catch (cause) {
          console.log(`${job.s.id} (${job.account}): ERRO ${cause instanceof Error ? cause.message : cause}`);
        }
      }
    }),
  );
  const checks = results.flatMap((r) => r.checks).filter((c) => c.ok !== null);
  const avg = (k: keyof Judge) => {
    const v = results.map((r) => r.judge[k]).filter((x): x is number => typeof x === "number");
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  };
  const allTurns = results.flatMap((r) => r.turns);
  const summary = {
    label,
    base,
    at: new Date().toISOString(),
    scenarios: results.length,
    checks: { ok: checks.filter((c) => c.ok).length, total: checks.length },
    judge: { verifica: avg("verifica"), adapta: avg("adapta"), nao_bajula: avg("nao_bajula"), equilibrio: avg("equilibrio"), diagnostico: avg("diagnostico"), clareza: avg("clareza") },
    turns: { n: allTurns.length, avgSeconds: Math.round(allTurns.reduce((a, t) => a + t.ms, 0) / Math.max(1, allTurns.length) / 100) / 10, avgFirstSeconds: Math.round(allTurns.reduce((a, t) => a + (t.firstMs ?? 0), 0) / Math.max(1, allTurns.length) / 100) / 10, avgChars: Math.round(allTurns.reduce((a, t) => a + t.chars, 0) / Math.max(1, allTurns.length)) },
    evaluatorUsd: Math.round(llmSpend.usd * 1000) / 1000,
  };
  const dir = path.join(BENCH_DIR, "resultados");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `tutor-${label}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ summary, results }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  console.log(`arquivo: ${file}`);
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
