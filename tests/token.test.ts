import assert from "node:assert/strict";
import test from "node:test";
import { SignJWT } from "jose";
import { signMobileToken, verifyMobileToken } from "../src/lib/auth/token";

const SECRET = "segredo-de-teste-com-mais-de-32-caracteres";

test("token do app: leva a versão de sessão", async () => {
  const token = await signMobileToken({ uid: "u1", sv: 3 }, SECRET);
  assert.deepEqual(await verifyMobileToken(token, SECRET), { uid: "u1", sv: 3 });
});

test("token do app sem versão (emitido antes): vale como versão 0", async () => {
  const antigo = await new SignJWT({ uid: "u1" }).setProtectedHeader({ alg: "HS256" }).setSubject("mobile-user").setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(SECRET));
  assert.deepEqual(await verifyMobileToken(antigo, SECRET), { uid: "u1", sv: 0 });
});
