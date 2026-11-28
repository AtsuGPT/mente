import { test } from "node:test";
import assert from "node:assert/strict";
import { pickSkill, resetSkills, skillsStatus } from "@/server/kally/skills";

const pick = (message: string, extra: Partial<{ kind: string; competence: string | null; grill: boolean }> = {}) =>
  pickSkill({ message, kind: extra.kind ?? "pergunta", competence: extra.competence ?? null, grill: extra.grill ?? false });

test("skills: todas as do índice carregam no formato aberto", () => {
  resetSkills();
  const names = skillsStatus().skills.map((s) => s.name).sort();
  assert.deepEqual(names, ["documentos-produtividade", "escrita-pesquisa", "flashcards", "grill-me", "kally-base", "pesquisadora", "posts", "provas", "provas-anticola"]);
});

test("skills: o pedido escolhe uma skill só, na ordem de prioridade", () => {
  assert.equal(pick("qualquer coisa", { grill: true }), "grill-me");
  assert.equal(pick("monta uma prova de biologia para aplicar na minha turma"), "provas-anticola");
  assert.equal(pick("quero fazer um simulado valendo, cronometrado"), "provas-anticola");
  assert.equal(pick("faz 15 flashcards de anatomia"), "flashcards");
  assert.equal(pick("o que os estudos dizem sobre café e memória? tem meta-análise?"), "pesquisadora");
  assert.equal(pick("me ajuda com a introdução do meu TCC"), "escrita-pesquisa");
  assert.equal(pick("escreve um e-mail pro meu professor pedindo prazo"), "documentos-produtividade");
  assert.equal(pick("organiza minha semana de estudos"), "documentos-produtividade");
  assert.equal(pick("transforma isso num post", { competence: "post" }), "posts");
  assert.equal(pick("o que é fotossíntese?"), null);
  assert.equal(pick("faz um quiz de 3 perguntas"), null); // quiz comum: a regra de quiz (skill provas) já vale sempre
});
