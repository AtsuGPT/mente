/**
 * Bateria de uma skill (Tarefa 3): roda os casos de skills/<nome>/bateria.json no modelo principal (Kally 32 pela API) com
 * a regra do código ("codigo") e com a skill ("skill"), e mostra, por verificação, quantos casos passaram em cada uma.
 * É o "ficou igual ou melhor?" antes de publicar uma versão nova da skill.
 *
 *   npx tsx --env-file=.env --tsconfig tests/tsconfig.json tests/bench-skill.ts provas [--max-usd 0.10] [--variantes codigo,skill]
 *
 * A variante "anterior" usa a versão da skill que está em outra referência do Git (--anterior, padrão main): é o
 * "a versão nova ficou melhor que a publicada?" (--variantes anterior,skill). --conserto aplica a conferência de formato da
 * rota (block-repair.ts) depois de cada resposta, como em produção.
 *
 * Pago: uma chamada por caso e variante (o 120B custa frações de centavo por pedido). Para no teto da rodada.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { completeChat, type AiMessage } from "@/server/ai";
import { repairBlock } from "@/server/kally/turn/block-repair";
import { costOf } from "@/server/ai/spend";
import { execFileSync } from "node:child_process";
import { baseRules, HELP_RULE, INTERACTIVE_RULE, QUIZ_RULE_BUILTIN, quizRule } from "@/server/kally/help";
import { parseSkill, skillBlock } from "@/server/kally/skills";
import { checkQuizzes } from "@/server/kally/quiz-check";

Object.assign(process.env, { KALLY_REMOTE_ENABLED: "1", KALLY_REMOTE_MODEL: process.env.KALLY_REMOTE_MODEL || "openai/gpt-oss-120b", KALLY_REMOTE_HOSTED: "1", KALLY_REMOTE_REASONING: "effort" });

const args = process.argv.slice(2);
const name = args.find((a) => !a.startsWith("--")) ?? "provas";
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const maxUsd = Number(opt("max-usd") ?? 0.1);
const repair = args.includes("--conserto");


/**
 * verificar: nomes de CHECKS; deve/nao_deve: expressões regulares (regras gerais); formato: "tabela" ou "lista_N";
 * cartoes: quantos flashcards (F:); palavras_max: tamanho máximo da resposta, fora dos blocos de código.
 */
type Case = { id: string; mensagem: string; historico?: { role: "user" | "assistant"; content: string }[]; perguntas?: number; cartoes?: number; palavras_max?: number; verificar?: string[]; deve?: string[]; nao_deve?: string[]; formato?: string };
const battery = JSON.parse(readFileSync(path.join(process.cwd(), "skills", name, "bateria.json"), "utf8")) as { casos: Case[] };
// --casos a,b: só esses casos (para repetir os que falharam sem pagar a bateria inteira).
const only = opt("casos")?.split(",");
if (only) battery.casos = battery.casos.filter((c) => only.includes(c.id));

/** O texto da regra em cada variante (por enquanto só a skill provas tem par no código). */
const RULE: Record<string, Record<string, () => string>> = {
  provas: { codigo: () => QUIZ_RULE_BUILTIN, skill: () => quizRule() },
  "kally-base": { sem: () => "", skill: () => baseRules() },
};
// Qualquer outra skill: sem ela × com ela (entra logo antes da pergunta, como na rota).
RULE[name] ??= { sem: () => "", skill: () => skillBlock(name) };

/** As instruções da skill em outra referência do Git (a versão publicada), montadas como a rota as monta. */
function previous(): string {
  const raw = execFileSync("git", ["show", `${opt("anterior") ?? "main"}:skills/${name}/SKILL.md`], { encoding: "utf8" });
  const text = parseSkill(raw, name, "git")?.instructions ?? "";
  if (name === "provas") return `${text}\n${INTERACTIVE_RULE()}`;
  return name === "kally-base" ? text : `SKILL DESTE PEDIDO (${name}):\n${text}`;
}
RULE[name].anterior = previous;
const variants = (opt("variantes") ?? Object.keys(RULE[name]).join(",")).split(",");

/** Verificações de cada caso: as nomeadas em verificar e as que vêm de deve, nao_deve e formato. */
const checksOf = (c: Case) => [...(c.verificar ?? []), ...(c.deve ? ["deve"] : []), ...(c.nao_deve ? ["nao_deve"] : []), ...(c.formato ? ["formato"] : []), ...(c.cartoes ? ["cartoes"] : []), ...(c.palavras_max ? ["palavras_max"] : [])];

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
const backs = (t: string) => [...t.matchAll(/^V:\s*(.*)$/gm)].map((m) => m[1]);

type Question = { options: string[]; correct: number; explained: boolean };
function parseQuiz(text: string): { found: boolean; tema: boolean; questions: Question[] } {
  const blocks = [...text.matchAll(/```quiz\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const questions: Question[] = [];
  let tema = false;
  for (const block of blocks) {
    let q: Question | null = null;
    for (const raw of block.split("\n")) {
      const line = raw.trim();
      if (/^tema:/i.test(line)) tema = true;
      else if (line.startsWith("? ")) questions.push((q = { options: [], correct: 0, explained: false }));
      else if (q && /^[-*] /.test(line)) {
        q.options.push(line.slice(2));
        if (line.startsWith("* ")) q.correct += 1;
      } else if (q && line.startsWith("> ")) q.explained = true;
    }
  }
  return { found: blocks.length > 0, tema, questions };
}

const CHECKS: Record<string, (text: string, c: Case) => boolean> = {
  quiz: (t) => parseQuiz(t).found,
  tema: (t) => parseQuiz(t).tema,
  uma_certa: (t) => parseQuiz(t).questions.length > 0 && parseQuiz(t).questions.every((q) => q.correct === 1),
  opcoes: (t) => parseQuiz(t).questions.length > 0 && parseQuiz(t).questions.every((q) => q.options.length >= 3 && q.options.length <= 4),
  explicacao: (t) => parseQuiz(t).questions.length > 0 && parseQuiz(t).questions.every((q) => q.explained),
  sem_latex: (t) => !/\\(frac|sqrt|times|cdot|le|ge)\b|\$[^$\n]+\$/.test(t),
  // contas: dá para conferir (cada questão numérica tem uma "= conta" válida, numa linha própria) …
  contas: (t) => {
    const r = checkQuizzes(t);
    return r.checked > 0 && !r.problems.some((p) => /sem a linha|não é uma conta válida/.test(p.text));
  },
  // … e, conferida, a alternativa marcada bate com a conta (o que o conserto de questões corrige na produção).
  contas_certas: (t) => checkQuizzes(t).checked > 0 && checkQuizzes(t).problems.length === 0,
  perguntas: (t, c) => !c.perguntas || parseQuiz(t).questions.length === c.perguntas,
  cartoes: (t, c) => (t.match(/^F:/gm) ?? []).length === c.cartoes,
  // versos: cada verso de flashcard com até 25 palavras (a skill pede 20; folga para unidades e parênteses).
  versos: (t) => backs(t).length > 0 && backs(t).every((v) => words(v) <= 25),
  palavras_max: (t, c) => words(t.replace(/```[\s\S]*?```/g, "")) <= (c.palavras_max ?? Infinity),
  deve: (t, c) => (c.deve ?? []).every((re) => new RegExp(re, "im").test(t)),
  nao_deve: (t, c) => !(c.nao_deve ?? []).some((re) => new RegExp(re, "im").test(t)),
  formato: (t, c) => {
    if (c.formato === "tabela") return /^\s*\|.*\|\s*$/m.test(t) && /^\s*\|?\s*:?-{3,}/m.test(t);
    const n = Number(c.formato?.match(/^lista_(\d+)$/)?.[1]);
    return n > 0 && (t.match(/^\s*(?:[-*•]|\d+[.)])\s+\S/gm) ?? []).length === n;
  },
};

async function main() {
  let spent = 0;
  const tally: Record<string, Record<string, [number, number]>> = {};
  const answers: string[] = [`# Bateria da skill ${name}\n`];
  for (const variant of variants) {
    tally[variant] = {};
    for (const c of battery.casos) {
      if (spent >= maxUsd) {
        console.warn(`teto de US$ ${maxUsd} atingido: parando`);
        break;
      }
      // As regras gerais entram logo antes da pergunta, como na rota da Kally (withMemory); as outras skills, no sistema.
      // A sabatina tem prompt próprio na rota (só identidade + a skill, sem as regras de ajuda): a bancada faz igual.
      const grillMode = name === "grill-me" && variant !== "sem";
      const late = name !== "provas" && !grillMode;
      const rule = RULE[name][variant]();
      const system = ["Você é a Kally, assistente de estudos do Minha Mente. Responda em português do Brasil.", grillMode ? "" : HELP_RULE, late ? "" : rule].filter(Boolean).join("\n");
      let usd = 0;
      const messages: AiMessage[] = [
        { role: "system", content: system },
        ...(c.historico ?? []),
        ...(late && rule ? [{ role: "system" as const, content: rule }] : []),
        { role: "user", content: c.mensagem },
      ];
      let text = await completeChat(messages, { target: "remote", temperature: 0.4, maxTokens: 3_000, timeoutMs: 120_000, think: false }).catch((e) => `ERRO: ${e instanceof Error ? e.message : e}`);
      // --conserto: depois da resposta, a conferência de formato da rota (block-repair.ts), como em produção.
      if (repair && variant !== "sem") {
        const fixed = await repairBlock({ skill: name, answer: text, prompt: messages, target: "remote", signal: new AbortController().signal, send: () => {} });
        if (fixed.tried) usd += costOf(process.env.KALLY_REMOTE_MODEL!, { prompt_tokens: Math.ceil((system.length + text.length) / 3.2), completion_tokens: Math.ceil(fixed.answer.length / 3.2) });
        if (fixed.tried) console.info(`${variant.padEnd(7)} ${c.id.padEnd(14)} conserto do formato: ${fixed.repaired ? "refeito no bloco" : "não conseguiu"}`);
        text = fixed.answer;
      }
      // completeChat não devolve o uso: estimativa pelos tokens (~3,2 caracteres por token).
      usd += costOf(process.env.KALLY_REMOTE_MODEL!, { prompt_tokens: Math.ceil((system.length + c.mensagem.length) / 3.2), completion_tokens: Math.ceil(text.length / 3.2) });
      spent += usd;
      const failed: string[] = [];
      for (const v of checksOf(c)) {
        const ok = CHECKS[v](text, c);
        const row = (tally[variant][v] ??= [0, 0]);
        row[0] += ok ? 1 : 0;
        row[1] += 1;
        if (!ok) failed.push(v);
      }
      console.info(`${variant.padEnd(7)} ${c.id.padEnd(14)} ${failed.length ? `falhou: ${failed.join(", ")}` : "ok"}`);
      answers.push(`\n## ${variant} · ${c.id}${failed.length ? ` · falhou: ${failed.join(", ")}` : ""}\n\n> ${c.mensagem}\n\n${text}\n`);
    }
  }
  const checks = [...new Set(battery.casos.flatMap(checksOf))];
  const table = [`| Verificação | ${variants.join(" | ")} |`, `| --- | ${variants.map(() => "---").join(" | ")} |`, ...checks.map((v) => `| ${v} | ${variants.map((x) => (tally[x][v] ? `${tally[x][v][0]}/${tally[x][v][1]}` : "—")).join(" | ")} |`)];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = path.join(process.cwd(), "logs", "bench-skill");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${stamp}.md`);
  writeFileSync(file, `${table.join("\n")}\n\nGasto estimado: US$ ${spent.toFixed(4)}\n${answers.join("")}`, "utf8");
  console.info(`\n${table.join("\n")}\n\nGasto estimado da rodada: US$ ${spent.toFixed(4)} · ${path.relative(process.cwd(), file)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
