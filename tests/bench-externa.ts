/**
 * Teste da camada externa do LPF (pedido do dono do projeto em 27/11/2026): 3 pedidos enormes, um por papel, cada um nos
 * dois titulares do papel (catalog.ts). Grava respostas, tempos, tokens e o custo real (usage.cost do OpenRouter).
 *
 *   npx tsx --tsconfig tests/tsconfig.json --import ./tests/setup-env.ts tests/bench-externa.ts [--max-usd 0.5] [--only documento,codigo,raciocinio]
 *
 * Pago: precisa de KALLY_VLLM_BASE_URL e KALLY_VLLM_API_KEY. Para antes de passar do teto da rodada.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CATALOG, estimateUsd } from "@/server/ai/catalog";
import { remoteConfig, remoteHeaders } from "@/server/ai/remote";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const maxUsd = Number(opt("max-usd") ?? 0.5);
const only = opt("only")?.split(",");
const MAX_TOKENS = 5_000;

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const SYSTEM =
  "Você é a Kally, assistente de estudos do Minha Mente. Responda em português do Brasil, com clareza e estrutura (títulos curtos, listas e tabelas quando ajudam). " +
  "Seja preciso: não invente fatos; quando algo não está no material, diga.";

type Case = { id: "documento" | "codigo" | "raciocinio"; role: "documento" | "codigo" | "geral"; effort: "medium" | "high"; prompt: string; grade?: (a: string) => string };

const CASES: Case[] = [
  {
    id: "documento",
    role: "documento",
    effort: "medium",
    prompt:
      "Abaixo estão três documentos da arquitetura da Kally. Faça uma síntese crítica: (1) as decisões principais e o motivo de cada uma; (2) contradições ou pontos desatualizados entre os documentos; (3) riscos técnicos; (4) cinco recomendações priorizadas, com o porquê.\n\n" +
      ["docs/kally/arquitetura-hibrida.md", "docs/kally/kally-intelligence.md", "docs/kally/memoria-e-painel.md"].map((f) => `=== ${f} ===\n${read(f)}`).join("\n\n"),
  },
  {
    id: "codigo",
    role: "codigo",
    effort: "medium",
    prompt:
      "Revise o código abaixo (TypeScript, servidor Next.js da Kally: geração da resposta, roteador LPF e catálogo de modelos). Aponte só bugs reais ou riscos concretos, cada um com arquivo, trecho, o cenário que quebra e a correção. Não comente estilo. Termine com os 3 mais graves.\n\n" +
      ["src/server/kally/turn/generate.ts", "src/server/kally/lpf.ts", "src/server/ai/catalog.ts"].map((f) => `=== ${f} ===\n${read(f)}`).join("\n\n"),
  },
  {
    id: "raciocinio",
    role: "geral",
    effort: "high",
    prompt: [
      "Resolva as seis questões, mostrando o raciocínio de forma enxuta. No fim, uma linha por questão no formato \"Qn: resposta\".",
      "1. Quantos inteiros de 1 a 10.000 não são divisíveis por 2, nem por 3, nem por 5, nem por 7?",
      "2. Lançando três dados comuns, qual a probabilidade de a soma ser 10? Dê em fração irredutível.",
      "3. Um financiamento de R$ 10.000 a 2% ao mês será pago em 12 parcelas iguais (tabela Price), a primeira um mês depois. Qual o valor da parcela, em reais com centavos?",
      "4. Um torneio eliminatório simples tem 37 jogadores (quem sobra passa direto de fase). Quantas partidas são jogadas até sair o campeão?",
      "5. Quantos zeros há no fim do número 100! (fatorial de 100)?",
      "6. A inflação do ano foi 10% e o salário subiu 8%. Qual foi a perda real do poder de compra, em porcentagem com duas casas?",
    ].join("\n"),
    grade: (a) => {
      // Frações em LaTeX (rac18, rac{1}{8}) contam como 1/8.
      const tail = a.slice(-1_200).replace(/\*/g, "").replace(/\\d?frac\{?(\d+)\}?\{?(\d+)\}?/g, "$1/$2").replace(/\\\(|\\\)/g, "");
      const checks: [string, RegExp][] = [
        ["Q1 2285", /Q1\s*:\s*2\.?285\b/i],
        ["Q2 1/8", /Q2\s*:\s*\(?\s*1\s*\/\s*8\b/i],
        ["Q3 945,60", /Q3\s*:[^\n]*945[,.]60/i],
        ["Q4 36", /Q4\s*:\s*36\b/i],
        ["Q5 24", /Q5\s*:\s*24\b/i],
        ["Q6 1,82%", /Q6\s*:[^\n]*1[,.]82/i],
      ];
      const ok = checks.filter(([, re]) => re.test(tail));
      return `${ok.length}/6 (${checks.filter((c) => !ok.includes(c)).map(([n]) => `errou ${n}`).join(", ") || "todas certas"})`;
    },
  },
];

const titulars = (role: Case["role"]) => CATALOG.filter((m) => m.tier === "externa" && m.roles.includes(role));

async function main() {
  const cfg = remoteConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new Error("sem KALLY_VLLM_BASE_URL/KALLY_VLLM_API_KEY no .env");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = path.join(process.cwd(), "logs", "bench-externa");
  mkdirSync(dir, { recursive: true });
  let spent = 0;
  const table = ["| Pedido | Modelo | Tempo (s) | Tokens entrada / saída | Custo (US$) | Nota |", "| --- | --- | --- | --- | --- | --- |"];
  const answers: string[] = [`# Teste da camada externa (${stamp})\n`];
  for (const c of CASES.filter((x) => !only || only.includes(x.id))) {
    const promptTokens = Math.ceil((SYSTEM.length + c.prompt.length) / 3.2);
    for (const m of titulars(c.role)) {
      const worst = estimateUsd(m, promptTokens, MAX_TOKENS);
      if (spent + worst > maxUsd) {
        console.warn(`pulado ${c.id} em ${m.id}: o pior caso (US$ ${worst.toFixed(3)}) passaria do teto (gasto US$ ${spent.toFixed(3)} de ${maxUsd})`);
        table.push(`| ${c.id} | ${m.label} | — | — | — | pulado (teto) |`);
        continue;
      }
      const t0 = Date.now();
      try {
        const r = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
          method: "POST",
          headers: remoteHeaders(cfg.apiKey),
          signal: AbortSignal.timeout(300_000),
          body: JSON.stringify({
            model: m.id,
            max_tokens: MAX_TOKENS,
            usage: { include: true },
            reasoning: { effort: c.effort },
            messages: [
              { role: "system", content: SYSTEM },
              { role: "user", content: c.prompt },
            ],
          }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const d = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } };
        // O tempo vale até a resposta inteira (antes media só até os cabeçalhos, que o OpenRouter manda cedo).
        const ms = Date.now() - t0;
        const text = d.choices?.[0]?.message?.content ?? "";
        const usd = typeof d.usage?.cost === "number" ? d.usage.cost : estimateUsd(m, d.usage?.prompt_tokens ?? 0, d.usage?.completion_tokens ?? 0);
        spent += usd;
        const note = c.grade ? c.grade(text) : `${text.split(/\s+/).filter(Boolean).length} palavras`;
        table.push(`| ${c.id} | ${m.label} | ${(ms / 1000).toFixed(1)} | ${d.usage?.prompt_tokens ?? "?"} / ${d.usage?.completion_tokens ?? "?"} | ${usd.toFixed(4)} | ${note} |`);
        answers.push(`\n## ${c.id} · ${m.label} (${m.id}) · ${(ms / 1000).toFixed(1)} s · US$ ${usd.toFixed(4)} · ${note}\n\n${text}\n`);
        console.info(`${c.id.padEnd(11)} ${m.id.padEnd(30)} ${(ms / 1000).toFixed(1).padStart(6)} s  US$ ${usd.toFixed(4)}  ${note}`);
      } catch (cause) {
        const msg = cause instanceof Error ? cause.message : String(cause);
        table.push(`| ${c.id} | ${m.label} | — | — | — | erro: ${msg.slice(0, 80)} |`);
        console.warn(`${c.id} ${m.id}: ${msg}`);
      }
    }
  }
  const md = `${table.join("\n")}\n\nGasto da rodada: US$ ${spent.toFixed(4)} (teto US$ ${maxUsd}).\n`;
  writeFileSync(path.join(dir, `${stamp}.md`), `${md}\n${answers.join("")}`, "utf8");
  console.info(`\n${md}\nRespostas: logs/bench-externa/${stamp}.md`);
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
