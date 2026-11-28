import { test } from "node:test";
import assert from "node:assert/strict";
import { checkQuizzes, TRAILING_EXPR } from "@/server/kally/quiz-check";

test("quiz-check: a conta no fim da explicação vale como a linha \"= conta\"", () => {
  const quiz = "```quiz\ntema: MU\n? Um carro percorre 150 km em 3 h. Qual a velocidade média?\n- 45 km/h\n* 50 km/h\n- 60 km/h\n> Distância dividida pelo tempo: 150 km ÷ 3 h = 50 km/h. = 150/3\n```";
  const r = checkQuizzes(quiz);
  assert.equal(r.checked, 1);
  assert.deepEqual(r.problems, []);
});

test("quiz-check: a prova anti-cola (bloco prova) também tem as contas conferidas", () => {
  const prova = "```prova\ntitulo: Física\n? Um carro percorre 120 km em 2 h. Velocidade média?\n- 40 km/h\n* 80 km/h\n- 60 km/h\n= 120/2\n> 120 ÷ 2.\n```";
  const r = checkQuizzes(prova);
  assert.equal(r.checked, 1);
  assert.match(r.problems[0]?.text ?? "", /a conta dá 60/);
});

test("quiz-check: resultado com unidade no fim da explicação não é confundido com conta", () => {
  for (const line of ["> 120 ÷ 2 = 60 km/h.", "> A área é base vezes altura = 20 cm²", "> Logo, x = 4."]) assert.equal(TRAILING_EXPR.test(line), false, line);
  for (const line of ["> ... = 50 km/h. = 150/3", "> ... = 5*720", "> ... = sqrt(2*80/10)"]) assert.equal(TRAILING_EXPR.test(line), true, line);
});
