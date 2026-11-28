import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUIZ_FORMAT_RULE, QUIZ_RULE_BUILTIN, quizRule } from "@/server/kally/help";
import { parseSkill, resetSkills, skillInstructions, skillsStatus } from "@/server/kally/skills";

test("skills: a skill provas carrega da cópia local e vale no lugar da regra do código", () => {
  resetSkills();
  const skill = skillInstructions("provas") ?? "";
  // A 1.0.0 era o texto antigo palavra por palavra; as seguintes ajustam onde vai a linha "= conta".
  assert.ok(skill.startsWith(QUIZ_FORMAT_RULE.slice(0, 200)));
  assert.match(skill, /Essa linha é só dela, depois das alternativas e antes da explicação/);
  assert.notEqual(quizRule(), QUIZ_RULE_BUILTIN);
  assert.ok(quizRule().startsWith(skill));
  assert.ok(skillsStatus().skills.some((s) => s.name === "provas" && s.version === "2.0.0" && s.source === "local"));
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

test("skills: o leitor segue o padrão aberto (name, description, metadata) e os limites", () => {
  const ok = [
    "---",
    "name: teste",
    "description: Faz X quando pedem X.",
    "metadata:",
    "  version: 2.1.0",
    "  when: sempre",
    "---",
    "",
    "# Teste",
    "",
    "## Instruções",
    "",
    "Faça X.",
    "```quiz",
    "## isto é do bloco, não um título",
    "```",
    "",
    "## Outra seção",
    "",
    "não entra",
  ].join("\n");
  const skill = parseSkill(ok, "teste", "local");
  assert.equal(skill?.version, "2.1.0");
  assert.equal(skill?.when, "sempre");
  assert.equal(skill?.instructions, ["Faça X.", "```quiz", "## isto é do bloco, não um título", "```"].join("\n"));
  assert.equal(parseSkill(ok, "outra", "local"), null);
  // Sem a seção "## Instruções" (skill de outro criador): o corpo inteiro vale.
  const third = parseSkill(ok.replace("## Instruções", "## Notas"), "teste", "local");
  assert.ok(third?.instructions.startsWith("# Teste") && third.instructions.endsWith("não entra"));
  assert.equal(parseSkill(ok.replace("description: Faz X quando pedem X.\n", ""), "teste", "local"), null);
  assert.equal(parseSkill(ok.replace("Faça X.", "x".repeat(13_000)), "teste", "local"), null);
  assert.equal(parseSkill("sem cabeçalho", "teste", "local"), null);
  // Descrição em várias linhas (YAML ">"), comum nas skills de outros criadores.
  const folded = ["---", "name: teste", "description: >", "  Faz X quando", "  pedem X.", "---", "", "Corpo."].join("\n");
  assert.equal(parseSkill(folded, "teste", "local")?.description, "Faz X quando pedem X.");
});

test("skills: a bateria da skill provas é um JSON válido com casos verificáveis", () => {
  const battery = JSON.parse(readFileSync("skills/provas/bateria.json", "utf8")) as { casos: { id: string; mensagem: string; verificar: string[] }[] };
  assert.ok(battery.casos.length >= 10);
  const known = new Set(["quiz", "tema", "uma_certa", "opcoes", "explicacao", "sem_latex", "contas", "contas_certas", "perguntas"]);
  for (const c of battery.casos) for (const v of c.verificar) assert.ok(known.has(v), `${c.id}: verificação desconhecida ${v}`);
});
