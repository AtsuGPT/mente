import { test } from "node:test";
import assert from "node:assert/strict";
import { LPF_CASES, LPF_CLASSES } from "./lpf/cases";

test("bancada LPF: todo corretor aceita a referência e recusa a resposta errada", () => {
  for (const c of LPF_CASES) {
    const good = c.grade(c.reference);
    assert.ok(good.ok, `${c.id} recusou a referência: ${good.why}`);
    const bad = c.grade(c.wrong);
    assert.ok(!bad.ok, `${c.id} aceitou a resposta errada: ${bad.why}`);
  }
});

test("bancada LPF: cada classe de tarefa tem pelo menos um caso e os ids são únicos", () => {
  for (const cls of LPF_CLASSES) assert.ok(LPF_CASES.some((c) => c.cls === cls), `sem caso para ${cls}`);
  assert.equal(new Set(LPF_CASES.map((c) => c.id)).size, LPF_CASES.length);
});

test("bancada LPF: o corretor de prova lê a alternativa no fim e o de conta aceita 1.331,00", () => {
  const prova = LPF_CASES.find((c) => c.id === "prova-fisica")!;
  assert.ok(prova.grade("Começo pensando na (A), mas a conta dá 25 m.\n\n**Resposta: C**").ok);
  const juros = LPF_CASES.find((c) => c.id === "conta-juros")!;
  assert.ok(juros.grade("1000 × 1,1 = 1100; × 1,1 = 1210; × 1,1 = 1331. Total: R$ 1.331,00").ok);
});
