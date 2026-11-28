import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUIZ_FORMAT_RULE, QUIZ_RULE_BUILTIN, quizRule } from "@/server/kally/help";
import { parseSkill, resetSkills, skillInstructions, skillsStatus } from "@/server/kally/skills";

test("skills: a skill provas carrega da cópia local e vale no lugar da regra do código", () => {
  resetSkills();
  const skill = skillInstructions("provas") ?? "";
  // A 1.0.0 era o texto antigo palavra por palavra; a 1.1.0 acrescenta onde vai a linha "= conta".
  assert.ok(skill.startsWith(QUIZ_FORMAT_RULE.slice(0, 200)));
  assert.match(skill, /Essa linha é só dela, depois das alternativas e antes da explicação/);
  assert.notEqual(quizRule(), QUIZ_RULE_BUILTIN);
  assert.ok(quizRule().startsWith(skill));
  assert.deepEqual(skillsStatus().skills.map((s) => `${s.name}@${s.version}:${s.source}`), ["provas@1.3.0:local"]);
});

test("skills: KALLY_SKILLS=0 desliga e a regra do código assume", () => {
  process.env.KALLY_SKILLS = "0";
  try {
    assert.equal(skillInstructions("provas"), null);
    assert.equal(quizRule(), QUIZ_RULE_BUILTIN);
  } finally {
    delete process.env.KALLY_SKILLS;
  }
});

test("skills: o leitor só aceita o nome esperado, a seção de instruções e o limite de tamanho", () => {
  const ok = "---\nnome: teste\nversao: 2.1.0\n---\n\n# Teste\n\n## Instruções\n\nFaça X.\n```quiz\n## isto é do bloco, não um título\n```\n\n## Outra seção\n\nnão entra";
  const skill = parseSkill(ok, "teste", "local");
  assert.equal(skill?.version, "2.1.0");
  assert.equal(skill?.instructions, "Faça X.\n```quiz\n## isto é do bloco, não um título\n```");
  assert.equal(parseSkill(ok, "outra", "local"), null);
  assert.equal(parseSkill(ok.replace("## Instruções", "## Notas"), "teste", "local"), null);
  assert.equal(parseSkill(ok.replace("Faça X.", "x".repeat(13_000)), "teste", "local"), null);
  assert.equal(parseSkill("sem cabeçalho", "teste", "local"), null);
});

test("skills: a bateria da skill provas é um JSON válido com casos verificáveis", () => {
  const battery = JSON.parse(readFileSync("skills/provas/bateria.json", "utf8")) as { casos: { id: string; mensagem: string; verificar: string[] }[] };
  assert.ok(battery.casos.length >= 10);
  const known = new Set(["quiz", "tema", "uma_certa", "opcoes", "explicacao", "sem_latex", "contas", "contas_certas", "perguntas"]);
  for (const c of battery.casos) for (const v of c.verificar) assert.ok(known.has(v), `${c.id}: verificação desconhecida ${v}`);
});
