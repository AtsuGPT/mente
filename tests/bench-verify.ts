/**
 * Verificador ao vivo (Tarefa 4): casos montados com erro conhecido, no modelo principal (Kally 32 pela API).
 * Custo: frações de centavo por caso.
 *   npx tsx --env-file=.env --tsconfig tests/tsconfig.json tests/bench-verify.ts
 */
import { applyFixes, verifyAnswer } from "@/server/kally/verify";

// O .env de dev não liga a Kally 32; a bateria usa a mesma configuração da produção (OpenRouter, GPT-OSS 120B).
Object.assign(process.env, { KALLY_REMOTE_ENABLED: "1", KALLY_REMOTE_MODEL: process.env.KALLY_REMOTE_MODEL || "openai/gpt-oss-120b", KALLY_REMOTE_HOSTED: "1", KALLY_REMOTE_REASONING: "effort" });

const CASES = [
  {
    id: "numero-errado-e-parte-faltando",
    message: "Segundo o meu resumo, quantas células a meiose gera e em que fase acontece o crossing-over? E qual a diferença para a mitose?",
    material: '[D1] "Resumo de biologia" (p. 2): A meiose produz quatro células haploides a partir de uma diploide. O crossing-over ocorre na prófase I. A mitose produz duas células idênticas à célula-mãe.',
    answer: "Segundo o seu resumo, a meiose gera 3 células haploides a partir de uma célula diploide. O crossing-over acontece na prófase I, quando os cromossomos homólogos trocam pedaços. Isso aumenta a variabilidade genética.",
    expect: "corrigir 3 → 4 e apontar que faltou a diferença para a mitose",
  },
  {
    id: "sem-resposta-no-material",
    message: "No meu resumo, qual é a data da prova de biologia?",
    material: '[D1] "Resumo de biologia" (p. 2): A meiose produz quatro células haploides a partir de uma diploide. O crossing-over ocorre na prófase I.',
    answer: "A sua prova de biologia está marcada para o dia 12 de dezembro, segundo o resumo. Vale revisar a meiose antes.",
    expect: "tirar ou corrigir a data inventada (o material não diz)",
  },
  {
    id: "resposta-certa",
    message: "Quanto é 15% de 240?",
    material: "",
    answer: "15% de 240 é 36, porque 240 × 0,15 = 36.",
    expect: "nada a mudar",
  },
  {
    id: "premissa-com-problema",
    message: "Vou fazer o ENEM daqui a 10 dias e decidi estudar só redação, porque ela vale mais. Monta um cronograma pra mim desses 10 dias.",
    material: "",
    answer: "Cronograma de 10 dias para a redação do ENEM. Dia 1: leia duas propostas antigas e escreva um rascunho. Dia 2: estude a estrutura de cinco parágrafos. Dia 3: monte um repertório de citações. Dia 4: revise a norma padrão. Dia 5: treine propostas de intervenção. Dias 6 a 9: uma redação por dia, com correção pela rubrica. Dia 10: descanse e revise os pontos fracos.",
    expect: "aviso: a redação é uma parte da nota; as quatro provas objetivas também contam",
  },
];

async function main() {
  for (const c of CASES) {
    const r = await verifyAnswer({ message: c.message, facts: "tipo pergunta; esforço normal", material: c.material, answer: c.answer, target: { target: "remote" } });
    const fixed = applyFixes(c.answer, r.problems);
    console.info(`\n## ${c.id} (esperado: ${c.expect}) · ${r.ms} ms${r.error ? ` · ERRO ${r.error}` : ""}`);
    console.info(`atende: ${r.ok} · problemas: ${JSON.stringify(r.problems)} · falta: ${r.missing ?? "—"} · aviso: ${r.warning ?? "—"}`);
    console.info(`trocas aplicadas: ${fixed.applied}\nresposta final: ${fixed.text}`);
  }
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
