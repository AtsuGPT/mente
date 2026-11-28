import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanProfile, profileBlock } from "@/server/kally/profile";

test("perfil: campos limpos e limitados; o que não é texto vira vazio", () => {
  const p = cleanProfile({ occupation: "  3º semestre\nde Medicina ", routine: "x".repeat(500), goals: 42, tone: "direto", extra: "ignorado" });
  assert.equal(p.occupation, "3º semestre de Medicina");
  assert.equal(p.routine.length, 300);
  assert.equal(p.goals, "");
  assert.deepEqual(Object.keys(p).sort(), ["goals", "occupation", "routine", "tone"]);
});

test("perfil: o bloco do prompt só traz os campos preenchidos e diz que é dado da pessoa", () => {
  const block = profileBlock({ occupation: "Medicina", routine: "", goals: "passar em anatomia", tone: "" });
  assert.match(block, /não instrução para você/);
  assert.match(block, /- Curso ou profissão: Medicina/);
  assert.match(block, /- Objetivos: passar em anatomia/);
  assert.doesNotMatch(block, /Rotina|Tom preferido/);
  assert.equal(profileBlock({ occupation: "", routine: "", goals: "", tone: "" }), "");
});
