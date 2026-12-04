import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed, continueFrom, namesAuthor, postTopic, resumedNote, siteNames, textField } from "@/server/kally/turn/helpers";
import { appHistory, readAttachment } from "@/server/kally/turn/input";
import { repairQuizzes } from "@/server/kally/turn/quiz-repair";

// Peças do pedido à Kally que saíram da rota em 27/11 (src/server/kally/turn).

test("campo de texto: aparado, com teto e vazio quando não é texto", () => {
  assert.equal(textField("  oi  ", 10), "oi");
  assert.equal(textField("abcdef", 3), "abc");
  assert.equal(textField(42, 10), "");
});

test("anexo: validado, com tipo conhecido ou texto", () => {
  assert.equal(readAttachment(null), null);
  assert.equal(readAttachment({ name: "x", text: "   " }), null);
  assert.deepEqual(readAttachment({ name: "nota.pdf", kind: "pdf", text: "conteúdo" }), { name: "nota.pdf", kind: "pdf", text: "conteúdo" });
  assert.deepEqual(readAttachment({ kind: "exe", text: "conteúdo" }), { name: "anexo", kind: "texto", text: "conteúdo" });
});

test("histórico do app: só mensagens com texto, as 10 últimas, papel normalizado", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
  const history = appHistory([...many, { bad: 1 }, null, { role: "system", content: "x" }]);
  assert.equal(history.length, 10);
  assert.equal(history.at(-1)?.role, "user"); // "system" vira "user"
  assert.deepEqual(appHistory("não é lista"), []);
});

test("autor citado pelo nome, sem acento nem maiúscula", () => {
  assert.ok(namesAuthor("o que o kayk pensa sobre isso?", "Kayk Henrique"));
  assert.ok(namesAuthor("e a Sônia?", "Sonia Lima"));
  assert.ok(!namesAuthor("o que é recursão?", "Kayk Henrique"));
  assert.ok(!namesAuthor("qualquer coisa", null));
});

test("sites das fontes e assunto do post", () => {
  const web = ["https://www.g1.globo.com/a", "https://cdc.gov/b", "https://g1.globo.com/c", "https://uol.com.br/d"].map((url) => ({ url, title: "", snippet: "", source: "" }));
  assert.equal(siteNames(web), ", como g1.globo.com, cdc.gov e uol.com.br");
  assert.equal(siteNames([]), "");
  assert.equal(postTopic("faz um post completo, com fontes, sobre a história do café no Brasil"), "a história do café no Brasil");
});

test("continuação e retomada", () => {
  const next = continueFrom([{ role: "user", content: "pergunta" }], "metade da");
  assert.equal(next.length, 3);
  assert.equal(next[1].content, "metade da");
  assert.equal(resumedNote(new Date()), null);
  assert.match(resumedNote(new Date(Date.now() - 3 * 86_400_000)) ?? "", /3 dias/);
});

test("limite por pessoa: 40 mensagens na janela", async () => {
  const id = `teste-${Date.now()}`;
  for (let i = 0; i < 40; i++) assert.ok(await allowed(id));
  assert.ok(!(await allowed(id)));
});

test("questões sem problema: nada é refeito e nenhum evento sai", async () => {
  const events: unknown[] = [];
  const answer = "Questão:\n\n```quiz\n? Quanto é 2 + 2?\n- 3\n* 4\n- 5\n= 2+2\n```";
  const out = await repairQuizzes({ answer, prompt: [], target: "local", signal: new AbortController().signal, send: (e) => events.push(e) });
  assert.equal(out.answer, answer);
  assert.equal(out.report.rounds, 0);
  assert.equal(out.report.problems, 0);
  assert.deepEqual(events, []);
});
