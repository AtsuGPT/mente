import { test } from "node:test";
import assert from "node:assert/strict";
import { answerUnits, applyFixes, worthVerifying } from "@/server/kally/verify";

const answer = [
  "## Resumo",
  "A mitose gera duas células iguais. A meiose gera 3 células diferentes.",
  "",
  "```js",
  "console.log('não mexer.');",
  "```",
  "- O crossing-over acontece na meiose I.",
  "- Isso aumenta a variabilidade, ex. em gametas.",
].join("\n");

test("verificador: frases só do texto corrido (fora de títulos e código), sem quebrar em abreviação", () => {
  const { units } = answerUnits(answer);
  assert.deepEqual(
    units.map((u) => u.text),
    ["A mitose gera duas células iguais.", "A meiose gera 3 células diferentes.", "- O crossing-over acontece na meiose I.", "- Isso aumenta a variabilidade, ex. em gametas."],
  );
});

test("verificador: troca a frase errada, tira a inventada e não toca no código", () => {
  const fixed = applyFixes(answer, [
    { n: 2, criterio: "fonte", problema: "são 4 células", frase: "A meiose gera 4 células diferentes." },
    { n: 4, criterio: "invencao", problema: "não está no material", frase: "" },
    { n: 1, criterio: "pedido", problema: "troca gigante", frase: "x".repeat(500) },
  ]);
  assert.equal(fixed.applied, 2);
  assert.match(fixed.text, /A meiose gera 4 células diferentes\./);
  assert.doesNotMatch(fixed.text, /variabilidade/);
  assert.match(fixed.text, /console\.log\('não mexer\.'\);/);
  assert.match(fixed.text, /A mitose gera duas células iguais\./);
});

test("verificador: a troca mantém os marcadores de fonte da frase e não inventa outros", () => {
  const text = "A meiose gera 3 células⟦2⟧. O crossing-over ocorre na prófase I.";
  const fixed = applyFixes(text, [
    { n: 1, criterio: "fonte", problema: "são 4", frase: "A meiose gera 4 células⟦2⟧." },
    { n: 2, criterio: "fonte", problema: "ok", frase: "O crossing-over ocorre na prófase I⟦1⟧." },
  ]);
  assert.equal(fixed.text, "A meiose gera 4 células⟦2⟧. O crossing-over ocorre na prófase I.");
});

test("verificador: papo e post ficam de fora; material ou pedido de estudo entram", () => {
  assert.equal(worthVerifying({ casual: true, kind: "casual", post: false, answerChars: 800, materialChars: 0 }), false);
  assert.equal(worthVerifying({ casual: false, kind: "publicacao", post: true, answerChars: 2_000, materialChars: 900 }), false);
  assert.equal(worthVerifying({ casual: false, kind: "pergunta", post: false, answerChars: 400, materialChars: 1_200 }), true);
  assert.equal(worthVerifying({ casual: false, kind: "ensino", post: false, answerChars: 600, materialChars: 0 }), true);
});
