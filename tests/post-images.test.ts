import { test } from "node:test";
import assert from "node:assert/strict";
import { extractPostImages } from "@/lib/post-images";

const A = "0f8fad5b-d9cb-469f-a165-70867728950e.webp";
const B = "7c9e6679-7425-40de-944b-e07fc1f90ae7.png";

test("imagens do site, na ordem, sem repetir, com proporção", () => {
  const md = `Texto ![Rede /26](/uploads/posts/${A}?mm-width=800&mm-height=400) e ![](/uploads/posts/${B}) de novo ![x](/uploads/posts/${A})`;
  assert.deepEqual(extractPostImages(md), [
    { file: A, src: `/uploads/posts/${A}`, alt: "Rede /26", ratio: 2 },
    { file: B, src: `/uploads/posts/${B}`, alt: "", ratio: null },
  ]);
});

test("ignora imagens de fora e nomes que o upload não gera", () => {
  const md = "![a](https://exemplo.com/x.png) ![b](/uploads/posts/../../etc/passwd) ![c](/uploads/posts/foto.png)";
  assert.deepEqual(extractPostImages(md), []);
});
