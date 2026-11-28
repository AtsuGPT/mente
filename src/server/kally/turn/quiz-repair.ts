import "server-only";
import { completeChat, type AiMessage, type AiOptions } from "@/server/ai";
import { cleanAnswer } from "@/server/kally/clean";
import { checkQuizzes } from "@/server/kally/quiz-check";

/**
 * Questões montadas pela Kally (```quiz): cada "= conta" é calculada à parte e conferida com a alternativa marcada
 * (quiz-check.ts). Divergência: a Kally refaz as questões (com raciocínio) antes de a pessoa responder, até duas vezes,
 * e o texto na tela é trocado pelo corrigido (evento `replace`). Devolve a resposta final e o relatório da conferência.
 */
export async function repairQuizzes(input: { answer: string; prompt: AiMessage[]; target: "coding" | "remote" | "local" | "api"; api?: AiOptions["api"]; signal: AbortSignal; send: (event: Record<string, unknown>) => void }) {
  let { answer } = input;
  const { send, signal } = input;
  let check = checkQuizzes(answer);
  let report = { checked: check.checked, problems: check.problems.length, rounds: 0 };
  for (let round = 0; check.problems.length && round < 2 && !signal.aborted; round++) {
    send({ status: `Conferi as contas das questões e vou corrigir antes de você responder: ${check.problems[0].text}.`, step: `quiz-conserto-${round}` });
    const fixMessages: AiMessage[] = [
      ...input.prompt,
      { role: "assistant", content: answer },
      { role: "system", content: `As questões acima foram conferidas por um cálculo independente e têm problemas:\n- ${check.problems.map((p) => p.text).join("\n- ")}\nRefaça a resposta inteira com as questões corrigidas: recalcule cada resposta a partir do enunciado, marque com * a alternativa que tem exatamente esse valor, deixe as outras com valores diferentes e escreva, logo depois das alternativas de cada questão numérica, a linha "= conta" (a conta em JavaScript com os números do enunciado, ex.: = 1500*3*30/1000). Mesmo assunto e mesmo formato, com o mesmo bloco (\`\`\`quiz ou \`\`\`prova) da resposta acima.` },
    ];
    const fixOptions = { target: input.target, api: input.api, temperature: 0.2, maxTokens: 6_000, timeoutMs: 120_000, signal };
    // Com raciocínio; se vier vazio (o modelo gastou os tokens pensando) ou sem o quiz, de novo sem ele.
    let fixed = await completeChat(fixMessages, { ...fixOptions, think: true }).catch(() => "");
    if (!/```(quiz|prova)/.test(fixed)) fixed = await completeChat(fixMessages, { ...fixOptions, think: false }).catch(() => "");
    if (!/```(quiz|prova)/.test(fixed)) break;
    answer = cleanAnswer(fixed);
    check = checkQuizzes(answer);
    report = { checked: check.checked, problems: check.problems.length, rounds: round + 1 };
    send({ replace: answer });
  }
  return { answer, report };
}
