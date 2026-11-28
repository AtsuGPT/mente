/**
 * Bancada LPF (Lowest Price First, Tarefa 2): roda os casos de tests/lpf/cases.ts nos modelos pedidos e grava, por
 * caso e modelo, se deu conta, em quantas tentativas, latência, tokens e custo. O número que o roteador usa é o
 * custo por acerto = custo de todas as tentativas ÷ casos resolvidos (preço × tentativas).
 *
 *   npx tsx --env-file=.env --tsconfig tests/tsconfig.json tests/bench-lpf.ts --models light,remote,coding --allow-paid
 *
 * Modelos (--models, separados por vírgula):
 *   light           a Kally 1.5 pela API (lightConfig: KALLY_LIGHT_MODEL)              pago
 *   remote          a Kally 32 (remoteConfig: KALLY_REMOTE_MODEL)                      pago se KALLY_REMOTE_HOSTED=1
 *   coding          o Kally Coding (codingConfig: KALLY_CODING_MODEL)                  pago
 *   api:<id>        outro modelo no mesmo provedor da Kally 32 (ex.: api:qwen/qwen3-32b) pago
 *
 * Outras opções:
 *   --classes leve,conta   só essas classes          --cases id1,id2   só esses casos
 *   --attempts 3           tentativas por caso até o corretor aceitar (padrão 3)
 *   --allow-paid           sem ele, modelos pagos são pulados
 *   --max-usd 0.05         teto de gasto da rodada inteira (padrão US$ 0,05); os tetos diários de spend.ts continuam
 *   --dry                  só lista o que rodaria
 *
 * Saída: logs/bench-lpf/<data>.jsonl (uma linha por tentativa) e <data>.md (tabela por modelo × classe).
 */
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { codingConfig, lightConfig, remoteConfig, remoteHeaders } from "@/server/ai/remote";
import { codingLimitUsd, costOf, overBudget, recordSpend } from "@/server/ai/spend";
import { lintStyle } from "@/server/kally/style-lint";
import { LPF_CASES, LPF_CLASSES, promptOf, stripThink, type LpfCase, type TaskClass } from "./lpf/cases";

// ——— argumentos
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name: string) => args.includes(`--${name}`);
const list = (name: string) => opt(name)?.split(",").map((s) => s.trim()).filter(Boolean);

const modelSpecs = list("models") ?? ["light"];
const attemptsMax = Math.max(1, Number(opt("attempts") ?? 3));
const maxUsd = Number(opt("max-usd") ?? 0.05);
const allowPaid = flag("allow-paid");
const classes = (list("classes") as TaskClass[] | undefined) ?? LPF_CLASSES;
const caseIds = list("cases");
const cases = LPF_CASES.filter((c) => classes.includes(c.cls) && (!caseIds || caseIds.includes(c.id)));

const SYSTEM =
  "Você é a Kally, assistente de estudos do Minha Mente. Responda em português do Brasil, com naturalidade e na medida do pedido: " +
  "papo curto fica curto; explicações e contas vão até onde precisa, sem enrolar. Quando pedirem código, entregue num bloco de código.";
// (O formato "Resposta: X" fica só nas mensagens das questões: no prompt de sistema ele vazava para os posts.)

// ——— modelos
type Call = { text: string; promptTokens: number; outputTokens: number; usd: number; ms: number; firstMs: number | null };
type Model = { spec: string; id: string; paid: boolean; limitUsd?: number; call: (c: LpfCase) => Promise<Call> };

type ApiCfg = { baseUrl: string; apiKey: string; model: string; reasoning: "qwen" | "effort" | "toggle"; effortLow: string; noThink: boolean };

function apiModel(spec: string, cfg: ApiCfg, paid: boolean, limitUsd?: number): Model {
  return {
    spec,
    id: cfg.model,
    paid,
    limitUsd,
    async call(c) {
      const t0 = Date.now();
      // O mesmo nível de raciocínio que a rota pede sem "pensar" (remote-style/plan decidem quando sobe).
      const reasoning =
        cfg.reasoning === "effort" ? { reasoning: { effort: cfg.effortLow } } : cfg.reasoning === "toggle" ? { reasoning: { enabled: false } } : cfg.noThink ? { chat_template_kwargs: { enable_thinking: false } } : {};
      const r = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: remoteHeaders(cfg.apiKey),
        signal: AbortSignal.timeout(180_000),
        body: JSON.stringify({
          model: cfg.model,
          stream: false,
          max_tokens: 4_000,
          usage: { include: true },
          ...reasoning,
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: promptOf(c) },
          ],
        }),
      });
      if (!r.ok) throw new Error(`API HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
      const d = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } };
      recordSpend(cfg.model, d.usage);
      return {
        text: d.choices?.[0]?.message?.content ?? "",
        promptTokens: d.usage?.prompt_tokens ?? 0,
        outputTokens: d.usage?.completion_tokens ?? 0,
        usd: costOf(cfg.model, d.usage),
        ms: Date.now() - t0,
        firstMs: null,
      };
    },
  };
}

function resolveModel(spec: string): Model | string {
  const main = remoteConfig();
  if (spec === "light") {
    const cfg = lightConfig();
    return cfg.enabled ? apiModel(spec, cfg, true) : "Kally 1.5 pela API desligada (KALLY_LIGHT_MODEL/chave ausentes)";
  }
  if (spec === "remote") return main.enabled ? apiModel(spec, main, main.hosted) : "Kally 32 desligada (KALLY_REMOTE_ENABLED/KALLY_VLLM_BASE_URL/KALLY_REMOTE_MODEL)";
  if (spec === "coding") {
    const cfg = codingConfig();
    return cfg.enabled ? apiModel(spec, cfg, true, codingLimitUsd()) : "Kally Coding desligado (KALLY_CODING_*)";
  }
  if (spec.startsWith("api:")) {
    if (!main.baseUrl || !main.apiKey) return "sem endereço/chave da API (KALLY_VLLM_BASE_URL/KALLY_VLLM_API_KEY)";
    return apiModel(spec, { ...main, model: spec.slice(4), reasoning: "effort" }, true);
  }
  return `modelo desconhecido: ${spec}`;
}

// ——— rodada
type Row = {
  model: string;
  case: string;
  cls: TaskClass;
  attempt: number;
  ok: boolean;
  why: string;
  ms: number;
  firstMs: number | null;
  promptTokens: number;
  outputTokens: number;
  usd: number;
  words: number;
  styleIssues: number;
  error?: string;
};

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = path.join(process.cwd(), "logs", "bench-lpf");
mkdirSync(outDir, { recursive: true });
const jsonl = path.join(outDir, `${stamp}.jsonl`);
const answersFile = path.join(outDir, `${stamp}-respostas.md`);

async function main() {
  const models: Model[] = [];
  for (const spec of modelSpecs) {
    const m = resolveModel(spec);
    if (typeof m === "string") console.warn(`pulado ${spec}: ${m}`);
    else if (m.paid && !allowPaid) console.warn(`pulado ${spec} (${m.id}): é pago; rode com --allow-paid e --max-usd`);
    else models.push(m);
  }
  console.info(`${cases.length} casos × ${models.length} modelos, até ${attemptsMax} tentativas; teto da rodada US$ ${maxUsd}`);
  if (flag("dry") || !models.length) {
    for (const c of cases) console.info(`  ${c.cls.padEnd(9)} ${c.id}`);
    return;
  }

  let spent = 0;
  const rows: Row[] = [];
  const answers: string[] = [`# Respostas da bancada LPF (${stamp})\n`];
  for (const m of models) {
    for (const c of cases) {
      for (let attempt = 1; attempt <= attemptsMax; attempt++) {
        if (m.paid && (spent >= maxUsd || overBudget(m.id, m.limitUsd))) {
          console.warn(`teto atingido (rodada US$ ${spent.toFixed(4)} ou diário de ${m.id}): parando os pagos`);
          break;
        }
        let row: Row;
        try {
          const r = await m.call(c);
          const text = stripThink(r.text);
          const g = c.grade(text);
          const lint = lintStyle(text, c.message);
          spent += r.usd;
          row = { model: m.spec, case: c.id, cls: c.cls, attempt, ok: g.ok, why: g.why, ms: r.ms, firstMs: r.firstMs, promptTokens: r.promptTokens, outputTokens: r.outputTokens, usd: r.usd, words: lint.words, styleIssues: lint.issues.length };
          answers.push(`\n## ${m.spec} · ${c.id} · tentativa ${attempt} · ${g.ok ? "OK" : "falhou"} (${g.why})\n\n${text}\n`);
        } catch (cause) {
          const error = cause instanceof Error ? cause.message : String(cause);
          row = { model: m.spec, case: c.id, cls: c.cls, attempt, ok: false, why: "erro", ms: 0, firstMs: null, promptTokens: 0, outputTokens: 0, usd: 0, words: 0, styleIssues: 0, error };
        }
        rows.push(row);
        appendFileSync(jsonl, JSON.stringify(row) + "\n", "utf8");
        console.info(`${m.spec.padEnd(28)} ${c.id.padEnd(22)} #${attempt} ${row.ok ? "OK " : "-- "} ${(row.ms / 1000).toFixed(1).padStart(6)} s  ${String(row.outputTokens).padStart(5)} tok  US$ ${row.usd.toFixed(5)}  ${row.error ?? row.why}`);
        if (row.ok) break;
      }
    }
  }
  writeFileSync(answersFile, answers.join(""), "utf8");
  const md = summarize(rows, models);
  writeFileSync(path.join(outDir, `${stamp}.md`), md, "utf8");
  console.info(`\n${md}\nGasto da rodada: US$ ${spent.toFixed(4)}. Arquivos: ${path.relative(process.cwd(), jsonl)}, ${path.relative(process.cwd(), answersFile)}`);
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/**
 * Tabela por modelo × classe. "dá conta" = casos resolvidos em até N tentativas; "1ª" = resolvidos de primeira;
 * custo/acerto = tudo o que se gastou na classe ÷ casos resolvidos (o preço × tentativas do plano).
 */
function summarize(rows: Row[], models: Model[]): string {
  const out = [
    `# Bancada LPF — ${stamp}\n`,
    `Até ${attemptsMax} tentativas por caso. Custo/acerto = gasto de todas as tentativas ÷ casos resolvidos.\n`,
    "| Modelo | Classe | Dá conta | De 1ª | Tentativas/acerto | Latência mediana (s) | Tokens saída (mediana) | Custo/acerto (US$) | Vícios de estilo |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const m of models) {
    for (const cls of LPF_CLASSES) {
      const rs = rows.filter((r) => r.model === m.spec && r.cls === cls);
      if (!rs.length) continue;
      const ids = [...new Set(rs.map((r) => r.case))];
      const solved = ids.filter((id) => rs.some((r) => r.case === id && r.ok));
      const first = ids.filter((id) => rs.some((r) => r.case === id && r.ok && r.attempt === 1));
      const usd = rs.reduce((s, r) => s + r.usd, 0);
      const tries = solved.length ? (rs.length / solved.length).toFixed(1) : "∞";
      const perHit = solved.length ? (usd / solved.length).toFixed(5) : usd > 0 ? "∞" : "—";
      const ok = rs.filter((r) => !r.error);
      out.push(
        `| ${m.spec} | ${cls} | ${solved.length}/${ids.length} | ${first.length}/${ids.length} | ${tries} | ${(median(ok.map((r) => r.ms)) / 1000).toFixed(1)} | ${median(ok.map((r) => r.outputTokens))} | ${perHit} | ${ok.reduce((s, r) => s + r.styleIssues, 0)} |`,
      );
    }
  }
  return out.join("\n") + "\n";
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
