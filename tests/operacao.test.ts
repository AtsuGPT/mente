import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { avaliar, desfazerNaoEnviadas, type Resultado } from "../scripts/operacao/alertas";
import { enviar } from "../scripts/operacao/avisos";
import { aplicarRetencao, fazerBackup, rodarBackup } from "../scripts/operacao/backup";
import { caminhoSqlite, urlLibpq } from "../scripts/operacao/banco";
import { chaveDe, cifrar, decifrar, novaChave } from "../scripts/operacao/cifra";
import { LIMITES_PADRAO, type Config } from "../scripts/operacao/config";
import { verificarBackups, verificarDisco, verificarErros, verificarGasto, verificarKally, verificarSites } from "../scripts/operacao/monitor";
import { agrupar } from "../scripts/operacao/erros-resumo";
import { assinatura, limpar, registrarErro } from "@/server/erros";
import { compararContagens, rodarTesteRestauracao, tabelasDoSchema, testarRestauracao } from "../scripts/operacao/restauracao";
import { escolherGuardados, nomeDoBackup } from "../scripts/operacao/retencao";

/** Um "repositório" e um banco de mentira numa pasta temporária: os testes nunca chegam perto do banco de verdade. */
function cenario() {
  const raiz = mkdtempSync(path.join(tmpdir(), "mm-operacao-teste-"));
  const repo = path.join(raiz, "repo");
  mkdirSync(path.join(repo, "prisma"), { recursive: true });
  mkdirSync(path.join(repo, "logs"), { recursive: true });
  writeFileSync(path.join(repo, "prisma", "schema.prisma"), "model User {\n  id String @id\n}\n\nmodel Post {\n  id String @id\n}\n");
  const banco = path.join(raiz, "vivo.db");
  const db = new DatabaseSync(banco);
  db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); CREATE TABLE Post (id TEXT PRIMARY KEY, userId TEXT);");
  for (let i = 0; i < 5; i++) db.exec(`INSERT INTO User VALUES ('u${i}')`);
  for (let i = 0; i < 12; i++) db.exec(`INSERT INTO Post VALUES ('p${i}', 'u${i % 5}')`);
  db.close();
  const config: Config = {
    repo,
    pastaBackups: path.join(raiz, "backups"),
    pastaFora: path.join(raiz, "onedrive"),
    chave: novaChave(),
    pastaEstado: path.join(raiz, "estado"),
    ntfy: { servidor: "https://ntfy.exemplo", topico: "topico-teste" },
    sites: [{ nome: "local", url: "http://127.0.0.1:1/api/saude" }],
    saudeToken: "",
    pgBin: "",
    limites: { ...LIMITES_PADRAO },
  };
  const anterior = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `file:${banco}`;
  return {
    raiz,
    banco,
    config,
    fim() {
      process.env.DATABASE_URL = anterior;
      rmSync(raiz, { recursive: true, force: true });
    },
  };
}

test("cifra: volta igual com a chave certa e recusa a errada ou um byte trocado", () => {
  const chave = chaveDe(novaChave());
  const dados = Buffer.from("conteúdo do banco ".repeat(1000));
  const cifrado = cifrar(dados, chave);
  assert.ok(cifrado.length < dados.length, "comprime antes de cifrar");
  assert.deepEqual(decifrar(cifrado, chave), dados);
  assert.throws(() => decifrar(cifrado, chaveDe(novaChave())));
  const estragado = Buffer.from(cifrado);
  estragado[estragado.length - 1] ^= 1;
  assert.throws(() => decifrar(estragado, chave));
  assert.throws(() => chaveDe("curta"));
});

test("retenção: 7 diários, 4 semanais e 3 mensais, o mais novo de cada grupo", () => {
  const nomes: string[] = [];
  for (let d = 0; d < 120; d++) {
    const dia = new Date(Date.UTC(2026, 10, 28) - d * 86_400_000);
    const c = dia.toISOString().slice(0, 10).replace(/-/g, "");
    nomes.push(`mente-${c}-0300`, `mente-${c}-1500`);
  }
  const guardados = escolherGuardados([...nomes, "outro-arquivo.db"]);
  assert.ok(guardados.has("mente-20261128-1500"), "o mais novo sempre fica");
  assert.ok(!guardados.has("mente-20261128-0300"), "um por dia: o mais novo");
  for (const d of ["20261128", "20261127", "20261126", "20261125", "20261124", "20261123", "20261122"]) assert.ok(guardados.has(`mente-${d}-1500`), d);
  assert.ok(!guardados.has("outro-arquivo.db"));
  // 7 dias + semanas mais velhas que esses dias + meses mais velhos: bem menos que os 240 arquivos.
  assert.ok(guardados.size <= 14, `guardou ${guardados.size}`);
  assert.ok(guardados.has("mente-20260930-1500"), "o fim de setembro (terceiro mês)");
  assert.ok(!guardados.has("mente-20260831-1500"), "agosto já passou dos 3 meses");
});

test("nome do backup no horário de Brasília", () => {
  assert.equal(nomeDoBackup(new Date("2026-11-28T06:05:00Z")), "mente-20261128-0305");
  assert.equal(nomeDoBackup(new Date("2026-11-28T02:00:00Z")), "mente-20261127-2300");
});

test("URL do Prisma vira URL do libpq (sem os parâmetros que só o Prisma entende)", () => {
  assert.equal(urlLibpq("postgresql://u:s@h:5432/mente?schema=public&connection_limit=5&sslmode=disable"), "postgresql://u:s@h:5432/mente?sslmode=disable");
});

test("caminho do SQLite: absoluto fica, relativo parte de prisma/", () => {
  assert.equal(caminhoSqlite("file:C:/x/mente.db", "C:/repo"), "C:/x/mente.db");
  assert.equal(caminhoSqlite("file:./dev.db", "/repo"), path.resolve("/repo", "prisma", "dev.db"));
});

test("backup + teste de restauração: ficha, cópia cifrada e contagens que batem", () => {
  const c = cenario();
  try {
    const ficha = fazerBackup(c.config, new Date("2026-11-28T06:00:00Z"));
    assert.deepEqual(ficha.tabelas, { Post: 12, User: 5 });
    assert.deepEqual(readdirSync(c.config.pastaBackups).sort(), ["mente-20261128-0300.db", "mente-20261128-0300.json"]);
    assert.deepEqual(readdirSync(c.config.pastaFora).sort(), ["mente-20261128-0300.db.cifrado", "mente-20261128-0300.json"]);
    // a cópia fora do PC não deixa o conteúdo legível
    const cifrado = readFileSync(path.join(c.config.pastaFora, "mente-20261128-0300.db.cifrado"));
    assert.ok(!cifrado.includes(Buffer.from("SQLite format")));

    const verificados = testarRestauracao(c.config);
    assert.equal(verificados.length, 2);
    assert.match(verificados[0], /local .* 2 tabelas, 17 linhas/);
    assert.match(verificados[1], /fora do PC .* 2 tabelas, 17 linhas/);
    assert.ok(rodarTesteRestauracao(c.config));
    // a pasta temporária some depois do teste
    assert.equal(readdirSync(tmpdir()).filter((a) => a.startsWith("mm-restauracao-")).length, 0);
  } finally {
    c.fim();
  }
});

test("SSD externo desconectado: backup e teste seguem sem a cópia fora e não criam a pasta", () => {
  const c = cenario();
  try {
    const config = { ...c.config, pastaFora: path.join(c.raiz, "ssd-ausente", "minha-mente-backups") };
    assert.ok(rodarBackup(config, new Date("2026-11-28T06:00:00Z")));
    assert.deepEqual(readdirSync(c.raiz).filter((a) => a.startsWith("ssd-ausente")), []);
    const verificados = testarRestauracao(config);
    assert.equal(verificados.length, 2);
    assert.match(verificados[1], /fora do PC: desconectada/);
  } finally {
    c.fim();
  }
});

test("teste de restauração pega backup alterado, chave errada e tabela que o app espera", () => {
  const c = cenario();
  try {
    fazerBackup(c.config, new Date("2026-11-28T06:00:00Z"));
    // chave errada: a cópia do OneDrive não abre
    assert.throws(() => testarRestauracao({ ...c.config, chave: novaChave() }), /fora do PC: a cópia não decifra/);
    // o schema ganhou uma tabela que o backup não tem
    writeFileSync(path.join(c.config.repo, "prisma", "schema.prisma"), "model User {\n}\nmodel Post {\n}\nmodel Denuncia {\n}\n");
    assert.throws(() => testarRestauracao(c.config), /faltam tabelas do app atual: Denuncia/);
    writeFileSync(path.join(c.config.repo, "prisma", "schema.prisma"), "model User {\n}\nmodel Post {\n}\n");
    // alguém mexeu no arquivo do backup
    const arquivo = path.join(c.config.pastaBackups, "mente-20261128-0300.db");
    const dados = readFileSync(arquivo);
    dados[dados.length - 10] ^= 1;
    writeFileSync(arquivo, dados);
    assert.throws(() => testarRestauracao(c.config), /impressão digital não bate/);
    assert.equal(rodarTesteRestauracao(c.config), false);
    // um banco sem tabelas (DATABASE_URL apontando para o lugar errado) não vira um backup "ok"
    const vazio = path.join(c.raiz, "vazio.db");
    new DatabaseSync(vazio).close();
    process.env.DATABASE_URL = `file:${vazio}`;
    assert.throws(() => fazerBackup(c.config, new Date("2026-11-29T06:00:00Z")), /sem nenhuma tabela/);
    assert.ok(!readdirSync(c.config.pastaBackups).some((a) => a.includes("20261129")), "nada fica para trás");
  } finally {
    c.fim();
  }
});

test("compararContagens aponta diferenças", () => {
  assert.deepEqual(compararContagens({ A: 1 }, { A: 1 }, ["A"]), []);
  assert.equal(compararContagens({ A: 1, B: 2 }, { A: 3, C: 1 }, []).length, 3);
  assert.deepEqual(tabelasDoSchema(path.join(tmpdir(), "nao-existe")), []);
});

test("retenção apaga da pasta o que não guarda (e deixa o resto)", () => {
  const pasta = mkdtempSync(path.join(tmpdir(), "mm-retencao-"));
  try {
    for (let d = 1; d <= 20; d++) {
      const nome = `mente-202611${String(d).padStart(2, "0")}-0300`;
      writeFileSync(path.join(pasta, `${nome}.db`), "x");
      writeFileSync(path.join(pasta, `${nome}.json`), "{}");
    }
    writeFileSync(path.join(pasta, "mente.db.backup-20261127-1930-publicar"), "do publicar.ps1");
    aplicarRetencao(pasta);
    const sobrou = readdirSync(pasta);
    assert.ok(sobrou.includes("mente.db.backup-20261127-1930-publicar"), "arquivo fora do padrão nunca é apagado");
    assert.ok(sobrou.includes("mente-20261120-0300.db") && sobrou.includes("mente-20261120-0300.json"));
    assert.ok(!sobrou.includes("mente-20261112-0300.db"), "dia 12: nem diário, nem o mais novo da semana dele");
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("alertas: avisa na mudança, espera N falhas, lembra e diz quando resolveu", () => {
  const t0 = new Date("2026-11-28T10:00:00Z");
  const depois = (min: number) => new Date(t0.getTime() + min * 60_000);
  const falha: Resultado = { chave: "site:local", ok: false, titulo: "o site não responde", detalhe: "recusado", falhasParaAvisar: 2 };
  const ok: Resultado = { ...falha, ok: true, detalhe: "respondeu" };

  let r = avaliar({}, [falha], t0, 6);
  assert.equal(r.mensagens.length, 0, "a primeira falha não avisa (troca de versão)");
  r = avaliar(r.estado, [falha], depois(5), 6);
  assert.equal(r.mensagens.length, 1);
  assert.equal(r.mensagens[0].prioridade, "alta");
  r = avaliar(r.estado, [falha], depois(10), 6);
  assert.equal(r.mensagens.length, 0, "continua fora: silêncio");
  r = avaliar(r.estado, [falha], depois(5 + 6 * 60), 6);
  assert.match(r.mensagens[0].titulo, /Ainda com problema/);
  r = avaliar(r.estado, [ok], depois(400), 6);
  assert.match(r.mensagens[0].titulo, /Resolvido/);
  assert.match(r.mensagens[0].texto, /6 h 40 min/);
  r = avaliar(r.estado, [ok], depois(405), 6);
  assert.equal(r.mensagens.length, 0);

  // uma falha que nem chegou a avisar não manda "resolvido"
  r = avaliar({}, [falha], t0, 6);
  assert.equal(avaliar(r.estado, [ok], depois(5), 6).mensagens.length, 0);
  // o gasto não manda "resolvido" na virada do dia
  const gasto: Resultado = { chave: "gasto:x", ok: false, titulo: "gasto", detalhe: "", avisarVolta: false };
  r = avaliar({}, [gasto], t0, 6);
  assert.equal(r.mensagens.length, 1);
  assert.equal(avaliar(r.estado, [{ ...gasto, ok: true }], depois(5), 6).mensagens.length, 0);
});

test("aviso que não saiu é tentado de novo na próxima rodada", () => {
  const falha: Resultado = { chave: "disco:C:\\", ok: false, titulo: "disco", detalhe: "" };
  const r = avaliar({}, [falha], new Date(), 6);
  const estado = desfazerNaoEnviadas(r.estado, {}, r.mensagens);
  assert.equal(estado["disco:C:\\"].avisadoEm, null);
  assert.equal(avaliar(estado, [falha], new Date(), 6).mensagens.length, 1);
});

test("envio pelo ntfy: JSON na raiz do servidor, com o tópico no corpo", async () => {
  const c = cenario();
  try {
    const chamadas: { url: string; corpo: Record<string, unknown> }[] = [];
    const falso = (async (url: string, init: RequestInit) => {
      chamadas.push({ url, corpo: JSON.parse(String(init.body)) });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const falharam = await enviar(c.config, [{ chave: "k", titulo: "o site não responde", texto: "detalhe", prioridade: "alta" }], falso);
    assert.equal(falharam.length, 0);
    assert.equal(chamadas[0].url, "https://ntfy.exemplo/");
    assert.equal(chamadas[0].corpo.topic, "topico-teste");
    assert.equal(chamadas[0].corpo.priority, 5);
    assert.equal(chamadas[0].corpo.title, "Minha Mente: o site não responde");

    const recusa = (async () => new Response("", { status: 429 })) as unknown as typeof fetch;
    assert.equal((await enviar(c.config, [{ chave: "k", titulo: "t", texto: "x", prioridade: "baixa" }], recusa)).length, 1);
  } finally {
    c.fim();
  }
});

test("monitor: site, banco, Kally, gasto, disco e backups", async () => {
  const c = cenario();
  try {
    const agora = new Date("2026-11-28T12:00:00Z");
    const resposta = (status: number, corpo: unknown) => (async () => new Response(JSON.stringify(corpo), { status })) as unknown as typeof fetch;

    let s = await verificarSites(c.config, resposta(200, { ok: true, banco: { ok: true, ms: 3 }, gasto: { dia: "2026-11-28", modelos: [{ modelo: "m", usd: 0.85, limite: 1 }] } }));
    assert.equal(s.resultados[0].ok, true);
    assert.equal(verificarGasto(c.config, s.saude)[0].ok, false, "85% do teto avisa");
    assert.deepEqual(verificarGasto(c.config, null), [], "sem token, não confere o gasto");
    s = await verificarSites(c.config, resposta(503, { ok: false, banco: { ok: false, ms: 5000 } }));
    assert.match(s.resultados[0].detalhe, /503; o banco não respondeu/);
    s = await verificarSites(c.config, (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch);
    assert.equal(s.resultados[0].ok, false);

    const pedido = (min: number, error: string | null = null) => ({ at: new Date(agora.getTime() - min * 60_000).toISOString(), error });
    const bons = Array.from({ length: 10 }, (_, i) => pedido(i));
    assert.equal(verificarKally(c.config, bons, agora).ok, true);
    assert.equal(verificarKally(c.config, [...bons, pedido(1, "timeout"), pedido(1, "timeout"), pedido(1, "500"), pedido(1, "500")], agora).ok, false);
    assert.equal(verificarKally(c.config, [...bons, ...Array.from({ length: 5 }, () => pedido(1, "cancelada por quem perguntou"))], agora).ok, true, "cancelamento não é erro");
    assert.equal(verificarKally(c.config, [pedido(1, "x"), pedido(2, "x")], agora).ok, true, "poucos pedidos: não conclui nada");
    assert.equal(verificarKally(c.config, Array.from({ length: 6 }, () => pedido(120, "x")), agora).ok, true, "erros de duas horas atrás não contam");

    assert.equal(verificarDisco(c.config, () => 50 * 1024 ** 3)[0].ok, true);
    assert.equal(verificarDisco(c.config, () => 3 * 1024 ** 3)[0].ok, false);

    let [backup, teste] = verificarBackups(c.config, agora);
    assert.equal(backup.ok, false, "sem backup registrado");
    assert.equal(teste.ok, false);
    rodarBackup(c.config, new Date(agora.getTime() - 2 * 3_600_000));
    rodarTesteRestauracao(c.config, agora);
    [backup, teste] = verificarBackups(c.config, agora);
    assert.equal(backup.ok, true, backup.detalhe);
    assert.equal(teste.ok, true, teste.detalhe);
    [backup, teste] = verificarBackups(c.config, new Date(agora.getTime() + 30 * 3_600_000));
    assert.match(backup.titulo, /atrasado/);
    assert.equal(teste.ok, true);
  } finally {
    c.fim();
  }
});

test("registro de erros: limpa dados pessoais e segredos antes de gravar", () => {
  const sujo = "falhou para ana.souza@gmail.com com Bearer abc.def token=segredo123 eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOiIxIn0.c2lnbmF0dXJl sk-or-v1-abcdef0123456789 cpf 12345678901 id 9f8e7d6c5b4a39281706f5e4d3c2b1a0aa";
  const limpo = limpar(sujo, 500);
  for (const vazou of ["ana.souza", "abc.def", "segredo123", "eyJhbGci", "sk-or-v1", "12345678901", "9f8e7d6c5b4a"]) assert.ok(!limpo.includes(vazou), `${vazou} vazou: ${limpo}`);
  assert.match(limpo, /<email>/);
  assert.equal(limpar("uma frase ".repeat(90), 500).length, 500);
});

test("registro de erros: o mesmo erro com números diferentes tem a mesma assinatura", () => {
  const pilha = "Error: x\n    at lerPost (C:\repo\src\server\posts.ts:10:5)\n    at node_modules/next/x.js:1:1";
  assert.equal(assinatura("servidor", "Post 123 não encontrado", pilha, "/api/x"), assinatura("servidor", "Post 98765 não encontrado", pilha, "/api/x"));
  assert.notEqual(assinatura("servidor", "Post 1 não encontrado", pilha, "/api/x"), assinatura("servidor", "Post 1 não encontrado", pilha, "/api/y"));
});

test("registro de erros: grava uma linha por erro, sem o que vem depois do ? e com teto por minuto", () => {
  const pasta = mkdtempSync(path.join(tmpdir(), "mm-erros-"));
  try {
    const arquivo = path.join(pasta, "logs", "erros.jsonl");
    const t = new Date("2026-12-04T12:00:00Z");
    const r = registrarErro({ origem: "servidor", mensagem: "quebrou", onde: "/api/busca?q=meu+diario", detalhe: "GET route" }, arquivo, t);
    assert.equal(r?.onde, "/api/busca");
    const linha = JSON.parse(readFileSync(arquivo, "utf8").trim());
    assert.equal(linha.mensagem, "quebrou");
    assert.ok(!("userId" in linha) && !("ip" in linha));
    let gravados = 1;
    for (let i = 0; i < 100; i++) if (registrarErro({ origem: "app", mensagem: `e${i}`, onde: "tela" }, arquivo, t)) gravados += 1;
    assert.equal(gravados, 60, "teto de 60 por minuto");
    assert.ok(registrarErro({ origem: "app", mensagem: "depois", onde: "tela" }, arquivo, new Date(t.getTime() + 61_000)), "o teto volta no minuto seguinte");
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("monitor e resumo do registro de erros", () => {
  const c = cenario();
  try {
    const agora = new Date("2026-12-04T12:00:00Z");
    const erro = (min: number, assinatura = "a1", mensagem = "falhou") => ({ at: new Date(agora.getTime() - min * 60_000).toISOString(), origem: "servidor", assinatura, mensagem, onde: "/api/x" });
    assert.equal(verificarErros(c.config, [erro(1), erro(2)], agora).ok, true);
    const muitos = [erro(1), erro(2), erro(3), erro(4, "b2", "outro"), erro(5)];
    const r = verificarErros(c.config, muitos, agora);
    assert.equal(r.ok, false);
    assert.match(r.detalhe, /5 erros em 15 min: 4× servidor: falhou/);
    assert.equal(verificarErros(c.config, [...muitos.map((e) => ({ ...e, at: new Date(agora.getTime() - 3_600_000).toISOString() }))], agora).ok, true, "erros velhos não contam");
    const grupos = agrupar([...muitos, erro(60 * 30)], agora, 24);
    assert.deepEqual(grupos.map((g) => [g.assinatura, g.vezes]), [["a1", 4], ["b2", 1]]);
  } finally {
    c.fim();
  }
});
