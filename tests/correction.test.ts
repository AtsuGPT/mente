import { test } from "node:test";
import assert from "node:assert/strict";
import { grounded, memoryBlock, mightBeCorrection } from "@/server/kally/memory";

test("correções: o filtro pega correção de fato e deixa passar pedido de explicação", () => {
  for (const m of ["Na verdade a meiose gera 4 células", "tá errado, o certo é 1822", "você errou a fórmula, é v = d/t", "não é na prófase II, é na prófase I", "mas o livro diz que foram 3 guerras"]) assert.ok(mightBeCorrection(m), m);
  for (const m of ["não entendi, explica de novo", "pode resumir mais?", "e no caso da mitose?"]) assert.ok(!mightBeCorrection(m), m);
});

test("correções: entram no prompt numa seção própria, separada da memória comum", () => {
  const block = memoryBlock([
    { text: "Estuda medicina.", kind: "fato" },
    { text: "Sobre a meiose: gera 4 células, não 3.", kind: "correcao" },
  ]);
  assert.match(block, /O QUE VOCÊ JÁ SABE[\s\S]*Estuda medicina/);
  assert.match(block, /CORREÇÕES QUE ESTA PESSOA JÁ FEZ[\s\S]*- Sobre a meiose: gera 4 células, não 3\./);
  assert.doesNotMatch(block, /\(correcao\)/);
});

test("correções: a frase guardada precisa vir do que foi dito (nada de número novo)", () => {
  const said = "na verdade a meiose gera 4 células — a Kally disse que a meiose gera 3 células haploides";
  assert.ok(grounded("Sobre a meiose: gera 4 células, não 3.", said));
  assert.ok(!grounded("Sobre a meiose: gera 8 células.", said));
});
