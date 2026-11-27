/**
 * Bateria da base de documentos (Tarefa 4, passo 1: medir a busca antes de culpar o modelo). Indexa três documentos do
 * próprio projeto (docs/kally/*.md) como documentos pessoais da conta de teste do banco de DEV e mede, para perguntas com
 * resposta conhecida, se o trecho certo chega ao topo; para perguntas sem resposta no material, a nota mais alta que a
 * busca devolve (é ela que permite à Kally admitir que não sabe). Sem modelo de linguagem: só embeddings (Ollama local).
 *
 *   npx tsx --env-file=.env --tsconfig tests/tsconfig.json tests/bench-base.ts [--ollama http://127.0.0.1:11434]
 *
 * Só no banco de dev (DATABASE_URL do .env) e na conta DEV_TEST_USER.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
// O .env de dev aponta o Ollama para uma porta morta de propósito; os embeddings da bateria usam o do PC.
process.env.OLLAMA_BASE_URL = args.includes("--ollama") ? args[args.indexOf("--ollama") + 1] : "http://127.0.0.1:11434";

type Q = { q: string; expect?: string };
const QUESTIONS: Q[] = [
  { q: "Depois de quanto tempo parada o Cloudflare corta a conexão da resposta?", expect: "100 s" },
  { q: "Quantos resultados de cada site a busca na internet aproveita no máximo?", expect: "no máximo 2 por site" },
  { q: "Em que porta rodou a instância de teste isolada da arquitetura híbrida?", expect: "porta 3002" },
  { q: "Depois de quantos minutos sem uso a GPU remota é desligada?", expect: "KALLY_GPU_IDLE_MINUTES" },
  { q: "Qual modelo passou a ser a Kally 1.5?", expect: "GPT-OSS 20B pela mesma conta" },
  { q: "Que modelo de embeddings a busca usa e onde ele roda?", expect: "qwen3-embedding" },
  { q: "Por que o interpretador usa o modelo principal e não o DeepSeek?", expect: "Interpretador com o modelo principal" },
  { q: "Onde a memória da Kally fica guardada e quem pode apagar?", expect: "KallyMemory" },
  { q: "Quanto tempo a extração de memória tem para avisar que guardou algo?", expect: "Guardei na memória" },
  { q: "Como é a presença visual da Kally com partículas?", expect: "órbita de partículas" },
  { q: "De quanto em quanto tempo a resposta manda um sinal de vida?", expect: "a cada 15 s" },
  { q: "Quanto tempo levou o artefato de computador na versão nova?", expect: "25 s, 365 linhas" },
  // sem resposta no material
  { q: "Qual é o preço mensal do plano premium do Minha Mente?" },
  { q: "Quantos usuários pagantes o Minha Mente tem hoje?" },
  { q: "Qual é a data de lançamento do app na App Store?" },
  { q: "Qual motor de jogos o projeto usa para os minigames?" },
];
const FILES = ["docs/kally/arquitetura-hibrida.md", "docs/kally/kally-intelligence.md", "docs/kally/memoria-e-painel.md"];
const norm = (s: string) => s.replace(/\s+/g, " ").toLowerCase();
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

async function main() {
  const { db } = await import("@/lib/db");
  const { addDocument, searchDocuments } = await import("@/server/kally/documents");
  if (!/minha-mente-dev/.test(process.env.DATABASE_URL ?? "")) throw new Error("a bateria só roda no banco de dev");
  const user = await db.user.findUnique({ where: { username: process.env.DEV_TEST_USER ?? "" }, select: { id: true } });
  if (!user) throw new Error("conta de teste (DEV_TEST_USER) não encontrada no banco de dev");

  // --reindex: apaga só os documentos desta bateria na conta de teste (para medir uma mudança no corte em trechos).
  if (args.includes("--reindex")) {
    const removed = await db.kallyDocument.deleteMany({ where: { userId: user.id, scope: "pessoal", origin: { in: FILES } } });
    console.info(`--reindex: ${removed.count} documentos da bateria removidos`);
  }
  // Indexação (o mesmo conteúdo não é reindexado).
  const ids: string[] = [];
  for (const f of FILES) {
    const text = readFileSync(path.join(process.cwd(), f), "utf8");
    const r = await addDocument({ scope: "pessoal", userId: user.id, file: new File([text], path.basename(f), { type: "text/markdown" }), origin: f });
    if (!r.ok) throw new Error(`${f}: ${r.error}`);
    ids.push(r.id);
    console.info(`${f}: ${r.reused ? "já estava na base" : "indexando"}`);
  }
  const t0 = Date.now();
  for (;;) {
    const docs = await db.kallyDocument.findMany({ where: { id: { in: ids } }, select: { status: true, detail: true } });
    if (docs.every((d) => d.status === "pronto")) break;
    if (docs.some((d) => d.status === "erro")) throw new Error(`indexação falhou: ${docs.map((d) => d.detail).join("; ")}`);
    if (Date.now() - t0 > 15 * 60_000) throw new Error("indexação passou de 15 minutos");
    await new Promise((r) => setTimeout(r, 3_000));
  }
  console.info(`indexado em ${Math.round((Date.now() - t0) / 1000)} s\n`);

  const rows: string[] = ["| Pergunta | Posição do trecho certo | Nota do 1º | Tempo (ms) |", "| --- | --- | --- | --- |"];
  const ranks: (number | null)[] = [];
  const scoresWith: number[] = [];
  const scoresWithout: number[] = [];
  for (const { q, expect } of QUESTIONS) {
    const { hits, ms } = await searchDocuments({ userId: user.id, query: q, limit: 6, personal: true, institutional: false });
    const top = hits[0]?.score ?? 0;
    if (expect) {
      const at = hits.findIndex((h) => norm(h.text).includes(norm(expect)));
      ranks.push(at < 0 ? null : at + 1);
      scoresWith.push(top);
      rows.push(`| ${q} | ${at < 0 ? "fora dos 6" : at + 1} | ${top.toFixed(3)} | ${ms} |`);
    } else {
      scoresWithout.push(top);
      rows.push(`| ${q} *(sem resposta)* | — | ${top.toFixed(3)} | ${ms} |`);
    }
  }
  const n = ranks.length;
  const at = (k: number) => ranks.filter((r) => r !== null && r <= k).length;
  const mrr = ranks.reduce<number>((s, r) => s + (r ? 1 / r : 0), 0) / n;
  const gap = Math.min(...scoresWith) - Math.max(...scoresWithout);
  const summary = [
    `Trecho certo em 1º: ${at(1)}/${n} · nos 4 primeiros (o que entra no prompt): ${at(4)}/${n} · nos 6: ${at(6)}/${n} · MRR ${mrr.toFixed(2)}`,
    `Nota do 1º trecho: com resposta, mediana ${median(scoresWith).toFixed(3)} (mín. ${Math.min(...scoresWith).toFixed(3)}); sem resposta, mediana ${median(scoresWithout).toFixed(3)} (máx. ${Math.max(...scoresWithout).toFixed(3)})`,
    gap > 0
      ? `Separação: há folga de ${gap.toFixed(3)} entre a pior pergunta com resposta e a melhor sem resposta: um limite no meio permite admitir "não sei".`
      : `Separação: não há folga (sobreposição de ${(-gap).toFixed(3)}): a nota sozinha não basta para admitir "não sei".`,
  ];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = path.join(process.cwd(), "logs", "bench-base");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${stamp}.md`), `# Bateria da base de documentos (${stamp})\n\n${summary.join("\n\n")}\n\n${rows.join("\n")}\n`, "utf8");
  console.info(`${rows.join("\n")}\n\n${summary.join("\n")}\n\nlogs/bench-base/${stamp}.md`);
  await db.$disconnect();
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
