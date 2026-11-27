import { test } from "node:test";
import assert from "node:assert/strict";
import { recordOutcome, routeLpf, type LpfSignals } from "@/server/kally/lpf";

const base: LpfSignals = {
  kind: "pergunta", competence: null, mode: "chat", casual: false, code: false, math: false, hard: false, deep: false,
  effort: "normal", brief: false, materialChars: 0, sources: 0, draftsPost: false, bigPost: false, promptTokens: 2_000,
};

test("LPF: papo vai para a econômica, análise para a complexa geral, código para o papel de código", () => {
  assert.equal(routeLpf({ ...base, kind: "casual", casual: true })?.model.id, "openai/gpt-oss-20b");
  const analise = routeLpf({ ...base, kind: "analise", competence: "analise" })!;
  assert.equal(analise.tier, "complexa");
  assert.equal(analise.model.id, "openai/gpt-oss-120b"); // o mais barato dos dois titulares do papel geral
  const codigo = routeLpf({ ...base, kind: "programacao", code: true })!;
  assert.equal(codigo.role, "codigo");
  assert.ok(["anthropic/claude-haiku-5.5", "deepseek/deepseek-v4.1-flash-1017"].includes(codigo.model.id));
});

test("LPF: contexto longo vai para o papel de documento; pedido enorme só fica registrado para a externa", () => {
  const doc = routeLpf({ ...base, kind: "analise", competence: "analise", promptTokens: 300_000, materialChars: 900_000 })!;
  assert.equal(doc.role, "documento");
  assert.equal(doc.tier, "complexa");
  assert.ok(doc.external && !doc.external.used && doc.external.wanted);
});

test("LPF: quem falha seguido sai da disputa da classe e o outro titular assume", () => {
  const s = { ...base, kind: "revisao" as const, mode: "revisar" };
  for (let i = 0; i < 4; i++) recordOutcome("openai/gpt-oss-120b", "revisao", { ok: false });
  const d = routeLpf(s)!;
  assert.equal(d.model.id, "openai/gpt-6-luna");
  assert.ok(d.candidates.some((c) => c.id === "openai/gpt-oss-120b" && c.skipped));
});
