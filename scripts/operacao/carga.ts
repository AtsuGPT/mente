/**
 * Teste de carga leve: N pessoas usando o app ao mesmo tempo, para saber o que acontece com a lista de espera de 100.
 * Sem dependência nova: Node puro (fetch). Rodar SEMPRE contra o servidor de teste (porta 3057, cópia do banco de dev),
 * nunca contra o site no ar.
 *
 *   npx tsx scripts/operacao/carga.ts --url http://127.0.0.1:3057 --pessoas 100 --minutos 3 [--kally 20]
 *
 * Login: DEV_TEST_USER / DEV_TEST_PASSWORD do ambiente (o .env da worktree). Uma conta só para todas as pessoas
 * virtuais (o login tem limite por IP e todas saem do mesmo PC); para leituras isso não muda o trabalho do servidor.
 *
 * Três fases:
 *   1. leitura em ritmo de gente: cada pessoa abre a sessão, o feed, as pastas, um post, o mapa e a lista da Kally,
 *      com 1 a 5 s "lendo" entre um passo e outro, até o tempo acabar;
 *   2. pico: todas pedem o feed ao mesmo tempo, sem pausa, 5 rodadas (o pior momento, como um link compartilhado);
 *   3. escrita (opcional, --escrita [N]): N pessoas (padrão: todas) criam um rascunho AO MESMO TEMPO e depois o apagam. O SQLite grava um de cada
 *      vez; é aqui que aparece o "database is locked", se for aparecer. Só contra a cópia do banco;
 *   4. Kally (opcional, --kally N, custa centavos): N perguntas curtas AO MESMO TEMPO, medindo a primeira palavra e o total.
 * No fim, um quadro por rota (pedidos, erros, mediana, p95, p99, pior) e o resultado em logs/carga-AAAAMMDD-HHMM.json.
 */
import "dotenv/config"; // DEV_TEST_USER e DEV_TEST_PASSWORD do .env da worktree
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

type Medida = { rota: string; ms: number; status: number };
const medidas: Medida[] = [];
const recusasMostradas = new Set<string>();

function argumento(nome: string, padrao: string) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

const URL_BASE = argumento("url", "http://127.0.0.1:3057").replace(/\/+$/, "");
const PESSOAS = Number(argumento("pessoas", "100"));
const MINUTOS = Number(argumento("minutos", "3"));
const KALLY = Number(argumento("kally", "0"));
const ESCRITA = process.argv.includes("--escrita") ? Number(argumento("escrita", "")) || PESSOAS : 0;
if (/minhamente\.space/.test(URL_BASE) && !process.argv.includes("--sei-que-e-producao")) {
  console.error("Isto é o site no ar. O teste de carga roda contra o servidor de teste (porta 3057).");
  process.exit(1);
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pausa = () => esperar(1_000 + Math.random() * 4_000);

async function pedir(rota: string, caminho: string, token: string, init: RequestInit = {}): Promise<unknown> {
  const inicio = performance.now();
  let status = 0;
  try {
    const r = await fetch(URL_BASE + caminho, {
      ...init,
      // FormData leva o próprio Content-Type (com o separador); o resto é JSON.
      headers: { Authorization: `Bearer ${token}`, ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(30_000),
    });
    status = r.status;
    const corpo = await r.text();
    medidas.push({ rota, ms: performance.now() - inicio, status });
    // A primeira recusa de cada rota aparece na tela: separa "o servidor não aguentou" de "o teste pediu errado".
    if (status >= 400 && !recusasMostradas.has(rota)) {
      recusasMostradas.add(rota);
      console.log(`  (${rota}: ${status} ${corpo.slice(0, 160)})`);
    }
    try {
      return JSON.parse(corpo);
    } catch {
      return null;
    }
  } catch {
    medidas.push({ rota, ms: performance.now() - inicio, status });
    return null;
  }
}

async function entrar(): Promise<string> {
  const username = process.env.DEV_TEST_USER;
  const password = process.env.DEV_TEST_PASSWORD;
  if (!username || !password) throw new Error("faltam DEV_TEST_USER e DEV_TEST_PASSWORD no ambiente");
  const r = await fetch(`${URL_BASE}/api/mobile/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
  const corpo = (await r.json()) as { token?: string; error?: string };
  if (!corpo.token) throw new Error(`login recusado (${r.status}): ${corpo.error ?? ""}`);
  return corpo.token;
}

async function ambiente(token: string): Promise<string> {
  const pedido = argumento("ambiente", "");
  if (pedido) return pedido;
  const r = (await pedir("ambientes", "/api/mobile/environments", token)) as Record<string, unknown> | null;
  const listas = Object.values(r ?? {}).filter(Array.isArray) as { id?: string }[][];
  const id = listas.flat().find((e) => e?.id)?.id;
  if (!id) throw new Error("nenhum ambiente visível para a conta de teste");
  return id;
}

async function pessoa(token: string, base: string, ate: number) {
  await esperar(Math.random() * 10_000); // chegam aos poucos nos primeiros 10 s, como gente de verdade
  while (Date.now() < ate) {
    await pedir("sessão", `${base}/session`, token);
    await pausa();
    const feed = (await pedir("feed", `${base}/feed`, token)) as { posts?: { slug: string }[] } | null;
    await pausa();
    await pedir("pastas", `${base}/categories`, token);
    const posts = feed?.posts ?? [];
    if (posts.length) {
      await pausa();
      await pedir("post", `${base}/posts/${encodeURIComponent(posts[Math.floor(Math.random() * posts.length)].slug)}`, token);
    }
    await pausa();
    await pedir("mapa", `${base}/conhecimento`, token);
    await pausa();
    await pedir("kally (lista)", `${base}/kally`, token);
    await pausa();
  }
}

async function perguntaKally(token: string, base: string) {
  const inicio = performance.now();
  let primeira = 0;
  let status = 0;
  let erro = "";
  try {
    const r = await fetch(`${URL_BASE}${base}/kally`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "text/event-stream", "x-consentimento-ia": "1" },
      body: JSON.stringify({ message: "oi! me dá uma dica curta pra estudar melhor hoje", mode: "auto" }),
      signal: AbortSignal.timeout(120_000),
    });
    status = r.status;
    if (!r.body) throw new Error(`sem corpo (${r.status})`);
    const leitor = r.body.getReader();
    const decodificador = new TextDecoder();
    let resto = "";
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      resto += decodificador.decode(value, { stream: true });
      if (!primeira && resto.includes('"text"')) primeira = performance.now() - inicio;
      const m = /"error":"([^"]+)"/.exec(resto);
      if (m) erro = m[1];
    }
  } catch (e) {
    erro = (e as Error).message;
  }
  const total = performance.now() - inicio;
  medidas.push({ rota: "kally (resposta)", ms: total, status: erro ? 599 : status });
  if (primeira) medidas.push({ rota: "kally (1ª palavra)", ms: primeira, status: 200 });
  return erro;
}

function percentil(valores: number[], p: number) {
  if (!valores.length) return 0;
  const ordenado = [...valores].sort((a, b) => a - b);
  return ordenado[Math.min(ordenado.length - 1, Math.ceil((p / 100) * ordenado.length) - 1)];
}

function quadro(fase: string, lista: Medida[], segundos: number) {
  const rotas = [...new Set(lista.map((m) => m.rota))];
  const linhas = rotas.map((rota) => {
    const daRota = lista.filter((m) => m.rota === rota);
    const ms = daRota.map((m) => m.ms);
    const erros = daRota.filter((m) => m.status === 0 || m.status >= 400).length;
    return { rota, pedidos: daRota.length, erros, mediana: Math.round(percentil(ms, 50)), p95: Math.round(percentil(ms, 95)), p99: Math.round(percentil(ms, 99)), pior: Math.round(Math.max(...ms)) };
  });
  console.log(`\n${fase}: ${lista.length} pedidos em ${segundos.toFixed(0)} s (${(lista.length / Math.max(1, segundos)).toFixed(1)} por segundo)`);
  console.table(Object.fromEntries(linhas.map(({ rota, ...resto }) => [rota, resto])));
  return { fase, pedidos: lista.length, segundos, porSegundo: lista.length / Math.max(1, segundos), rotas: linhas };
}

async function principal() {
  const token = await entrar();
  const id = await ambiente(token);
  const base = `/api/mobile/env/${encodeURIComponent(id)}`;
  console.log(`${PESSOAS} pessoas por ${MINUTOS} min em ${URL_BASE} (ambiente ${id})`);
  const resultado: unknown[] = [];

  let inicio = Date.now();
  await Promise.all(Array.from({ length: PESSOAS }, () => pessoa(token, base, inicio + MINUTOS * 60_000)));
  resultado.push(quadro("1. leitura em ritmo de gente", medidas.splice(0), (Date.now() - inicio) / 1000));

  inicio = Date.now();
  for (let rodada = 0; rodada < 5; rodada++) await Promise.all(Array.from({ length: PESSOAS }, () => pedir("feed (pico)", `${base}/feed`, token)));
  resultado.push(quadro("2. pico: todas ao mesmo tempo", medidas.splice(0), (Date.now() - inicio) / 1000));

  if (ESCRITA) {
    inicio = Date.now();
    const criados = await Promise.all(
      Array.from({ length: ESCRITA }, (_, i) => {
        const form = new FormData();
        const marca = Math.random().toString(36).slice(2, 10);
        form.set("title", `Teste de carga ${i} ${marca}`);
        form.set("slug", `teste-de-carga-${i}-${marca}`);
        form.set("content", "Rascunho criado pelo teste de carga; é apagado em seguida.");
        form.set("private", "on");
        form.set("intent", "save");
        return pedir("rascunho (criar)", `${base}/manage/posts`, token, { method: "POST", body: form }) as Promise<{ id?: string } | null>;
      }),
    );
    const ids = criados.map((c) => c?.id).filter((id): id is string => !!id);
    await Promise.all(ids.map((id) => pedir("rascunho (apagar)", `${base}/manage/posts/${encodeURIComponent(id)}`, token, { method: "DELETE" })));
    resultado.push(quadro(`3. escrita: ${ESCRITA} ao mesmo tempo`, medidas.splice(0), (Date.now() - inicio) / 1000));
  }

  if (KALLY > 0) {
    inicio = Date.now();
    const erros = (await Promise.all(Array.from({ length: KALLY }, () => perguntaKally(token, base)))).filter(Boolean);
    resultado.push({ ...quadro(`4. Kally: ${KALLY} perguntas ao mesmo tempo`, medidas.splice(0), (Date.now() - inicio) / 1000), erros });
    if (erros.length) console.log("erros da Kally:", [...new Set(erros)].join(" | "));
  }

  const agora = new Date();
  const nome = `carga-${agora.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}.json`;
  mkdirSync(path.join(process.cwd(), "logs"), { recursive: true });
  writeFileSync(path.join(process.cwd(), "logs", nome), JSON.stringify({ quando: agora.toISOString(), url: URL_BASE, pessoas: PESSOAS, minutos: MINUTOS, resultado }, null, 2));
  console.log(`\nresultado em logs/${nome}`);
}

principal().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
