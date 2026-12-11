import { test } from "node:test";
import assert from "node:assert/strict";
import { conteudoBarrado } from "@/server/filtro-conteudo";

test("filtro barra termo da lista, sem acento e sem diferenciar maiúsculas", () => {
  assert.equal(conteudoBarrado("Você é um MACACO IMUNDO"), true);
  assert.equal(conteudoBarrado("Sapatão nojenta"), true);
});

test("filtro compara palavra inteira", () => {
  assert.equal(conteudoBarrado("skys e kysa não contam"), false);
  assert.equal(conteudoBarrado("kys"), true);
});

test("filtro deixa passar texto de estudo comum", () => {
  assert.equal(conteudoBarrado("Resumo de Redes: modelo OSI, camada de transporte e TCP."), false);
  assert.equal(conteudoBarrado("Ele se mata de estudar para a prova."), false);
});
