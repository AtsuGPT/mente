import { test } from "node:test";
import assert from "node:assert/strict";
import { missingBlock } from "@/server/kally/turn/block-repair";

test("formato: prova em texto comum (### Questão, A) B) C)) é detectada como sem o bloco", () => {
  const plain = "**Prova – Biologia Celular**\n\n### Questão 1\nQual organela produz ATP?\nA) Ribossomo\nB) Mitocôndria\n\n**Resposta correta:** B";
  assert.equal(missingBlock("provas-anticola", plain)?.block, "prova");
});

test("formato: prova no bloco, ou skill sem bloco próprio, não pede conserto", () => {
  assert.equal(missingBlock("provas-anticola", "Prova de física.\n```prova\ntitulo: Física\n? Pergunta\n- a\n* b\n- c\n- d\n> porque\n```"), null);
  assert.equal(missingBlock("posts", "um post qualquer"), null);
  assert.equal(missingBlock(null, "texto"), null);
  assert.equal(missingBlock("provas-anticola", "   "), null);
});

test("formato: flashcards em tabela pedem o bloco; ```flashcards passa", () => {
  assert.equal(missingBlock("flashcards", "| Frente | Verso |\n|---|---|\n| Mitose | 2 células |")?.block, "flashcards");
  assert.equal(missingBlock("flashcards", "```flashcards\ntema: Células\nF: Quantas células a mitose gera?\nV: Duas.\n```"), null);
  // Um bloco de outro tipo com nome parecido não conta.
  assert.equal(missingBlock("flashcards", "```flashcardsx\nF: a\nV: b\n```")?.block, "flashcards");
});
