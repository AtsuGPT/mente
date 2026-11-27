import { test } from "node:test";
import assert from "node:assert/strict";
import { citationMap, toSources, type Retrieved } from "@/server/kally";
import { cleanAnswer, createAnswerCleaner } from "@/server/kally/clean";
import type { DocumentHit } from "@/server/kally/documents";

const post = (title: string, kind: Retrieved["kind"] = "post"): Retrieved => ({ kind, title, slug: title, categories: [], excerpt: `Texto de ${title}`, score: 0.5, related: [] });
const doc = (id: string, scope: DocumentHit["scope"], label: string): DocumentHit => ({ documentId: id, scope, title: `Doc ${id}`, origin: id, label, text: `trecho ${id} ${label}`, score: 0.6 });
const posts = [post("Guia"), post("Conversa antiga", "conversa"), post("Projeto X", "projeto")];
const documents = [doc("ref", "institucional", "p. 1"), doc("meu", "pessoal", "p. 2"), doc("meu", "pessoal", "p. 3")];
const web = [{ title: "Site", url: "https://exemplo.org", snippet: "algo", source: "exemplo.org" }];

test("marcadores: cada rótulo do prompt aponta a fonte certa na lista do app", () => {
  const cite = citationMap(posts, web, documents);
  const sources = toSources(posts, web, documents);
  const at = (label: string) => sources[(cite(label) ?? 0) - 1]?.title;
  assert.equal(at("P1"), "Guia");
  assert.equal(at("P2"), "Projeto X");
  assert.equal(at("C1"), "Conversa antiga");
  assert.equal(at("I1"), "Doc ref · p. 1");
  assert.equal(at("D1"), "Doc meu · p. 2 · p. 3");
  assert.equal(cite("D2"), cite("D1")); // duas partes do mesmo documento = a mesma fonte
  assert.equal(at("E1"), "Site (exemplo.org)");
  assert.equal(cite("P9"), null);
  assert.ok(sources.every((s) => typeof s.excerpt === "string"));
});

test("marcadores: a limpeza troca o rótulo pelo número, junta repetidos e tira rótulo inventado", () => {
  const cite = citationMap(posts, web, documents);
  assert.equal(cleanAnswer("Gera quatro células [D1]. Ocorre na prófase I [D2][D1].", cite), "Gera quatro células⟦5⟧. Ocorre na prófase I⟦5⟧.");
  assert.equal(cleanAnswer("Como diz o guia [P1] e o site [E1], mas não [P7].", cite), "Como diz o guia⟦1⟧ e o site⟦6⟧, mas não.");
  assert.equal(cleanAnswer("Sem cite o rótulo sai [D1]."), "Sem cite o rótulo sai.");
});

test("marcadores: no streaming, o rótulo cortado entre pedaços vira marcador do mesmo jeito", () => {
  const cleaner = createAnswerCleaner(citationMap(posts, web, documents));
  const parts = ["A meiose gera quatro células ha", "ploides a partir de uma diploide [", "D1]. O crossing-over ocorre na prófase I [D", "2]. Fim da resposta, com folga para o corte final do texto."];
  const out = parts.map((p) => cleaner.push(p)).join("") + cleaner.flush();
  assert.match(out, /diploide⟦5⟧\. O crossing-over ocorre na prófase I⟦5⟧\./);
  assert.doesNotMatch(out, /\[D/);
});
