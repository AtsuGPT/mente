import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "redis";
import { closeRedis, redis } from "@/server/redis";
import { clearWindow, hitWindow, peekWindow } from "@/server/window-counter";
import { isRunning, markDone, markRunning, stopRunning } from "@/server/kally/running";
import { recordSpend, spentToday, syncFromRedis } from "@/server/ai/spend";

// O gasto do dia grava logs/kally-gasto.json na pasta atual (o caminho só é calculado na hora de gravar): os testes
// rodam numa pasta temporária.
process.chdir(mkdtempSync(path.join(tmpdir(), "mm-redis-teste-")));

const withRedis = !!process.env.TEST_REDIS_URL;
const unique = () => `teste-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

after(() => closeRedis());

test("janela: conta, consulta sem contar e zera", async () => {
  const key = unique();
  assert.deepEqual((await peekWindow(key)).count, 0);
  assert.equal((await hitWindow(key, 60_000)).count, 1);
  const second = await hitWindow(key, 60_000);
  assert.equal(second.count, 2);
  assert.ok(second.resetAt > Date.now() && second.resetAt <= Date.now() + 60_000);
  assert.equal((await peekWindow(key)).count, 2);
  await clearWindow(key);
  assert.equal((await peekWindow(key)).count, 0);
});

test("janela: termina sozinha no prazo", async () => {
  const key = unique();
  await hitWindow(key, 150);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal((await peekWindow(key)).count, 0);
  assert.equal((await hitWindow(key, 150)).count, 1);
});

test("conversa em andamento: marca, para e termina", async () => {
  const id = unique();
  const cancel = new AbortController();
  markRunning(id, cancel);
  assert.equal(await isRunning(id), true);
  assert.equal(await stopRunning(id), true);
  assert.equal(cancel.signal.aborted, true);
  assert.equal(await isRunning(id), false);
  assert.equal(await stopRunning(id), false);
  markRunning(id);
  markDone(id);
  assert.equal(await isRunning(id), false);
});

test("sem Redis, nada quebra: o cliente é null", { skip: withRedis }, async () => {
  assert.equal(await redis(), null);
});

test("Redis de verdade: a janela vale entre instâncias", { skip: !withRedis }, async () => {
  const other = createClient({ url: process.env.TEST_REDIS_URL });
  await other.connect();
  try {
    const key = unique();
    await hitWindow(key, 60_000);
    // Outra instância do site contando na mesma janela.
    await other.incr(`mm:janela:${key}`);
    assert.equal((await peekWindow(key)).count, 2);
    assert.ok((await other.pTTL(`mm:janela:${key}`)) > 0, "a janela precisa ter prazo");
    await clearWindow(key);
    assert.equal(await other.exists(`mm:janela:${key}`), 0);
  } finally {
    await other.close();
  }
});

test("Redis de verdade: conversa escrita em outra instância e parada daqui", { skip: !withRedis }, async () => {
  const other = createClient({ url: process.env.TEST_REDIS_URL });
  await other.connect();
  try {
    const id = unique();
    // A outra instância está escrevendo (o aviso dela tem prazo curto).
    await other.set(`mm:kally:escrevendo:${id}`, "1", { expiration: { type: "PX", value: 20_000 } });
    assert.equal(await isRunning(id), true);
    assert.equal(await stopRunning(id), true);
    assert.equal(await other.exists(`mm:kally:parar:${id}`), 1, "o pedido de parada fica para quem escreve");
    assert.equal(await isRunning(id), false);

    // Este processo escrevendo: o aviso sobe com prazo e um pedido de parada vindo de fora é atendido no batimento.
    const mine = unique();
    const cancel = new AbortController();
    markRunning(mine, cancel);
    await new Promise((r) => setTimeout(r, 100));
    const ttl = await other.pTTL(`mm:kally:escrevendo:${mine}`);
    assert.ok(ttl > 0 && ttl <= 20_000, `prazo do aviso: ${ttl}`);
    await other.set(`mm:kally:parar:${mine}`, "1", { expiration: { type: "PX", value: 60_000 } });
    await new Promise((r) => setTimeout(r, 5_600));
    assert.equal(cancel.signal.aborted, true, "a parada pedida em outra instância cancela a geração aqui");
    assert.equal(await other.exists(`mm:kally:escrevendo:${mine}`), 0);
  } finally {
    await other.close();
  }
});

test("Redis de verdade: o gasto do dia soma entre instâncias", { skip: !withRedis }, async () => {
  const other = createClient({ url: process.env.TEST_REDIS_URL });
  await other.connect();
  try {
    const model = `teste/${unique()}`;
    recordSpend(model, { cost: 0.25 });
    await new Promise((r) => setTimeout(r, 100));
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const key = `mm:kally:gasto:${day}`;
    assert.equal(Number(await other.hGet(key, `${model}|usd`)), 0.25);
    // Outra instância gastou mais 0,5 no mesmo modelo: depois da sincronização, o teto vê 0,75.
    await other.hIncrByFloat(key, `${model}|usd`, 0.5);
    await syncFromRedis();
    assert.equal(Math.round(spentToday(model) * 100) / 100, 0.75);
    assert.ok((await other.ttl(key)) > 2 * 86_400, "a chave do dia some sozinha em 3 dias");
    await other.hDel(key, [`${model}|usd`, `${model}|pedidos`]);
  } finally {
    await other.close();
  }
});
