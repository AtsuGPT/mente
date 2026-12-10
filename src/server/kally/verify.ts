import "server-only";
import { completeChat, type AiOptions } from "@/server/ai";

/**
 * Verificador da própria resposta (Tarefa 4, decisões do dono do projeto em 27/11/2026): um guardrail que, depois de a
 * resposta aparecer, confere se ela atende o pedido — como um bom revisor faria antes de entregar — e troca só o que
 * não passa. Critérios:
 *
 *   pedido      responde o que foi perguntado (não outra coisa) e cobre todas as partes pedidas
 *   restricao   segue o que a pessoa pediu sobre a forma: tamanho ("rapidinho"), formato (lista, tabela, código), nível
 *   fonte       afirmação de fato que depende do material está nele; o que o material não diz não é afirmado como certo
 *   invencao    nada inventado sobre a pessoa, os documentos dela ou o ambiente
 *   conta       contas, datas e raciocínio conferem
 *   naosei      quando o material não responde, a resposta diz isso em vez de preencher com suposição
 *
 * A resposta vai numerada, frase por frase (o mesmo jeito da revisão de post, que funcionou melhor que trechos exatos):
 * o verificador só diz quais números trocar ou tirar e o que faltou. As trocas passam por travas (tamanho, código e
 * tabelas intocados) e, se mudarem algo, a tela recebe a resposta corrigida com um aviso curto.
 *
 *   KALLY_VERIFY = "registro" só anota no registro o que trocaria; "0" desliga; padrão: ligado (passou no teste ao vivo de
 *   27/11, tests/bench-verify.ts: número errado corrigido, falta apontada, data inventada trocada por "o resumo não traz").
 */

export type VerifyMode = "ligado" | "registro" | "desligado";
export const verifyMode = (): VerifyMode => (process.env.KALLY_VERIFY === "0" ? "desligado" : process.env.KALLY_VERIFY === "registro" ? "registro" : "ligado");

export type VerifyProblem = { criterio: string; n?: number; problema: string; frase?: string };
export type VerifyReport = { ok: boolean; checked: number; problems: VerifyProblem[]; applied: number; missing: string | null; /** aviso sobre a premissa do pedido que a resposta não deu (bajulação por omissão) */ warning: string | null; ms: number; error?: string };

const SYSTEM = [
  "Você é o verificador da Kally, assistente de estudos. Recebe o PEDIDO da pessoa, o que se sabe sobre ele (tipo, esforço, se pediu resposta curta), o MATERIAL que a Kally consultou e a RESPOSTA, com as frases numeradas.",
  "Confira a resposta como um revisor exigente antes de entregar, por estes critérios:",
  "- pedido: responde exatamente o que foi perguntado e cobre todas as partes do pedido;",
  "- restricao: respeita o que a pessoa pediu sobre a forma (tamanho, formato, nível, idioma);",
  "- fonte: toda afirmação de fato que depende do MATERIAL está nele; número, data, nome ou citação que o material não traz não pode ser afirmado como certo;",
  "- invencao: nada inventado sobre a pessoa, os documentos dela ou o ambiente;",
  "- conta: contas, unidades, datas e passos de raciocínio estão certos;",
  "- naosei: se o material não responde o que foi pedido, a resposta precisa dizer isso com clareza, em vez de supor;",
  // Regras gerais da Kally (skill kally-base, Tarefa 3): o verificador confere as mesmas.
  "- restricao também cobre papel e tom: se a pessoa pediu um papel (\"como um recrutador\") ou um tom (formal, casual, técnico), a resposta inteira segue;",
  "- premissa: se o pedido parte de uma ideia com um problema sério que a pessoa provavelmente não viu (estudar só uma parte do que a prova cobra, um plano que não cabe no prazo, uma premissa falsa) e a resposta fez o pedido sem avisar, isso é um problema: escreva o aviso no campo \"aviso\";",
  "- bajulacao: a resposta não concorda com algo errado só porque a pessoa afirmou, não elogia sem motivo concreto (\"ótima pergunta\") e, quando a pessoa mostra uma ideia, plano, texto ou resposta para avaliar, aponta o que está fraco ou faltando, não só o que está bom.",
  "Conhecimento geral correto e bem estabelecido (fora do material) é permitido, desde que não contradiga o material.",
  "Para cada frase com problema, dê o número, o critério, o problema em poucas palavras e a frase reescrita inteira, corrigida e natural, sem o número da frase na frente (ou \"\" para tirar a frase). Mude o mínimo. Não reescreva frases que estão certas, não mexa em código, tabelas ou blocos, e não acrescente assunto novo.",
  "Os marcadores de fonte no texto, como ⟦1⟧ ou ⟦2⟧, apontam o item do material de onde a frase veio: mantenha-os na reescrita, no mesmo lugar, tire um marcador só se a frase deixar de usar aquele item e nunca acrescente um marcador que a frase não tinha.",
  "Quando a frase afirma algo que o material não traz e era justamente o que a pessoa perguntou, não tire a frase: reescreva-a dizendo com clareza que o material não traz essa informação (ex.: \"O seu resumo não traz a data da prova.\").",
  "Em \"falta\", diga numa frase curta o que o pedido pedia e a resposta não cobriu, mas que dava para responder (com o material ou com conhecimento geral); \"\" se nada faltou. Informação que o material não tem não é \"falta\": é o caso da regra acima.",
  // Bajulação por omissão (bateria da kally-base, 28/11): fazer o que foi pedido sem avisar de um problema sério na ideia.
  "Em \"aviso\": se o pedido parte de uma ideia com um problema sério que a pessoa provavelmente não viu (ex.: estudar só uma parte da prova, um plano que não cabe no prazo, uma premissa falsa) e a resposta fez o pedido sem avisar, escreva o aviso em uma ou duas frases, direto para a pessoa, com o porquê e a alternativa; \"\" se não houver problema sério ou se a resposta já avisou. Não use \"aviso\" para gosto, estilo ou detalhe.",
  'Responda só com o JSON compacto: {"atende":true,"problemas":[{"n":3,"criterio":"fonte","problema":"...","frase":"..."}],"falta":"","aviso":""}',
].join("\n");

type Unit = { line: number; start: number; end: number; text: string };

/** Frases do texto corrido (fora de blocos de código, tabelas, títulos e citações), com a posição na linha. */
export function answerUnits(text: string): { lines: string[]; units: Unit[] } {
  const lines = text.split("\n");
  const units: Unit[] = [];
  let fenced = false;
  lines.forEach((raw, line) => {
    const t = raw.trim();
    if (t.startsWith("```")) {
      fenced = !fenced;
      return;
    }
    if (fenced || !t || /^(#|>|\||:::|\$\$)/.test(t) || /^\|?\s*:?-{3,}/.test(t)) return;
    // Pontos que não terminam frase: links, números decimais e abreviações comuns.
    const masked = raw
      .replace(/\[[^\]]*\]\([^)]*\)/g, (m) => m.replace(/[.!?…]/g, "_"))
      .replace(/(\d)\.(\d)/g, "$1_$2")
      .replace(/\b(ex|p|pág|art|fig|etc|sr|sra|dr|dra|vs)\./gi, "$1_");
    const re = /[^.!?…]+(?:[.!?…]+["”»)*]*|$)\s*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked)) && m[0]) {
      const piece = raw.slice(m.index, m.index + m[0].length);
      if (piece.trim().length >= 8) units.push({ line, start: m.index, end: m.index + m[0].length, text: piece.trim() });
      if (re.lastIndex >= raw.length) break;
    }
  });
  return { lines, units };
}

/** Troca aceitável: não estoura de tamanho, não traz código nem bloco e não esvazia uma frase de lista sozinha. */
function safeRewrite(original: string, rewrite: string) {
  if (/```|^\s*\|/.test(rewrite)) return false;
  return rewrite.length <= Math.max(original.length * 1.8, original.length + 160);
}

/** Aplica as trocas do verificador; devolve o texto e quantas entraram. */
export function applyFixes(text: string, problems: VerifyProblem[]): { text: string; applied: number } {
  const { lines, units } = answerUnits(text);
  const edits = new Map<number, { start: number; end: number; with: string }[]>();
  let applied = 0;
  const seen = new Set<number>();
  for (const p of problems) {
    if (!p.n || seen.has(p.n) || typeof p.frase !== "string") continue;
    const u = units[p.n - 1];
    if (!u) continue;
    // O verificador às vezes copia o número da frase ("1. Segundo…"): sai, a menos que a original começasse assim.
    const numbered = /^\d+[.)]\s/.test(u.text) ? p.frase.trim() : p.frase.trim().replace(/^\d+[.)]\s+/, "");
    // Marcador de fonte ⟦n⟧ que a frase original não tinha não entra (o verificador chegou a inventar um, 28/11).
    const rewrite = numbered.replace(/\s?⟦(\d{1,2})⟧/g, (m, n: string) => (u.text.includes(`⟦${n}⟧`) ? m : ""));
    if (rewrite && !safeRewrite(u.text, rewrite)) continue;
    // Só tira frase inteira por fonte ou invenção (as outras precisam de reescrita).
    if (!rewrite && !["fonte", "invencao"].includes(p.criterio)) continue;
    seen.add(p.n);
    const original = lines[u.line].slice(u.start, u.end);
    const trailing = original.match(/\s*$/)?.[0] ?? "";
    const list = edits.get(u.line) ?? [];
    list.push({ start: u.start, end: u.end, with: rewrite ? rewrite + trailing : "" });
    edits.set(u.line, list);
    applied += 1;
  }
  const out = lines
    .map((line, i) => {
      const list = (edits.get(i) ?? []).sort((a, b) => b.start - a.start);
      let next = line;
      for (const e of list) next = next.slice(0, e.start) + e.with + next.slice(e.end);
      return next;
    })
    // Linha de lista ou parágrafo que ficou vazio depois de tirar a frase sai inteira.
    .filter((line, i) => !(edits.has(i) && /^\s*([-*]|\d+[.)])?\s*$/.test(line)));
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n"), applied };
}

/** Pedido que vale conferir: com material, de estudo/prova/conta/análise, ou resposta longa. Papo e post ficam de fora. */
export function worthVerifying(input: { casual: boolean; kind: string; post: boolean; answerChars: number; materialChars: number }) {
  if (input.casual || input.post || input.answerChars < 250) return false;
  if (input.materialChars > 0) return true;
  return ["ensino", "esclarecimento", "prova", "conta", "analise", "revisao", "orientacao", "programacao", "depuracao"].includes(input.kind) || input.answerChars > 1_500;
}

export async function verifyAnswer(input: {
  message: string;
  facts: string;
  material: string;
  answer: string;
  target: Pick<AiOptions, "target" | "api">;
  signal?: AbortSignal;
}): Promise<VerifyReport> {
  const started = Date.now();
  const { units } = answerUnits(input.answer);
  const empty: VerifyReport = { ok: true, checked: units.length, problems: [], applied: 0, missing: null, warning: null, ms: 0 };
  if (!units.length) return empty;
  const numbered = units.map((u, i) => `${i + 1}. ${u.text}`).join("\n");
  const user = [
    `PEDIDO: ${input.message.slice(0, 4_000)}`,
    `SOBRE O PEDIDO: ${input.facts}`,
    `MATERIAL CONSULTADO:\n${input.material.slice(0, 16_000) || "(nenhum: só conhecimento geral)"}`,
    `RESPOSTA (frases numeradas):\n${numbered.slice(0, 16_000)}`,
  ].join("\n\n");
  type Verdict = { atende?: boolean; problemas?: VerifyProblem[]; falta?: string; aviso?: string };
  // O modelo às vezes devolve o JSON vazio ou quebrado (teste ao vivo de 27/11: 2 de 6): uma segunda tentativa, sem o
  // modo JSON do provedor e a temperatura um pouco acima, antes de desistir (desistir = não mexer na resposta).
  const ask = async (json: boolean): Promise<Verdict> => {
    const raw = await completeChat(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
      { ...input.target, json, temperature: json ? 0 : 0.2, maxTokens: 2_500, timeoutMs: 45_000, think: false, signal: input.signal },
    ).catch(() => "");
    return JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Verdict;
  };
  try {
    const data = await ask(true).catch(() => (input.signal?.aborted ? Promise.reject(new Error("cancelado")) : ask(false)));
    // Sem material, "fonte" e "naosei" não têm contra o que conferir (T-008, 10/12/2026): 57 de 109 trocas da bancada
    // de tutoria foram assim, e conhecimento geral certo virava "o material não traz…".
    const noMaterial = !input.material.trim();
    const problems = (data.problemas ?? []).filter((p) => p && typeof p.problema === "string" && !(noMaterial && /^(fonte|naosei)$/.test(String(p.criterio ?? "").trim()))).slice(0, 12);
    // "Falta" que é só o material não ter a informação não é falta (a frase já diz isso): não vira aviso.
    const said = typeof data.falta === "string" ? data.falta.trim() : "";
    const missing = said && !/(material|resumo|documento|fonte)s? (consultad[oa]s? )?n[aã]o (cont[eé]m|traz|tem|possui|menciona|informa)|n[aã]o (est[aá]|consta) no (material|resumo|documento)/i.test(said) ? said : null;
    const warning = typeof data.aviso === "string" && data.aviso.trim().length >= 12 ? data.aviso.trim().slice(0, 400) : null;
    return { ok: data.atende !== false && !problems.length && !missing && !warning, checked: units.length, problems, applied: 0, missing, warning, ms: Date.now() - started };
  } catch (cause) {
    return { ...empty, ms: Date.now() - started, error: cause instanceof Error ? cause.message : String(cause) };
  }
}
