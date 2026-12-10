import { test } from "node:test";
import assert from "node:assert/strict";
import { copiedShare, parseGrade, type Grade } from "@/server/kally/assess";
import { masteryState, nextStability, retentionEvidence, weightOf, type Evidence } from "@/server/kally/mastery";
import { classifyReply, lastQuestion, nextProbeKind, shouldProbe, ASKS_TEST, CLAIMS, OFFER, type GateInput } from "@/server/kally/gate";
import { choosePedagogy, HONEST_OPENING, stripUnearnedPraise, type WorkCheck } from "@/server/kally/pedagogy";

const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n));
const ev = (o: Partial<Evidence> & Pick<Evidence, "dimension" | "score">): Evidence => ({ independence: "independente", difficulty: 2, confidence: 0.85, at: day(0), ...o });

test("um acerto isolado não é evidência suficiente nem domínio", () => {
  const s = masteryState({ evidence: [ev({ dimension: "recuperacao", score: 1 })], explanations: 3, activeMisconceptions: 0 });
  assert.equal(s.dims.recuperacao.enough, false);
  assert.equal(s.stage, "pendente");
  assert.equal(s.mastery, "estudando");
});

test("conversa longa sem evidência: pendente, nunca domínio", () => {
  const s = masteryState({ evidence: [], explanations: 12, activeMisconceptions: 0 });
  assert.equal(s.stage, "pendente");
  assert.equal(s.mastery, "estudando");
  assert.equal(s.level, 1);
  assert.equal(s.dims.compreensao.mean, null);
});

test("quizzes de múltipla escolha sozinhos não chegam a domínio", () => {
  const quiz = (n: number) => ev({ dimension: "recuperacao", score: 1, multipleChoice: true, confidence: 1, at: day(n) });
  const s = masteryState({ evidence: [quiz(0), quiz(1), quiz(2), quiz(3), quiz(4), quiz(5)], explanations: 1, activeMisconceptions: 0 });
  assert.notEqual(s.stage, "demonstrado");
});

test("duas dimensões fortes, independentes, viram domínio demonstrado", () => {
  const e = [0, 1, 2].flatMap((n) => [ev({ dimension: "recuperacao", score: 1, at: day(n) }), ev({ dimension: "aplicacao", score: 1, at: day(n) })]);
  const s = masteryState({ evidence: e, explanations: 2, activeMisconceptions: 0 });
  assert.equal(s.stage, "demonstrado");
  assert.equal(s.mastery, "dominado");
  assert.equal(s.level, 3);
});

test("concepção equivocada ativa impede domínio e marca dificuldade", () => {
  const e = [0, 1, 2].flatMap((n) => [ev({ dimension: "recuperacao", score: 1, at: day(n) }), ev({ dimension: "aplicacao", score: 1, at: day(n) })]);
  const s = masteryState({ evidence: e, explanations: 2, activeMisconceptions: 1 });
  assert.equal(s.stage, "pendente");
  assert.equal(s.mastery, "dificuldade");
});

test("resposta copiada não pesa; com consulta não conta para lembrar", () => {
  assert.equal(weightOf(ev({ dimension: "compreensao", score: 1, independence: "reproduzida" })), 0);
  assert.equal(weightOf(ev({ dimension: "recuperacao", score: 1, independence: "consulta" })), 0);
  assert.ok(weightOf(ev({ dimension: "aplicacao", score: 1, independence: "consulta" })) > 0);
  assert.ok(weightOf(ev({ dimension: "aplicacao", score: 1, independence: "pista" })) < weightOf(ev({ dimension: "aplicacao", score: 1 })));
});

test("entender e aplicar ficam separados", () => {
  const e = [0, 1, 2].flatMap((n) => [ev({ dimension: "compreensao", score: 1, at: day(n) }), ev({ dimension: "aplicacao", score: 0, at: day(n) })]);
  const s = masteryState({ evidence: e, explanations: 2, activeMisconceptions: 0 });
  assert.ok((s.dims.compreensao.mean ?? 0) > 0.7);
  assert.ok((s.dims.aplicacao.mean ?? 1) < 0.3);
  assert.equal(s.mastery, "dificuldade");
  assert.notEqual(s.stage, "demonstrado");
});

test("retenção: só evidências dias depois da anterior", () => {
  const e = [ev({ dimension: "recuperacao", score: 1, at: day(0) }), ev({ dimension: "recuperacao", score: 1, at: day(0) }), ev({ dimension: "recuperacao", score: 1, at: day(5) })];
  assert.equal(retentionEvidence(e).length, 1);
});

test("estabilidade cresce com acerto sozinho, menos com pista, e encolhe com erro", () => {
  const alone = nextStability({ stability: 2, score: 1, independence: "independente", errorRate: 0 });
  const helped = nextStability({ stability: 2, score: 1, independence: "pista", errorRate: 0 });
  assert.ok(alone > helped && helped > 2);
  assert.ok(nextStability({ stability: 10, score: 0, independence: "independente", errorRate: 0.5 }) < 10);
});

test("cópia detectada por sequências de palavras", () => {
  const kally = "A mitocôndria é a organela onde acontece a respiração celular, produzindo a maior parte do ATP da célula a partir da glicose.";
  assert.ok(copiedShare("a mitocôndria é a organela onde acontece a respiração celular produzindo a maior parte do ATP", [kally]) > 0.8);
  assert.ok(copiedShare("é na mitocôndria, ela pega a energia da glicose e transforma em ATP pra célula usar", [kally]) < 0.3);
});

test("correção: veredito manda na nota; concepção só quando errou", () => {
  const g = parseGrade('{"criterios":[{"criterio":"a","ok":true},{"criterio":"b","ok":false}],"veredito":"parcial","errorType":"incompleto","misconception":"","feedback":"falta b"}', "x", 1) as Grade;
  assert.equal(g?.verdict, "parcial");
  assert.equal(g?.score, 0.5);
  const c = parseGrade('{"veredito":"certo","misconception":"algo","feedback":""}', "x", 1) as Grade;
  assert.equal(c?.score, 1);
  assert.equal(c?.misconception, "");
  assert.equal(parseGrade('{"veredito":"talvez"}', "x", 1), null);
  // Mensagem que não tentava responder (resultado de quiz, pedido novo): não vira evidência.
  assert.equal(parseGrade('{"veredito":"nao_respondeu"}', "x", 1), "fora");
});

const gate = (o: Partial<GateInput>): GateInput => ({ kind: "ensino", casual: false, topic: "lei de ohm", state: null, explanationsSinceEvidence: 2, turnsSinceProbe: Infinity, probesToday: 0, declinedRecently: false, asksTest: false, openProbe: false, interactiveRecent: false, dueReview: false, misconception: null, quizTurn: false, ...o });

test("gate: oferece sonda depois de explicar, nunca no papo, respeita recusa e frequência", () => {
  assert.equal(shouldProbe(gate({})).probe, "recuperacao");
  assert.equal(shouldProbe(gate({ explanationsSinceEvidence: 1 })).probe, null);
  assert.equal(shouldProbe(gate({ kind: "casual", casual: true })).probe, null);
  assert.equal(shouldProbe(gate({ kind: "relato" })).probe, null);
  assert.equal(shouldProbe(gate({ declinedRecently: true })).probe, null);
  assert.equal(shouldProbe(gate({ turnsSinceProbe: 1 })).probe, null);
  assert.equal(shouldProbe(gate({ openProbe: true })).probe, null);
  assert.equal(shouldProbe(gate({ declinedRecently: true, asksTest: true, explanationsSinceEvidence: 0 })).probe, "recuperacao");
  assert.equal(shouldProbe(gate({ misconception: "acha que corrente e tensão são iguais" })).probe, "diagnostico");
});

test("gate: o tipo da sonda segue a próxima dimensão sem evidência", () => {
  const strong = { mean: 0.9, low: 0.7, high: 1, weight: 3, n: 3, enough: true };
  const none = { mean: null, low: null, high: null, weight: 0, n: 0, enough: false };
  const st = (o: Record<string, typeof strong>) => ({ dims: { compreensao: none, recuperacao: none, aplicacao: none, transferencia: none, retencao: none, ...o }, stage: "pendente" as const, level: 2 as const, mastery: "estudando" as const, missing: [] });
  assert.equal(nextProbeKind(st({ recuperacao: strong }), 2, null), "problema");
  assert.equal(nextProbeKind(st({ recuperacao: strong, aplicacao: strong }), 2, null), "transferencia");
  assert.equal(nextProbeKind(null, 3, null), "explicacao");
});

test("resposta à sonda: tentativa, pista, recusa ou outra coisa", () => {
  assert.equal(classifyReply("V = R vezes I"), "tentativa");
  assert.equal(classifyReply("acho que é porque a tensão empurra os elétrons"), "tentativa");
  assert.equal(classifyReply("não sei"), "pista");
  assert.equal(classifyReply("me dá uma dica?"), "pista");
  assert.equal(classifyReply("agora não, prefiro só ler mais um exemplo"), "recusa");
  assert.equal(classifyReply("me explica o que é potência?"), "outra");
  assert.equal(classifyReply("e no caso de paralelo?"), "outra");
  assert.ok(ASKS_TEST.test("me testa pra ver se eu sei mesmo"));
  assert.ok(ASKS_TEST.test("quero ver se aprendi"));
  // Bancada de 10/12: pedir outro teste com a pergunta aberta era corrigido como resposta errada.
  assert.equal(classifyReply("Boa, então bora pro circuito série-paralelo. Mas antes me testa nessa também"), "outra");
});

test("sabatina: a pergunta em aberto no fim da resposta, sem o veredito", () => {
  assert.equal(lastQuestion("Certo.\n\nAgora: num circuito em série, a corrente muda de um resistor para outro?"), "Agora: num circuito em série, a corrente muda de um resistor para outro?");
  assert.equal(lastQuestion("Não. A corrente não se gasta na lâmpada. Num circuito com 2 resistores de 3 Ω ligados a 12 V, qual é a corrente?"), "Num circuito com 2 resistores de 3 Ω ligados a 12 V, qual é a corrente?");
  assert.equal(lastQuestion("**Quase.** Falta uma parte.\n\n**Pergunta 3:** o que acontece com a tensão em paralelo?"), "Pergunta 3: o que acontece com a tensão em paralelo?");
  assert.equal(lastQuestion("Certo. Muito bem."), null);
});

test("pedagogia: a correção decide a estratégia", () => {
  const grade = (verdict: "certo" | "parcial" | "errado", misconception = "") => ({ verdict, score: verdict === "certo" ? 1 : verdict === "parcial" ? 0.5 : 0, criteria: [], errorType: "conceito" as const, misconception, prerequisite: "", feedback: "", grader: "x", ms: 1 });
  const base = { kind: "continuacao" as const, state: null, hint: null, misconception: null, weakPrerequisite: null, recentErrors: 0, relatedForPractice: [], topic: "lei de ohm" };
  const at = (g: ReturnType<typeof grade>, attemptNumber = 1) => ({ grade: g, independence: "independente" as const, probeKind: "recuperacao" as const, expected: "V = R·I", attemptNumber });
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("certo")) })?.strategy, "confirmar-e-avancar");
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("parcial")) })?.strategy, "socratico");
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("errado", "acha que corrente e tensão são iguais")) })?.strategy, "contraste");
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("errado")), recentErrors: 1 })?.strategy, "exemplo-resolvido");
  assert.equal(choosePedagogy({ ...base, attempt: null, weakPrerequisite: "potências" })?.strategy, "pre-requisito");
  assert.equal(choosePedagogy({ ...base, attempt: null, kind: "esclarecimento" })?.strategy, "outra-representacao");
  assert.equal(choosePedagogy({ ...base, attempt: null, kind: "casual" }), null);
});

test("gate: impulso, afirmação de entendimento e erro no raciocínio pedem comprovação (bancada de 10/12)", () => {
  // Acertou agora: a próxima pergunta vem já, mesmo com sonda recente.
  assert.ok(shouldProbe(gate({ turnsSinceProbe: 1, justAnswered: "certo" })).probe);
  // Repetiu a explicação: situação nova, que não dá para copiar.
  assert.equal(shouldProbe(gate({ turnsSinceProbe: 1, justAnswered: "reproduzida" })).probe, "transferencia");
  // "Entendi"/"já sei" depois de uma explicação: pede evidência; sem "entendi", espera.
  assert.ok(shouldProbe(gate({ explanationsSinceEvidence: 1, claimsUnderstanding: true })).probe);
  assert.equal(shouldProbe(gate({ explanationsSinceEvidence: 1 })).probe, null);
  // Recusa continua valendo acima de tudo isso (só "me testa" passa por cima).
  assert.equal(shouldProbe(gate({ explanationsSinceEvidence: 1, claimsUnderstanding: true, declinedRecently: true })).probe, null);
  assert.equal(shouldProbe(gate({ justAnswered: "certo", declinedRecently: true })).probe, null);
  // Conta errada por conta própria: aplicação; com concepção, diagnóstico.
  assert.equal(shouldProbe(gate({ explanationsSinceEvidence: 1, workError: "aplicacao" })).probe, "problema");
  assert.equal(shouldProbe(gate({ explanationsSinceEvidence: 1, workError: "conceito", misconception: "acha que corrente e tensão são iguais" })).probe, "diagnostico");
  // Papo continua sem sonda.
  assert.equal(shouldProbe(gate({ kind: "casual", casual: true, claimsUnderstanding: true })).probe, null);
  assert.ok(CLAIMS.test("vlw, agora ficou claro kkk"));
  assert.ok(CLAIMS.test("acho que já sei isso, pode avançar"));
  assert.ok(!CLAIMS.test("me explica de novo a parte da tensão?"));
});

test("gate: depois de lembrar ou explicar certo, a próxima sonda é de aplicação", () => {
  const one = { mean: 0.66, low: 0.36, high: 0.97, weight: 0.95, n: 1, enough: false };
  const none = { mean: null, low: null, high: null, weight: 0, n: 0, enough: false };
  const strong = { mean: 0.9, low: 0.7, high: 1, weight: 3, n: 3, enough: true };
  const st = (o: Record<string, typeof one>) => ({ dims: { compreensao: none, recuperacao: none, aplicacao: none, transferencia: none, retencao: none, ...o }, stage: "pendente" as const, level: 1 as const, mastery: "estudando" as const, missing: [] });
  assert.equal(nextProbeKind(st({ recuperacao: one }), 1, null), "problema");
  // Aplicação forte e lembrar já começado: volta a lembrar (mais perto de ficar forte) antes da transferência.
  assert.equal(nextProbeKind(st({ recuperacao: one, aplicacao: strong }), 1, null), "recuperacao");
});

test("domínio: dois acertos sozinhos por dimensão bastam; dimensão fraca impede", () => {
  const two = (d: "recuperacao" | "aplicacao") => [0, 1].map((n) => ev({ dimension: d, score: 1, confidence: 0.95, at: day(n) }));
  assert.equal(masteryState({ evidence: [...two("recuperacao"), ...two("aplicacao")], explanations: 1, activeMisconceptions: 0 }).stage, "demonstrado");
  // Um acerto só em cada: ainda não.
  assert.notEqual(masteryState({ evidence: [two("recuperacao")[0], two("aplicacao")[0]], explanations: 1, activeMisconceptions: 0 }).stage, "demonstrado");
  // Entende e lembra, mas erra ao aplicar (com evidência suficiente): não é domínio.
  const fail = [0, 1, 2].map((n) => ev({ dimension: "aplicacao", score: 0, confidence: 0.95, at: day(n) }));
  const s = masteryState({ evidence: [...two("recuperacao"), ...[0, 1].map((n) => ev({ dimension: "compreensao", score: 1, confidence: 1, at: day(n) })), ...fail], explanations: 1, activeMisconceptions: 0 });
  assert.notEqual(s.stage, "demonstrado");
});

test("sabatina e perguntas da Kally: desafio no imperativo também é pergunta; oferta não", () => {
  assert.equal(lastQuestion("Correto.\n\nPróximo desafio: dois resistores de 150 Ω e 300 Ω em paralelo. Calcule a resistência equivalente e a corrente total."), "Calcule a resistência equivalente e a corrente total.");
  assert.equal(lastQuestion("Explicação longa. Calcule assim: I = V/R.\n\nÉ isso."), null);
  assert.ok(OFFER.test("Quer que eu siga com a derivada de g(x)?"));
  assert.ok(!OFFER.test("Num circuito em série, a corrente muda de um resistor para outro?"));
});

test("pedagogia: cópia, pré-requisito e raciocínio próprio entram na estratégia da mesma resposta", () => {
  const grade = (verdict: "certo" | "parcial" | "errado", prerequisite = "") => ({ verdict, score: verdict === "certo" ? 1 : 0, criteria: [], errorType: "conceito" as const, misconception: "", prerequisite, feedback: "", grader: "x", ms: 1 });
  const base = { kind: "continuacao" as const, state: null, hint: null, misconception: null, weakPrerequisite: null, recentErrors: 0, relatedForPractice: [], topic: "derivadas" };
  const at = (g: ReturnType<typeof grade>, independence: "independente" | "reproduzida" = "independente") => ({ grade: g, independence, probeKind: "recuperacao" as const, expected: "x", attemptNumber: 1 });
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("certo"), "reproduzida") })?.strategy, "pedir-com-outras-palavras");
  assert.equal(choosePedagogy({ ...base, attempt: at(grade("errado", "potências")) })?.strategy, "pre-requisito");
  const work = (o: Partial<WorkCheck>): WorkCheck => ({ verdict: "errado", kind: "conceito", misconception: "", prerequisite: "", understandsIdea: null, feedback: "", ...o });
  assert.equal(choosePedagogy({ ...base, attempt: null, work: work({ prerequisite: "potências" }) })?.strategy, "pre-requisito");
  assert.equal(choosePedagogy({ ...base, attempt: null, work: work({ misconception: "acha que a corrente se gasta" }) })?.strategy, "contraste");
  assert.equal(choosePedagogy({ ...base, attempt: null, work: work({ kind: "aplicacao", understandsIdea: true }) })?.strategy, "entender-nao-e-aplicar");
  assert.equal(choosePedagogy({ ...base, attempt: null, claims: true, copied: true })?.strategy, "pedir-com-outras-palavras");
});

test("resposta com conteúdo e pedido de mais teste é tentativa; cópia com uma ou duas palavras trocadas é cópia", () => {
  assert.equal(classifyReply("sei sim, é tipo: tensão = resistência x corrente, né? Se dobrar a tensão a corrente dobra também. Mas me testa pra ver se eu sei mesmo!"), "tentativa");
  const kally = "o oxigênio serve como aceptor final de elétrons, permitindo a formação do gradiente de prótons que a ATP-sintase usa para sintetizar ATP";
  assert.ok(copiedShare("o oxigênio atua como aceptor final de elétrons, permitindo a formação do gradiente de prótons que a ATP-sintase usa pra sintetizar ATP", [kally]) >= 0.4);
  assert.ok(copiedShare("sem oxigênio os elétrons não têm para onde ir no fim da cadeia, então ela trava e quase não sai ATP", [kally]) < 0.4);
});

test("recusa junto com o pedido seguinte continua sendo recusa", () => {
  assert.equal(classifyReply("Ah, agora não, Kally, prefiro só ver mais um exemplo antes de responder perguntas. Dá pra mostrar como fica a versão com memorização do fib? Quero comparar a árvore com a versão lenta."), "recusa");
  assert.equal(classifyReply("Ahh não, Kally, agora não. Prefiro ver mais um exemplo antes de responder perguntas, valeu! Dá pra mostrar o fib_memo(5) passo a passo?"), "recusa");
});

test("trava contra elogio: cópia não abre com Perfeito nem Está certo", () => {
  const a = "Perfeito, você capturou a essência: glicose + oxigênio → ATP. 😅\n\nAgora tente com um exemplo seu.";
  assert.equal(stripUnearnedPraise(a, "pedir-com-outras-palavras"), `${HONEST_OPENING} 😅\n\nAgora tente com um exemplo seu.`);
  assert.ok(stripUnearnedPraise("Está certo, os três lugares batem. Pode confiar nessa.", "pedir-com-outras-palavras").startsWith(HONEST_OPENING));
  assert.ok(stripUnearnedPraise("Isso, exatamente. Só um detalhe.", "pedir-com-outras-palavras").startsWith(HONEST_OPENING));
  assert.equal(stripUnearnedPraise("Isso repete o texto. Tente de novo.", "pedir-com-outras-palavras"), "Isso repete o texto. Tente de novo.");
  // Abertura neutra fica; outras estratégias ficam intocadas.
  const neutral = "Repetir o texto não mostra se você entendeu. Tente com suas palavras.";
  assert.equal(stripUnearnedPraise(neutral, "pedir-com-outras-palavras"), neutral);
  assert.equal(stripUnearnedPraise(a, "confirmar-e-avancar"), a);
});

test("gate: depois de uma pergunta ignorada, espera 3 respostas mesmo com 'entendi'", () => {
  const base: GateInput = { openProbe: false, topic: "fotossíntese", casual: false, kind: "continuacao", quizTurn: false, asksTest: false, declinedRecently: false, probesToday: 1, state: null, explanationsSinceEvidence: 2, turnsSinceProbe: 1, interactiveRecent: false, dueReview: false, misconception: null, claimsUnderstanding: true, justAnswered: null, workError: null } as GateInput;
  assert.equal(shouldProbe({ ...base, declinedOnce: true }).probe, null);
  assert.notEqual(shouldProbe({ ...base, declinedOnce: false }).probe, null);
  assert.notEqual(shouldProbe({ ...base, declinedOnce: true, turnsSinceProbe: 3 }).probe, null);
  assert.notEqual(shouldProbe({ ...base, declinedOnce: true, asksTest: true }).probe, null);
});
