import "server-only";
import { completeChat, type AiMessage, type AiOptions } from "@/server/ai";
import { cleanAnswer } from "@/server/kally/clean";

/**
 * Formato das skills que o app desenha com um componente próprio (prova anti-cola e flashcards). Na bateria das skills
 * 2.0.0 (28/11/2026), cerca de 1 em 3 provas saía como texto comum ("### Questão 1", "A) B) C)", gabarito à vista),
 * nas duas versões da skill: o modo prova (embaralhar, esconder o gabarito, recomeçar ao sair da tela) não funcionava.
 * Regra no prompt não resolveu; aqui o servidor confere e, se o bloco não veio, pede a mesma resposta no formato certo,
 * uma vez, antes de a pessoa usar. A tela recebe a versão nova (evento `replace`).
 */

type BlockSpec = { block: string; what: string; format: string };

const SPECS: Record<string, BlockSpec> = {
  "provas-anticola": {
    block: "prova",
    what: "a prova",
    format:
      "```prova\ntitulo: Nome da prova\ntempo: minutos (só se a pessoa falou em tempo)\n? Enunciado da questão\n- alternativa errada\n* alternativa certa\n- alternativa errada\n- alternativa errada\n= conta (só nas questões numéricas, ex.: 120/2)\n> Por que a certa é a certa.\n```\nQuatro alternativas por questão, exatamente uma com *, sem LaTeX, sem \"A) B) C)\", sem títulos de questão e sem gabarito fora do bloco.",
  },
  flashcards: {
    block: "flashcards",
    what: "os cartões",
    format: "```flashcards\ntema: Assunto em até 5 palavras\nF: Frente do cartão (uma pergunta)\nV: Verso (a resposta, curta)\n\nF: Frente do próximo cartão\nV: Verso\n```\nSem tabela, sem \"Frente:\"/\"Verso:\" em negrito e sem numerar os cartões.",
  },
};

/** O bloco que falta na resposta desta skill, ou null se está tudo certo (ou se a skill não tem bloco próprio). */
export function missingBlock(skill: string | null, answer: string): BlockSpec | null {
  const spec = skill ? SPECS[skill] : undefined;
  if (!spec || !answer.trim()) return null;
  return new RegExp("```" + spec.block + "\\b").test(answer) ? null : spec;
}

export async function repairBlock(input: { skill: string | null; answer: string; prompt: AiMessage[]; target: "coding" | "remote" | "local" | "api"; api?: AiOptions["api"]; signal: AbortSignal; send: (event: Record<string, unknown>) => void }) {
  const spec = missingBlock(input.skill, input.answer);
  if (!spec || input.signal.aborted) return { answer: input.answer, repaired: false, tried: false };
  input.send({ status: `Colocando ${spec.what} no formato do app.`, step: "formato-bloco" });
  const messages: AiMessage[] = [
    ...input.prompt,
    { role: "assistant", content: input.answer },
    {
      role: "system",
      content: `A resposta acima saiu sem o bloco \`\`\`${spec.block}, e o app só funciona com ${spec.what} dentro dele. Refaça a resposta inteira com o mesmo conteúdo (mesmos itens, mesma quantidade), agora neste formato exato:\n${spec.format}\nFora do bloco, no máximo uma frase antes e uma depois.`,
    },
  ];
  const options = { target: input.target, api: input.api, temperature: 0.2, maxTokens: 6_000, timeoutMs: 120_000, signal: input.signal, think: false };
  let fixed = await completeChat(messages, options).catch(() => "");
  // Segunda tentativa, mais simples: só converter o texto pronto, sem o prompt longo da conversa (na bateria de 28/11,
  // 2 de 7 consertos com o contexto inteiro voltaram ainda sem o bloco).
  if ((missingBlock(input.skill, fixed) || !fixed.trim()) && !input.signal.aborted) {
    fixed = await completeChat(
      [
        { role: "system", content: `Converta o texto da pessoa para o formato abaixo, sem mudar o conteúdo (mesmos itens, mesma quantidade; um verso longo pode virar dois cartões). Responda só com uma frase curta e o bloco.\n${spec.format}` },
        { role: "user", content: input.answer },
      ],
      options,
    ).catch(() => "");
  }
  if (missingBlock(input.skill, fixed) || !fixed.trim()) return { answer: input.answer, repaired: false, tried: true };
  const answer = cleanAnswer(fixed);
  input.send({ replace: answer });
  return { answer, repaired: true, tried: true };
}
