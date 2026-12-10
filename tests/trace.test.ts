import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTrace, type TraceInput } from "@/server/kally/trace";

const input = (): TraceInput => ({
  mode: "chat",
  competence: "estudo",
  kind: "ensino",
  route: "remote",
  model: "openai/gpt-oss-120b",
  skill: null,
  grill: false,
  history: [{ role: "user", content: "oi" }, { role: "assistant", content: "olá" }, { role: "user", content: "e a lei de ohm?" }],
  historyUsed: 2,
  posts: [{ title: "Resistores", score: 0.512 }],
  postsFound: 3,
  documents: [],
  web: [{ title: "A", url: "https://a.example/x", snippet: "12345" }, { title: "B", url: "https://b.example/y", snippet: "abc" }],
  webUsed: 1,
  memories: [{ text: "estuda para o ENEM" }],
  examples: [{ id: "estudo-lei-de-ohm" }],
  guide: [{ name: "estrategia", text: "ESTRATÉGIA…" }, { name: "aprendizagem", text: null }],
  rules: [{ name: "base", text: "regras" }],
  attachmentChars: 0,
  message: "me explica corrente",
  prompt: [{ role: "system", content: "segredo do prompt" }, { role: "user", content: "me explica corrente" }],
  proof: { strategy: "explicacao-progressiva" },
});

test("rastro: componentes com contagem, tamanho e o que ficou de fora; sem texto fora da avaliação", () => {
  const { data, content } = buildTrace(input(), false);
  assert.equal(content, null);
  const by = Object.fromEntries(data.components.map((c) => [c.name, c]));
  assert.deepEqual([by.historico.items, by.historico.dropped, by.historico.chars], [2, 1, 18]);
  assert.deepEqual([by.pensamentos.items, by.pensamentos.dropped, by.pensamentos.labels], [1, 2, ["Resistores (0.51)"]]);
  assert.deepEqual([by.internet.items, by.internet.chars, by.internet.dropped, by.internet.labels], [1, 5, 1, ["https://a.example/x"]]);
  assert.ok(!by.documentos, "componente vazio fica fora");
  assert.ok(by["guia:estrategia"] && !by["guia:aprendizagem"]);
  assert.equal(data.promptChars, "segredo do prompt".length + "me explica corrente".length);
  assert.ok(!JSON.stringify(data).includes("segredo"), "o texto do prompt não vai nos metadados");
});

test("rastro: o texto do prompt só quando a avaliação pede", () => {
  const { content } = buildTrace(input(), true);
  assert.equal(content?.[0].content, "segredo do prompt");
});
