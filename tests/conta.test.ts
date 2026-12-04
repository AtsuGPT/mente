import { test } from "node:test";
import assert from "node:assert/strict";
import { destinoDosAmbientes } from "@/server/conta";

const d = (iso: string) => new Date(iso);

test("ambiente só da pessoa some junto com a conta", () => {
  assert.deepEqual(destinoDosAmbientes([{ id: "a", outros: [] }]), [{ environmentId: "a", acao: "apagar" }]);
});

test("ambiente com outras pessoas passa para o papel mais alto", () => {
  const destino = destinoDosAmbientes([
    {
      id: "b",
      outros: [
        { userId: "membro-antigo", role: "MEMBER", createdAt: d("2026-01-01") },
        { userId: "admin-novo", role: "ADMIN", createdAt: d("2026-06-01") },
        { userId: "leitor", role: "VIEWER", createdAt: d("2025-01-01") },
      ],
    },
  ]);
  assert.deepEqual(destino, [{ environmentId: "b", acao: "passar", para: "admin-novo" }]);
});

test("no empate de papel, fica com quem entrou primeiro", () => {
  const destino = destinoDosAmbientes([
    {
      id: "c",
      outros: [
        { userId: "segundo", role: "MEMBER", createdAt: d("2026-03-01") },
        { userId: "primeiro", role: "MEMBER", createdAt: d("2026-02-01") },
      ],
    },
  ]);
  assert.deepEqual(destino, [{ environmentId: "c", acao: "passar", para: "primeiro" }]);
});

test("cada ambiente é decidido por si", () => {
  const destino = destinoDosAmbientes([
    { id: "x", outros: [] },
    { id: "y", outros: [{ userId: "v", role: "VIEWER", createdAt: d("2026-01-01") }] },
  ]);
  assert.deepEqual(destino.map((x) => x.acao), ["apagar", "passar"]);
});
