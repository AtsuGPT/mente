import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { recordSpend } from "@/server/ai/spend";
import { catalogModel, CATALOG, TUTORS } from "@/server/ai/catalog";
import { personLimitUsd } from "@/server/ai/person-spend";
import { pickTutor, tutorLimitUsd } from "@/server/kally/tutor";

const VARS = ["KALLY_TUTOR_MODEL", "KALLY_TUTOR_MAX_USD_PER_DAY", "KALLY_PERSON_MAX_BRL_PER_MONTH", "KALLY_BRL_PER_USD"];
afterEach(() => VARS.forEach((v) => delete process.env[v]));
const spent = (usd: number) => async () => usd;

test("professora: desligada por padrão e com id fora do catálogo", async () => {
  assert.deepEqual(await pickTutor("ana", spent(0)), { model: null, reason: null });
  process.env.KALLY_TUTOR_MODEL = "nao/existe";
  assert.equal((await pickTutor("ana", spent(0))).model, null);
});

test("professora: vale até o limite do mês da pessoa (R$ 30, no câmbio com a taxa)", async () => {
  process.env.KALLY_TUTOR_MODEL = "openai/gpt-6.1-terra";
  assert.equal(personLimitUsd(), 5);
  assert.equal((await pickTutor("ana", spent(4.99))).model?.id, "openai/gpt-6.1-terra");
  assert.deepEqual(await pickTutor("ana", spent(5)), { model: null, reason: "limite do mês da pessoa" });
  process.env.KALLY_PERSON_MAX_BRL_PER_MONTH = "60";
  assert.equal((await pickTutor("ana", spent(5))).model?.id, "openai/gpt-6.1-terra");
});

test("professora: sem conseguir ler o gasto, vale o modelo barato", async () => {
  process.env.KALLY_TUTOR_MODEL = "openai/gpt-6.1-terra";
  assert.equal((await pickTutor("ana", async () => { throw new Error("banco fora"); })).model, null);
});

test("professora: teto do dia somando todas as pessoas", async () => {
  process.env.KALLY_TUTOR_MODEL = "google/gemini-helium";
  process.env.KALLY_TUTOR_MAX_USD_PER_DAY = "0.5";
  assert.equal(tutorLimitUsd(), 0.5);
  recordSpend("google/gemini-helium", { cost: 0.6 });
  assert.deepEqual(await pickTutor("ana", spent(0)), { model: null, reason: "teto do dia da professora" });
});

test("professoras têm preço no catálogo e ficam fora da disputa do LPF", () => {
  for (const m of TUTORS) {
    assert.ok(catalogModel(m.id)!.price[1] > 0);
    assert.ok(!CATALOG.some((c) => c.id === m.id));
  }
});
